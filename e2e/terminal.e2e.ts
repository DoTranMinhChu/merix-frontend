import os from 'node:os';
import { expect, test, type Page } from '@playwright/test';
import { DIACRITIC } from '../src/core/i18n/hardcoded';

// Terminal `/chart/[symbol]` trên máy tính (project `desktop`). Chỉ đọc DOM và `localStorage`.

const ready = (page: Page) => page.locator('[data-slot][data-ready="true"]');

/** Đặt sẵn khoá lưu trước khi trang chạy script. */
const seed = (page: Page, items: Record<string, string>) =>
    page.addInitScript((entries) => {
        for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
    }, items);

async function pickLayout(page: Page, name: string) {
    await page.getByRole('button', { name: 'Lưới biểu đồ' }).click();
    await page.getByRole('menuitemradio', { name }).click();
}

async function turnOnSync(page: Page, axis: string) {
    await page.getByRole('button', { name: 'Liên kết biểu đồ' }).click();
    await page.getByRole('menuitemcheckbox', { name: axis }).click();
    await page.keyboard.press('Escape');
}

async function searchSymbol(page: Page, symbol: string) {
    await page.locator('.top-bar .symbol-select').click();
    // Thanh trên của trang cũng có ô tìm: lấy ô trong khung tìm mã của terminal.
    const input = page.locator('.symbol-popover').getByRole('combobox');
    await input.fill(symbol);
    await input.press('Enter');
}

test('first chart frame under 1.5 s', async ({ page, request }) => {
    await request.get('/api/market?kind=bars&symbol=FPT&limit=500');
    await page.goto('/chart/FPT');
    await page.waitForFunction(
        () => performance.getEntriesByName('merix:first-chart-frame').length > 0,
    );
    const startTime = await page.evaluate(
        () => performance.getEntriesByName('merix:first-chart-frame')[0]!.startTime,
    );
    const machine = `${os.cpus()[0]!.model} · ${os.cpus().length} CPU · ${(os.totalmem() / 2 ** 30).toFixed(1)} GB · ${await page.evaluate(() => navigator.userAgent)}`;
    test.info().annotations.push(
        { type: 'first-chart-frame', description: `${startTime.toFixed(0)} ms` },
        { type: 'machine', description: machine },
    );
    console.log(`first-chart-frame ${startTime.toFixed(0)} ms — ${machine}`);
    expect(startTime).toBeLessThan(1500);
});

test('quad survives a reload', async ({ page }) => {
    await page.goto('/chart/FPT');
    await pickLayout(page, '4 biểu đồ');
    await expect(ready(page)).toHaveCount(4);
    await page.reload();
    await expect(ready(page)).toHaveCount(4);
    const layout = await page.evaluate(
        () => JSON.parse(localStorage.getItem('merix.workspace')!).layout,
    );
    expect(layout).toBe('quad');
});

test('symbol sync and URL', async ({ page }) => {
    await page.goto('/chart/FPT');
    await pickLayout(page, '4 biểu đồ');
    await expect(ready(page)).toHaveCount(4);
    await turnOnSync(page, 'Mã');
    await page.locator('[data-slot="1"]').click();
    await expect(page.locator('[data-slot="1"]')).toHaveAttribute('data-active', 'true');
    await searchSymbol(page, 'HPG');
    await expect(page.locator('[data-slot][data-symbol="HPG"]')).toHaveCount(4);
    await expect(page).toHaveURL(/\/chart\/HPG$/);
});

test('linked crosshair', async ({ page }) => {
    await page.goto('/chart/FPT');
    await pickLayout(page, '4 biểu đồ');
    await expect(ready(page)).toHaveCount(4);
    await turnOnSync(page, 'Chữ thập');
    const date = (slot: number) =>
        page.locator(`[data-slot="${slot}"] .chart-header .chart-meta`).nth(1);
    const last = await date(0).textContent();
    const box = (await page.locator('[data-slot="0"] .chart-host').boundingBox())!;
    // Giữa bên trái: một nến cũ, ngày khác nến cuối, để phép so có nghĩa.
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height / 2);
    await expect(date(0)).not.toHaveText(last!);
    await expect(date(1)).toHaveText((await date(0).textContent())!);
});

test('corrupt storage opens defaults', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(e.message));
    await seed(page, {
        'merix.workspace': '{',
        'merix.watchlists': 'nope',
        'merix-watchlist': '["FPT"]',
    });
    await page.goto('/chart/FPT');
    await expect(ready(page)).toHaveCount(1);
    await expect(page.locator('.watchlist-row .ticker')).toHaveText(['FPT']);
    // Khoá mới hỏng: danh mục từ khoá cũ chỉ nằm trong bộ nhớ; không khoá nào bị ghi đè hay xoá
    // chỉ vì vừa đọc (quyết định ở task 3).
    const stored = await page.evaluate(() => [
        localStorage.getItem('merix.workspace'),
        localStorage.getItem('merix.watchlists'),
        localStorage.getItem('merix-watchlist'),
    ]);
    expect(stored).toEqual(['{', 'nope', '["FPT"]']);
    expect(errors).toEqual([]);
});

test('home star reaches the terminal', async ({ page }) => {
    await page.goto('/');
    const star = page.locator('[data-star][aria-pressed="false"]').first();
    const symbol = (await star.getAttribute('data-star'))!;
    await star.click();
    await expect(page.locator(`[data-star="${symbol}"]`)).toHaveAttribute('aria-pressed', 'true');
    await page.goto('/chart/FPT');
    await expect(page.locator('.watchlist-row .ticker', { hasText: symbol })).toHaveCount(1);
});

// Trang ngủ trong bfcache thì lỡ sự kiện `storage`; ghi thẳng trong cùng thẻ cũng không phát sự
// kiện, nên đây là cách dựng lại tình huống đó.
const DEFAULT_LIST = (symbols: string[]) =>
    JSON.stringify({
        version: 1,
        lists: [{ id: 'default', name: '', symbols, sort: null }],
        active: 0,
        columns: null,
    });
const defaultList = (page: Page) =>
    page.evaluate(
        () => JSON.parse(localStorage.getItem('merix.watchlists')!).lists[0].symbols as string[],
    );

test('home star keeps symbols the terminal added meanwhile', async ({ page }) => {
    await page.goto('/');
    const star = page.locator('[data-star][aria-pressed="false"]').first();
    const symbol = (await star.getAttribute('data-star'))!;
    await page.evaluate((v) => localStorage.setItem('merix.watchlists', v), DEFAULT_LIST(['ZZZ1']));
    await star.click();
    expect(await defaultList(page)).toEqual(['ZZZ1', symbol]);
});

test('asset watch button keeps symbols the terminal added meanwhile', async ({ page }) => {
    await page.goto('/asset/FPT');
    await page.evaluate((v) => localStorage.setItem('merix.watchlists', v), DEFAULT_LIST(['ZZZ1']));
    await page.locator('#asset-watch').click();
    expect(await defaultList(page)).toEqual(['ZZZ1', 'FPT']);
});

test('Alt+ArrowUp keeps moving the focused watchlist row', async ({ page }) => {
    await seed(page, { 'merix-watchlist': '["FPT","VCB","HPG"]' });
    await page.goto('/chart/FPT');
    const hpg = page
        .locator('.watchlist-row')
        .filter({ has: page.locator('.ticker', { hasText: /^HPG$/ }) });
    await hpg.focus();
    await page.keyboard.press('Alt+ArrowUp');
    await expect(hpg).toBeFocused();
    await page.keyboard.press('Alt+ArrowUp');
    await expect(page.locator('.watchlist-row .ticker')).toHaveText(['HPG', 'FPT', 'VCB']);
    await expect(hpg).toBeFocused();
});

test('the narrowest watchlist has no overlapping numbers', async ({ page }) => {
    await seed(page, {
        'merix.workspace': JSON.stringify({
            version: 1,
            sidebar: { collapsed: false, width: 260, page: 'watchlist' },
        }),
        'merix-watchlist': '["VNINDEX","FPT","VCB"]',
    });
    await page.goto('/chart/FPT');
    await expect(page.locator('.watchlist-row .num').first()).not.toHaveText('—');
    // Chữ của mỗi ô (không phải hộp của ô: số căn phải tràn sang trái khi chật) không chạm chữ ô bên.
    const clashes = await page.locator('.watchlist-head, .watchlist-row').evaluateAll((rows) =>
        rows.flatMap((row, i) => {
            const spans = [...row.children].map((cell) => {
                const range = document.createRange();
                range.selectNodeContents(cell);
                const r = range.getBoundingClientRect();
                return { left: r.left, right: r.right };
            });
            return spans.slice(1).flatMap((s, k) => (s.left < spans[k]!.right ? [i] : []));
        }),
    );
    expect(clashes).toEqual([]);
    // Tiêu đề cột đọc trọn, không bị cắt thành "Thay đ…".
    const cut = await page
        .locator('.watchlist-sort')
        .evaluateAll((heads) =>
            heads.filter((h) => h.scrollWidth > h.clientWidth).map((h) => h.textContent),
        );
    expect(cut).toEqual([]);
});

test('unknown symbol', async ({ page }) => {
    const res = await page.goto('/chart/NOPE123');
    expect(res!.status()).toBe(404);
    // Trong khối báo lỗi, không phải mục "Biểu đồ" của thanh điều hướng (cùng href).
    await expect(page.locator('.chart-missing a[href="/chart/VNINDEX"]')).toHaveCount(1);
});

test('english', async ({ page }) => {
    await page.goto('/en/chart/FPT');
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(ready(page)).toHaveCount(1);
    // Tên công ty là dữ liệu của API (chỉ có tiếng Việt), không phải chữ của terminal: bỏ ra.
    const bar = await page.locator('.top-bar').evaluate((el) => {
        const name = el.querySelector<HTMLElement>('.symbol-name')?.innerText ?? '';
        return el.innerText.replace(name, '');
    });
    expect(bar).not.toMatch(DIACRITIC);
    const sidebar = page.locator('aside.sidebar');
    expect(await sidebar.getAttribute('aria-label')).not.toMatch(DIACRITIC);
    expect(await sidebar.locator('h2').textContent()).not.toMatch(DIACRITIC);
    await searchSymbol(page, 'HPG');
    await expect(page).toHaveURL(/\/en\/chart\/HPG$/);
    await page.getByRole('button', { name: 'Symbol details' }).click();
    await expect(page.locator('a.detail-link')).toHaveAttribute('href', '/en/asset/HPG');
});

test('nav points to the last symbol', async ({ page }) => {
    await page.goto('/chart/HPG');
    await expect(ready(page)).toHaveCount(1);
    await page.goto('/');
    await expect(page.locator('a[data-nav="chart"]')).toHaveAttribute('href', '/chart/HPG');
});

test('noindex and no CSP errors', async ({ page }) => {
    const messages: string[] = [];
    page.on('console', (m) => messages.push(m.text()));
    await page.goto('/chart/FPT');
    await expect(ready(page)).toHaveCount(1);
    await expect(page.locator('meta[name="robots"][content="noindex,nofollow"]')).toHaveCount(1);
    expect(messages.filter((m) => m.includes('Content Security Policy'))).toEqual([]);
    expect(await page.locator('#terminal-root > *').count()).toBeGreaterThan(0);
});

test('tablet portrait eight', async ({ page }) => {
    await page.setViewportSize({ width: 820, height: 1180 });
    await seed(page, { 'merix.workspace': JSON.stringify({ version: 1, layout: 'eight' }) });
    const start = Date.now();
    await page.goto('/chart/FPT');
    await expect(page.locator('[data-slot]')).toHaveCount(8);
    await expect(ready(page)).toHaveCount(8, { timeout: 15000 });
    // Thông tin, không phải ngưỡng: ô thứ 8 chờ lượt nạp lịch sử của bảy ô kia.
    test.info().annotations.push({
        type: 'eighth-cell-ready',
        description: `${Date.now() - start} ms`,
    });
    console.log(`eighth-cell-ready ${Date.now() - start} ms (820x1180)`);
    for (const box of await Promise.all(
        (await page.locator('[data-slot]').all()).map((cell) => cell.boundingBox()),
    )) {
        expect(box!.width).toBeGreaterThanOrEqual(160);
        expect(box!.height).toBeGreaterThanOrEqual(160);
    }
});

test('watchlist txt round trip', async ({ page }) => {
    await seed(page, { 'merix-watchlist': '["FPT","HPG"]' });
    await page.goto('/chart/FPT');
    await expect(page.locator('.watchlist-row .ticker')).toHaveText(['FPT', 'HPG']);
    const menu = page.getByRole('button', { name: 'Thao tác danh mục' });
    await menu.click();
    const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('menuitem', { name: 'Xuất .txt' }).click(),
    ]);
    const text = await (await download.createReadStream()).toArray();
    await page.locator('.watchlist input[type="file"]').setInputFiles({
        name: 'nhap.txt',
        mimeType: 'text/plain',
        buffer: Buffer.concat(text),
    });
    await expect(page.locator('.watchlist select option')).toHaveCount(2);
    await expect(page.locator('.watchlist select')).toHaveValue('1');
    await expect(page.locator('.watchlist-row .ticker')).toHaveText(['FPT', 'HPG']);
});
