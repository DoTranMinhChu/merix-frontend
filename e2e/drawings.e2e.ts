import { expect, test, type Page, type Response } from '@playwright/test';
import { DIACRITIC } from '../src/core/i18n/hardcoded';

// Hình vẽ trên terminal `/asset/[symbol]` (project `desktop`). Chỉ đọc DOM và `localStorage`, không
// có hook debug; điểm bấm tính từ khung của biểu đồ trong ô.

const KEY = 'merix.drawings.FPT';
const BACKUP = 'merix.drawingsBackup.FPT';
/** `priceBasis` cũ hơn mọi lần tính lại đang có (tài liệu "trước" của test tính lại). */
const OLD_BASIS = '2026-12-01T00:00:00.000000Z';
const VN_OFFSET_MS = 7 * 3_600_000;

interface StoredDoc {
    version: number;
    symbol: string;
    priceBasis: string | null;
    drawings: {
        kind: string;
        anchors: { time: number; price: number }[];
        style: { color: string };
        symbols?: unknown;
    }[];
}

const ready = (page: Page) => page.locator('[data-slot][data-ready="true"]');
const rail = (page: Page) => page.locator('.drawing-rail button.tool');
const rows = (page: Page) => page.locator('.object-tree [role="treegrid"] [role="row"]');
const topBar = (page: Page) => page.locator('.top-bar');

/** Đặt sẵn khoá lưu trước khi trang chạy script. */
const seed = (page: Page, items: Record<string, string>) =>
    page.addInitScript((entries) => {
        for (const [key, value] of Object.entries(entries)) localStorage.setItem(key, value);
    }, items);

/** Mở trang và chờ tài liệu hình vẽ của ô đang chọn `ready` (rail hết khoá). */
async function open(page: Page, path = '/asset/FPT', cells = 1) {
    await page.goto(path);
    await expect(ready(page)).toHaveCount(cells);
    await expect(rail(page).first()).toBeEnabled();
}

/** Tài liệu đã lưu; null khi chưa có khoá hoặc khoá không phải JSON. */
const stored = (page: Page) =>
    page.evaluate((key) => {
        try {
            return JSON.parse(localStorage.getItem(key) ?? 'null') as StoredDoc | null;
        } catch {
            return null;
        }
    }, KEY);
const count = async (page: Page) => (await stored(page))?.drawings.length ?? 0;

/** Điểm trong khung biểu đồ của ô `slot`, theo tỷ lệ bề ngang, bề cao. */
async function at(page: Page, fx: number, fy: number, slot = 0) {
    const box = (await page.locator(`[data-slot="${slot}"] .chart-host`).boundingBox())!;
    return { x: box.x + box.width * fx, y: box.y + box.height * fy };
}

/** Alt+T rồi bấm hai điểm (30% và 70% bề ngang, 50% bề cao); chờ tài liệu được ghi. */
async function drawTrendline(page: Page, slot = 0) {
    const before = await count(page);
    await page.keyboard.press('Alt+T');
    for (const fx of [0.3, 0.7]) {
        const p = await at(page, fx, 0.5, slot);
        await page.mouse.click(p.x, p.y);
    }
    await expect.poll(() => count(page)).toBe(before + 1);
}

/** `check` đúng ở mọi khung hình trong `ms` (cho khẳng định phủ định; có hạn, không ngủ mù). */
async function holds(page: Page, check: () => Promise<void>, ms: number) {
    const end = Date.now() + ms;
    do {
        await check();
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
    } while (Date.now() < end);
}

/** Giữa đường xu hướng vừa vẽ: hai neo cùng giá nên đường nằm ngang ở 50% bề cao. */
const middle = (page: Page) => at(page, 0.5, 0.5);

async function openObjects(page: Page) {
    await page.getByRole('button', { name: 'Cây đối tượng' }).click();
    await expect(page.locator('.object-tree')).toBeVisible();
}

const style = {
    color: '#60A5FA',
    lineWidth: 1.5,
    lineStyle: 'solid',
    opacity: 1,
    fill: true,
    fontSize: 12,
};

/** Tài liệu theo basis cũ với một đường ngang giá 50 tại `time`. */
const oldDoc = (time: number) =>
    JSON.stringify({
        version: 1,
        symbol: 'FPT',
        priceBasis: OLD_BASIS,
        updatedAt: '2026-12-01T00:00:00.000Z',
        drawings: [
            {
                id: 'd-00000000-0000-4000-8000-000000000001',
                kind: 'horizontal',
                anchors: [{ time, price: 50 }],
                style,
                locked: false,
                visible: true,
            },
        ],
    });

test('draw, reload, still there', async ({ page, request }) => {
    const bars = await (await request.get('/api/market?kind=bars&symbol=FPT&limit=1')).json();
    await open(page);
    await drawTrendline(page);
    const doc = (await stored(page))!;
    expect(doc.version).toBe(1);
    expect(doc.symbol).toBe('FPT');
    expect(doc.drawings).toHaveLength(1);
    expect(doc.drawings[0]!.kind).toBe('trendline');
    expect(doc.drawings[0]).not.toHaveProperty('symbols');
    expect(typeof bars.priceBasis).toBe('string');
    expect(doc.priceBasis).toBe(bars.priceBasis);

    await page.reload();
    await expect(ready(page)).toHaveCount(1);
    await openObjects(page);
    await expect(rows(page)).toHaveCount(1);
});

test('undo and redo from the top bar', async ({ page }) => {
    await open(page);
    await openObjects(page);
    await drawTrendline(page);
    await expect(rows(page)).toHaveCount(1);
    await topBar(page).getByRole('button', { name: 'Hoàn tác' }).click();
    await expect(rows(page)).toHaveCount(0);
    await expect.poll(() => count(page)).toBe(0);
    await topBar(page).getByRole('button', { name: 'Làm lại' }).click();
    await expect(rows(page)).toHaveCount(1);
    await expect.poll(() => count(page)).toBe(1);
});

test('two cells on one symbol share drawings', async ({ page }) => {
    await seed(page, {
        'merix.workspace': JSON.stringify({
            version: 1,
            layout: 'two',
            slots: [{ symbol: 'FPT' }, { symbol: 'FPT' }],
        }),
    });
    await open(page, '/asset/FPT', 2);
    await expect(page.locator('[data-slot][data-symbol="FPT"]')).toHaveCount(2);
    await drawTrendline(page, 0);

    // Engine của ô 1 có hình ấy: bấm phải lên đúng chỗ của nó trong ô 1 ra menu của hình (lần bấm
    // cũng chọn ô 1). Hai ô cùng cỡ, cùng mã, cùng mốc nên hình ở cùng tỷ lệ trong ô.
    const p = await at(page, 0.5, 0.5, 1);
    await page.mouse.click(p.x, p.y, { button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Xoá', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-slot="1"]')).toHaveAttribute('data-active', 'true');
    await openObjects(page);
    await expect(rows(page)).toHaveCount(1);

    await rows(page).first().click();
    await page.keyboard.press('Delete');
    await expect(rows(page)).toHaveCount(0);
    await expect.poll(() => count(page)).toBe(0);
    expect((await stored(page))!.version).toBe(1);
});

test('shortcuts stay out of text fields', async ({ page }) => {
    await open(page);
    await openObjects(page);
    await drawTrendline(page);

    await page.locator('.top-bar .symbol-select').click();
    const input = page.locator('.symbol-popover').getByRole('combobox');
    await input.focus();
    await input.press('Control+z');
    // Khẳng định phủ định: giữ đúng trong một khoảng dài hơn lượt ghi trễ 150 ms của tài liệu.
    await holds(
        page,
        async () => {
            await expect(rows(page)).toHaveCount(1, { timeout: 0 });
            expect(await count(page)).toBe(1);
        },
        400,
    );

    // Đối chứng: cùng phím, focus ở biểu đồ, thì hình mất.
    await page.keyboard.press('Escape');
    await page.locator('[data-slot="0"] .chart-host').focus();
    await page.keyboard.press('Control+z');
    await expect(rows(page)).toHaveCount(0);
});

test('eraser', async ({ page }) => {
    await open(page);
    await drawTrendline(page);
    await page.getByRole('button', { name: 'Kiểu con trỏ' }).click();
    await page.getByRole('menuitemradio', { name: 'Tẩy' }).click();
    await expect(page.locator('[data-slot="0"]')).toHaveAttribute('data-cursor', 'eraser');

    const p = await middle(page);
    await page.mouse.click(p.x, p.y);
    await expect.poll(() => count(page)).toBe(0);

    await page.locator('[data-slot="0"] .chart-host').focus();
    await page.keyboard.press('Control+z');
    await expect.poll(() => count(page)).toBe(1);
});

test('context menu delete and undo', async ({ page }) => {
    await open(page);
    await drawTrendline(page);
    const p = await middle(page);
    await page.mouse.click(p.x, p.y, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Xoá', exact: true }).click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect.poll(() => count(page)).toBe(0);

    await topBar(page).getByRole('button', { name: 'Hoàn tác' }).click();
    await expect.poll(() => count(page)).toBe(1);
});

test('right-click and erase work right after reload', async ({ page }) => {
    await open(page);
    await drawTrendline(page);
    await page.reload();
    await expect(ready(page)).toHaveCount(1);
    await expect(rail(page).first()).toBeEnabled();

    // Ngay khi rail hết khoá, không rê chuột trước: hình nạp lại phải bấm trúng được.
    const p = await middle(page);
    await page.mouse.click(p.x, p.y, { button: 'right' });
    await expect(page.getByRole('menuitem', { name: 'Xoá', exact: true })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);

    await page.reload();
    await expect(ready(page)).toHaveCount(1);
    await expect(rail(page).first()).toBeEnabled();
    await page.getByRole('button', { name: 'Kiểu con trỏ' }).click();
    await page.getByRole('menuitemradio', { name: 'Tẩy' }).click();
    const q = await middle(page);
    await page.mouse.click(q.x, q.y);
    await expect.poll(() => count(page)).toBe(0);
});

test('properties are lazy and persist', async ({ page }) => {
    const scripts: Response[] = [];
    page.on('response', (r) => {
        if (/\/_astro\/[^?]+\.js(\?|$)/.test(r.url())) scripts.push(r);
    });
    /** Chunk của bảng thuộc tính: theo tên file, hoặc theo chữ chỉ bảng ấy có (tên bị băm). */
    const propertiesLoaded = async () => {
        for (const r of scripts) {
            if (r.url().includes('DrawingProperties')) return true;
            if ((await r.text()).includes('drawing-properties')) return true;
        }
        return false;
    };

    await open(page);
    expect(scripts.length).toBeGreaterThan(0);
    expect(await propertiesLoaded()).toBe(false);

    await drawTrendline(page);
    expect(await propertiesLoaded()).toBe(false);
    const p = await middle(page);
    await page.mouse.click(p.x, p.y, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Thuộc tính…' }).click();
    const dialog = page.locator('.drawing-properties');
    await expect(dialog).toBeVisible();
    expect(await propertiesLoaded()).toBe(true);

    // Ô màu đọc tên màu, không đọc mã hex; `exact` để không trúng ô "Nền Đỏ".
    await dialog.getByRole('button', { name: 'Đỏ', exact: true }).click();
    await dialog.getByRole('button', { name: 'Đóng bảng thuộc tính' }).click();
    await expect(dialog).toHaveCount(0);
    await expect.poll(async () => (await stored(page))?.drawings[0]?.style.color).toBe('#EF4444');

    await page.reload();
    await expect(ready(page)).toHaveCount(1);
    await expect(rail(page).first()).toBeEnabled();
    expect((await stored(page))!.drawings[0]!.style.color).toBe('#EF4444');
    // Engine cũng có màu ấy: bấm phải lên hình ngay sau khi nạp lại, mở bảng, ô màu đỏ đang chọn.
    const q = await middle(page);
    await page.mouse.click(q.x, q.y, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Thuộc tính…' }).click();
    await expect(dialog.getByRole('button', { name: 'Đỏ', exact: true })).toHaveAttribute(
        'aria-pressed',
        'true',
    );
});

test('rebase an old doc against the real API', async ({ page, request }) => {
    const adj = (await (
        await request.get('/api/market?kind=adjustments&symbol=FPT&since=2026-12-01T00:00:00Z')
    ).json()) as { basis: string; items: { from: string; to: string; factor: number }[] };
    // Không có đoạn nào thì test không chứng minh gì: phải có ít nhất một lần tính lại.
    expect(adj.items.length).toBeGreaterThan(0);
    const first = adj.items[0]!;
    const midDay = new Date((Date.parse(first.from) + Date.parse(first.to)) / 2)
        .toISOString()
        .slice(0, 10);
    // `sessionTime`: nửa đêm giờ Việt Nam của ngày ấy.
    const time = Date.parse(midDay) - VN_OFFSET_MS;
    await seed(page, { [KEY]: oldDoc(time) });

    await open(page);
    await expect.poll(async () => (await stored(page))?.priceBasis).toBe(adj.basis);
    const doc = (await stored(page))!;
    expect(doc.drawings).toHaveLength(1);
    expect(doc.drawings[0]!.anchors[0]!.time).toBe(time);
    expect(Math.abs(doc.drawings[0]!.anchors[0]!.price - 50 * first.factor)).toBeLessThan(1e-9);
});

test('failed adjustments hide drawings', async ({ page }) => {
    await page.route('**/api/market?kind=adjustments*', (r) => r.fulfill({ status: 504 }));
    const raw = oldDoc(Date.parse('2020-01-02') - VN_OFFSET_MS);
    await seed(page, { [KEY]: raw });
    await page.goto('/asset/FPT');
    await expect(ready(page)).toHaveCount(1);
    await expect(page.locator('.terminal-notices')).toContainText(
        'Chưa tính lại được hình vẽ theo giá điều chỉnh mới',
    );
    await expect(rail(page).first()).toBeDisabled();
    await openObjects(page);
    await expect(rows(page)).toHaveCount(0);
    await expect(page.locator('.object-empty')).toBeVisible();
    expect(await page.evaluate((key) => localStorage.getItem(key), KEY)).toBe(raw);
});

test('corrupt drawings doc is backed up', async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
    });
    page.on('pageerror', (e) => errors.push(e.message));
    await seed(page, { [KEY]: '{' });
    await open(page);
    await drawTrendline(page);
    expect(await page.evaluate((key) => localStorage.getItem(key), BACKUP)).toBe('{');
    const doc = (await stored(page))!;
    expect(doc.version).toBe(1);
    expect(doc.drawings).toHaveLength(1);
    expect(errors).toEqual([]);
});

test('english tool names', async ({ page }) => {
    await open(page, '/en/asset/FPT');
    const carets = page.locator('.drawing-rail .tool-more');
    const n = await carets.count();
    expect(n).toBeGreaterThanOrEqual(8);
    // Chữ thấy được, cộng tooltip và tên cho trình đọc màn hình (`title`, `aria-label`).
    const labels = (root: string) =>
        page.evaluate(
            (sel) =>
                [...document.querySelectorAll(`${sel}, ${sel} [title], ${sel} [aria-label]`)]
                    .flatMap((el) => [el.getAttribute('title'), el.getAttribute('aria-label')])
                    .filter((x): x is string => x !== null)
                    .join('\n'),
            root,
        );
    const texts: string[] = [await labels('.drawing-rail')];
    for (let i = 0; i < n; i++) {
        await carets.nth(i).click();
        const menu = page.getByRole('menu');
        await expect(menu).toBeVisible();
        texts.push(await menu.innerText(), await labels('[role="menu"]'));
        await page.keyboard.press('Escape');
        await expect(menu).toHaveCount(0);
    }
    // Thanh trên: nút hoàn tác, làm lại và các nút icon khác chỉ có tooltip.
    texts.push(await labels('.top-bar .tb-button'));
    const all = texts.join('\n');
    expect(all).not.toMatch(DIACRITIC);
    expect(all).toContain('Price target');
    expect(all).toContain('Lock all drawings');
});
