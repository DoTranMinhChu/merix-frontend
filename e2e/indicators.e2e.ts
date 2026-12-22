import { expect, test, type Page } from '@playwright/test';
import { DIACRITIC } from '../src/core/i18n/hardcoded';

// Chỉ báo của terminal `/chart/[symbol]` trên máy tính (project `desktop`). Chỉ đọc DOM và
// `localStorage`; kho dựng sẵn bằng `addInitScript`.

const cell = (page: Page) => page.locator('[data-slot="0"]');
const row = (page: Page, name: string) =>
    cell(page)
        .locator('.legend-row')
        .filter({ has: page.locator('.legend-name', { hasText: new RegExp(`^${name}$`) }) });
const notices = (page: Page) => page.locator('.terminal-notices');
const notice = (page: Page, text: string) => notices(page).locator('p', { hasText: text });

type Stored = {
    version: number;
    slots: {
        indicators: {
            id: string;
            defId: string;
            height?: number;
            hidden?: true;
            params?: Record<string, unknown>;
            plots?: Record<string, { color?: string }>;
        }[];
    }[];
};
const stored = (page: Page) =>
    page.evaluate(
        () => JSON.parse(localStorage.getItem('merix.workspace') ?? 'null') as unknown,
    ) as Promise<Stored>;
const ids = async (page: Page) =>
    (await stored(page)).slots[0]!.indicators.map((each) => each.defId);

/** Ghi kho một lần trước lượt tải đầu; reload (cùng thẻ) giữ những gì trang đã ghi. */
const seed = (page: Page, workspace: string) =>
    page.addInitScript((value) => {
        if (sessionStorage.getItem('seeded')) return;
        sessionStorage.setItem('seeded', '1');
        localStorage.setItem('merix.workspace', value);
    }, workspace);

const open = async (page: Page, path = '/chart/FPT') => {
    await page.goto(path);
    await expect(cell(page)).toHaveAttribute('data-ready', 'true');
};

const openBrowser = (page: Page, name = 'Chỉ báo') =>
    page.locator('.top-bar').getByRole('button', { name, exact: true }).click();
const browser = (page: Page) => page.locator('.indicator-browser.dialog');

/** Mở trình duyệt, thêm từng chỉ báo theo chữ tìm (Enter chọn dòng đầu), rồi đóng. */
async function add(page: Page, ...queries: string[]) {
    await openBrowser(page);
    const search = browser(page).getByRole('combobox');
    for (const query of queries) {
        await search.fill(query);
        await search.press('Enter');
    }
    await search.press('Escape');
    await expect(browser(page)).toHaveCount(0);
}

/** Chờ trang yên (mọi trang nến, lớp chỉ báo tính lại) rồi mới xét lỗi console và lần ghi. */
async function settled(page: Page) {
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(500);
}

function consoleErrors(page: Page): string[] {
    const errors: string[] = [];
    page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(e.message));
    return errors;
}

test('add from the browser, reload, still there', async ({ page }) => {
    await open(page);
    await add(page, 'rsi');
    await expect(
        cell(page).locator('.pane-legend .legend-name', { hasText: /^RSI 14$/ }),
    ).toHaveCount(1);
    const ws = await stored(page);
    expect(ws.version).toBe(2);
    expect(ws.slots[0]!.indicators.filter((each) => each.defId === 'rsi')).toHaveLength(1);
    await page.reload();
    await expect(
        cell(page).locator('.pane-legend .legend-name', { hasText: /^RSI 14$/ }),
    ).toHaveCount(1);
});

test('v1 workspace migrates without a write', async ({ page }) => {
    const v1 = JSON.stringify({
        version: 1,
        layout: 'single',
        slots: [{ symbol: 'FPT', timeframe: '1D', range: '6M', quick: ['volume', 'ma50'] }],
    });
    await seed(page, v1);
    await open(page);
    await expect(row(page, 'SMA 50')).toHaveCount(1);
    await page.waitForTimeout(500);
    // Đọc không ghi: chuỗi trong kho giữ nguyên từng byte.
    expect(await page.evaluate(() => localStorage.getItem('merix.workspace'))).toBe(v1);
    await row(page, 'SMA 50').getByRole('button', { name: 'Ẩn SMA 50' }).click();
    await expect(row(page, 'SMA 50')).toHaveClass(/is-hidden/);
    const ws = await stored(page);
    expect(ws.version).toBe(2);
    expect(ws.slots[0]!.indicators.find((each) => each.id === 'sma:ma50')?.hidden).toBe(true);
});

test('broken storage opens', async ({ page }) => {
    const errors = consoleErrors(page);
    const rowIds = () =>
        cell(page)
            .locator('.legend-row')
            .evaluateAll((rows) => rows.map((r) => r.getAttribute('data-id')));
    const raw = () => page.evaluate(() => localStorage.getItem('merix.workspace'));
    // Review Focus 1: kiểu sai, giá trị ngoài miền, `defId` lạ, id trùng thật (cùng id, cùng
    // `defId`), id không khớp `defId`, `__proto__`, hai Khối lượng, mục không phải đối tượng. Viết
    // tay để `__proto__` là một khoá thật trong JSON.
    const broken = `{"version":2,"layout":"single","slots":[{"symbol":"FPT","timeframe":"9Y","range":42,"indicators":[
            {"id":"vwap:a","defId":"vwap"},
            {"id":"sma:bad id","defId":"sma"},
            {"id":"ema:a","defId":"sma"},
            42, null, "rsi", [],
            {"id":"volume:a","defId":"volume"},
            {"id":"volume:b","defId":"volume"},
            {"id":"sma:a","defId":"sma","hidden":"yes","pane":"left","height":7,
             "params":{"__proto__":5,"length":"x"},
             "plots":{"0":{"color":"red","width":9},"x":{"width":2}},
             "fills":{"0":{"opacity":2}}},
            {"id":"sma:a","defId":"sma","hidden":true,"params":{"length":50}},
            {"id":"sma:a","defId":"ema"},
            {"__proto__":{"id":"ema:p","defId":"ema"},"id":"rsi:b","defId":"rsi",
             "params":{"length":-5},"levels":[{"value":1e400},{"value":"80"}]},
            {"id":"macd:c","defId":"macd","levels":"x","plots":[1,2]}
        ]}]}`;
    await seed(page, broken);
    await open(page);
    await expect(cell(page).locator('.legend-row')).toHaveCount(4);
    // Id trùng: giữ cái đầu, đúng một dòng `sma:a`.
    expect((await rowIds()).sort()).toEqual(['macd:c', 'rsi:b', 'sma:a', 'volume:a']);
    // Tham số ngoài miền dùng mặc định của công thức; `"hidden":"yes"` không phải ẩn.
    await expect(row(page, 'SMA 20')).toHaveCount(1);
    await expect(row(page, 'SMA 20')).not.toHaveClass(/is-hidden/);
    await expect(row(page, 'RSI 14')).toHaveCount(1);
    await settled(page);
    expect(errors).toEqual([]);
    // Đọc không ghi: kho giữ nguyên từng byte tới khi người dùng đổi gì đó.
    expect(await raw()).toBe(broken);
    // Mọi mức đã lưu của `rsi:b` đều hỏng: RSI giữ mức của công thức, không thành danh sách rỗng.
    await row(page, 'RSI 14').getByRole('button', { name: 'Cài đặt RSI 14' }).click();
    const settings = cell(page).locator('.indicator-settings');
    await settings.getByRole('tab', { name: 'Kiểu' }).click();
    await expect(settings.getByRole('button', { name: /^Xoá mức / })).toHaveCount(3);
    for (const value of ['70', '50', '30'])
        await expect(settings.getByRole('button', { name: `Xoá mức ${value}` })).toHaveCount(1);
    await settings.getByRole('button', { name: 'Huỷ' }).click();
    await expect(settings).toHaveCount(0);
    expect(await raw()).toBe(broken);

    // 50 chỉ báo trong một ô: đọc tối đa 12, không lỗi, không ghi.
    const fifty = JSON.stringify({
        version: 2,
        layout: 'single',
        slots: [
            {
                symbol: 'FPT',
                indicators: Array.from({ length: 50 }, (_, n) => ({
                    id: `ema:e${n}`,
                    defId: 'ema',
                })),
            },
        ],
    });
    await page.evaluate((value) => localStorage.setItem('merix.workspace', value), fifty);
    await page.reload();
    await expect(cell(page)).toHaveAttribute('data-ready', 'true');
    await expect(cell(page).locator('.legend-row')).toHaveCount(12);
    expect(await rowIds()).toEqual(Array.from({ length: 12 }, (_, n) => `ema:e${n}`));
    await settled(page);
    expect(errors).toEqual([]);
    expect(await raw()).toBe(fifty);
});

test('settings change the length and the colour', async ({ page }) => {
    await open(page);
    await row(page, 'SMA 20').getByRole('button', { name: 'Cài đặt SMA 20' }).click();
    const dialog = cell(page).locator('.indicator-settings');
    await expect(dialog).toBeVisible();
    const length = dialog.getByLabel('Độ dài');
    await length.fill('50');
    await length.press('Enter');
    await expect(row(page, 'SMA 50')).toHaveCount(1);
    await dialog.getByRole('tab', { name: 'Kiểu' }).click();
    await dialog
        .getByRole('group', { name: 'Màu SMA' })
        .getByRole('button', { name: 'Đỏ' })
        .click();
    await dialog.getByRole('button', { name: 'Xong' }).click();
    await expect(dialog).toHaveCount(0);
    const sma = (await stored(page)).slots[0]!.indicators.find((each) => each.defId === 'sma')!;
    expect(sma.params).toEqual({ length: 50 });
    expect(sma.plots?.['0']?.color).toBe('#EF4444');
    await page.reload();
    await expect(row(page, 'SMA 50')).toHaveCount(1);
    await expect(row(page, 'SMA 50').locator('.legend-swatch')).toHaveCSS(
        'background-color',
        'rgb(239, 68, 68)',
    );
});

test('hide, show and remove with undo', async ({ page }) => {
    await open(page);
    const sma = row(page, 'SMA 20');
    await sma.getByRole('button', { name: 'Ẩn SMA 20' }).click();
    await expect(sma).toHaveClass(/is-hidden/);
    await sma.getByRole('button', { name: 'Hiện SMA 20' }).click();
    await expect(sma).not.toHaveClass(/is-hidden/);
    expect(
        (await stored(page)).slots[0]!.indicators.find((each) => each.defId === 'sma')?.hidden,
    ).toBeUndefined();
    const before = await ids(page);
    await sma.getByRole('button', { name: 'Gỡ bỏ SMA 20' }).click();
    await expect(sma).toHaveCount(0);
    expect(await ids(page)).not.toContain('sma');
    await notice(page, 'Đã gỡ SMA 20').getByRole('button', { name: 'Hoàn tác' }).click();
    await expect(row(page, 'SMA 20')).toHaveCount(1);
    expect(await ids(page)).toEqual(before);
});

test('panes move and keep their height', async ({ page }) => {
    // Đếm lần ghi `merix.workspace` (PF1: kéo thanh chia lưu đúng một lần).
    await page.addInitScript(() => {
        const w = window as unknown as { __writes: number };
        w.__writes = 0;
        const set = Storage.prototype.setItem;
        Storage.prototype.setItem = function (key: string, value: string) {
            if (key === 'merix.workspace') w.__writes++;
            return set.call(this, key, value);
        };
    });
    await open(page);
    await add(page, 'rsi', 'macd');
    const list = () => stored(page).then((ws) => ws.slots[0]!.indicators);
    const order = async () =>
        (await list())
            .filter((each) => each.defId === 'rsi' || each.defId === 'macd')
            .map((each) => each.defId);
    expect(await order()).toEqual(['rsi', 'macd']);
    const macd = row(page, 'MACD 12 26 9');
    await macd.getByRole('button', { name: 'Tùy chọn MACD 12 26 9' }).click();
    await page.getByRole('menuitem', { name: 'Đưa khung này lên' }).click();
    await expect.poll(order).toEqual(['macd', 'rsi']);

    const rsiId = (await list()).find((each) => each.defId === 'rsi')!.id;
    const macdId = (await list()).find((each) => each.defId === 'macd')!.id;
    // Khối chú giải của khung con đặt 4 px dưới đỉnh khung: đỉnh khung RSI là thanh chia MACD | RSI.
    const top = async (id: string) =>
        (await cell(page).locator(`.pane-legend[data-pane="pane:${id}"]`).boundingBox())!.y - 4;
    const host = (await cell(page).locator('.chart-host').boundingBox())!;
    const divider = await top(rsiId);
    expect(divider).toBeGreaterThan(await top(macdId));
    await page.evaluate(() => ((window as unknown as { __writes: number }).__writes = 0));
    const x = host.x + host.width * 0.6;
    await page.mouse.move(x, divider);
    await page.mouse.down();
    await page.mouse.move(x, divider + 60, { steps: 12 });
    await page.mouse.up();
    await expect.poll(() => top(rsiId)).toBeGreaterThan(divider + 50);
    // Lớp chỉ báo báo chiều cao 250 ms sau lần đổi cuối: chờ quá mốc đó.
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => (window as unknown as { __writes: number }).__writes)).toBe(1);
    const rsi = (await list()).find((each) => each.id === rsiId)!;
    expect(rsi.height).toBeGreaterThan(0);
    const tops = [await top(macdId), await top(rsiId)];
    await page.reload();
    await expect(cell(page)).toHaveAttribute('data-ready', 'true');
    await expect(cell(page).locator(`.pane-legend[data-pane="pane:${rsiId}"]`)).toBeVisible();
    await expect.poll(async () => Math.abs((await top(rsiId)) - tops[1]!)).toBeLessThanOrEqual(2);
    expect(Math.abs((await top(macdId)) - tops[0]!)).toBeLessThanOrEqual(2);
});

test('a set saves and applies with undo', async ({ page }) => {
    await open(page);
    await openBrowser(page);
    await browser(page).getByRole('tab', { name: 'Bộ chỉ báo' }).click();
    await browser(page).getByRole('textbox', { name: 'Tên bộ' }).fill('Bộ A');
    await browser(page).getByRole('button', { name: 'Lưu các chỉ báo đang có' }).click();
    await expect(browser(page).getByRole('option', { name: /Bộ A/ })).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(browser(page)).toHaveCount(0);
    // Gỡ hết.
    for (const name of ['Khối lượng', 'SMA 20'])
        await cell(page)
            .getByRole('button', { name: `Gỡ bỏ ${name}` })
            .click();
    await expect(cell(page).locator('.legend-row')).toHaveCount(0);
    expect(await ids(page)).toEqual([]);
    await openBrowser(page);
    await browser(page).getByRole('tab', { name: 'Bộ chỉ báo' }).click();
    await browser(page).getByRole('option', { name: /Bộ A/ }).click();
    await expect(cell(page).locator('.legend-row')).toHaveCount(2);
    expect(await ids(page)).toEqual(['volume', 'sma']);
    await page.keyboard.press('Escape');
    await expect(browser(page)).toHaveCount(0);
    await notice(page, 'Đã áp dụng “Bộ A”').getByRole('button', { name: 'Hoàn tác' }).click();
    await expect(cell(page).locator('.legend-row')).toHaveCount(0);
    expect(await ids(page)).toEqual([]);
});

test('the browser and the settings are lazy', async ({ page }) => {
    const scripts: string[] = [];
    page.on('request', (r) => {
        if (/\/_astro\/.*\.js/.test(r.url())) scripts.push(r.url());
    });
    await open(page);
    await page.waitForLoadState('networkidle');
    const loaded = (name: string) => scripts.some((url) => url.includes(name));
    expect(scripts.length).toBeGreaterThan(0);
    expect(loaded('IndicatorBrowser')).toBe(false);
    expect(loaded('IndicatorSettings')).toBe(false);
    await openBrowser(page);
    await expect(browser(page)).toBeVisible();
    expect(loaded('IndicatorBrowser')).toBe(true);
    expect(loaded('IndicatorSettings')).toBe(false);
    await page.keyboard.press('Escape');
    await row(page, 'SMA 20').getByRole('button', { name: 'Cài đặt SMA 20' }).click();
    await expect(cell(page).locator('.indicator-settings')).toBeVisible();
    expect(loaded('IndicatorSettings')).toBe(true);
});

test('Alt+I stays out of text fields', async ({ page }) => {
    await open(page);
    // Đối chứng trước: ngoài ô nhập chữ thì Alt+I mở hộp. Chunk nạp chậm đã về, nên một lần mở
    // nhầm ở dưới sẽ hiện ngay, không chờ tải.
    await cell(page).locator('.chart-host').focus();
    await page.keyboard.press('Alt+I');
    await expect(browser(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(browser(page)).toHaveCount(0);
    await page.locator('.top-bar .symbol-select').click();
    const input = page.locator('.symbol-popover').getByRole('combobox');
    await expect(input).toBeFocused();
    await page.keyboard.press('Alt+I');
    // Sự kiện đến sau: phím gõ tiếp vào đúng ô (Alt+I đã xử lý xong), rồi hai khung hình để
    // Solid kịp dựng hộp nếu có mở nhầm.
    await page.keyboard.type('F');
    await expect(input).toHaveValue(/F$/);
    await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
    );
    await expect(page.locator('.indicator-browser')).toHaveCount(0);
});

test('vpvr adds once', async ({ page }) => {
    const errors = consoleErrors(page);
    await open(page);
    await openBrowser(page);
    const search = browser(page).getByRole('combobox');
    await search.fill('vpvr');
    await search.press('Enter');
    await expect(row(page, 'VPVR 24')).toHaveCount(1);
    await search.press('Enter');
    await expect(notices(page)).toContainText('Biểu đồ đã có VPVR');
    await search.press('Escape');
    await expect(row(page, 'VPVR 24')).toHaveCount(1);
    expect((await ids(page)).filter((id) => id === 'vpvr')).toHaveLength(1);
    await settled(page);
    expect(errors).toEqual([]);
});

test('english', async ({ page }) => {
    await open(page, '/en/chart/FPT');
    await openBrowser(page, 'Indicators');
    await expect(browser(page)).toBeVisible();
    expect(await browser(page).innerText()).not.toMatch(DIACRITIC);
    await page.keyboard.press('Escape');
    await row(page, 'SMA 20').getByRole('button', { name: 'Settings SMA 20' }).click();
    const dialog = cell(page).locator('.indicator-settings');
    await expect(dialog).toBeVisible();
    expect(await dialog.innerText()).not.toMatch(DIACRITIC);
    await dialog.getByRole('tab', { name: 'Style' }).click();
    expect(await dialog.innerText()).not.toMatch(DIACRITIC);
});
