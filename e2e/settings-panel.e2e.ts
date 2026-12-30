import { expect, test, type Page } from '@playwright/test';
import {
    cell,
    colourPixels,
    dataRow,
    focusChart,
    hover,
    open,
    plot,
    rgbOf,
    seed,
    stored,
    visibleCsv,
    workspace,
} from './chart';

// Cài đặt biểu đồ, bảng dưới (cửa sổ dữ liệu), chép ảnh và CSV (project `desktop`). Dựa trên
// broker_intelligence `e2e/conveniences.e2e.ts` và `e2e/chart-types.e2e.ts` (`750b1eb`); viết lại
// cho MERIX: màu nến đọc bằng điểm ảnh của lớp `series`.

const UP = rgbOf('#16c784');
const MAGENTA = rgbOf('#FF00FF');

async function openChartSettings(page: Page) {
    const box = await plot(page);
    await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.3, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Cài đặt biểu đồ…' }).click();
    const dialog = page.getByRole('dialog', { name: 'Cài đặt biểu đồ' });
    await expect(dialog).toBeVisible();
    return dialog;
}

test('the up colour repaints rising candles, survives a reload, and resets', async ({ page }) => {
    await seed(page, { 'merix.workspace': workspace({}) });
    await open(page);
    await expect.poll(() => colourPixels(page, UP)).toBeGreaterThan(200);
    expect(await colourPixels(page, MAGENTA)).toBe(0);

    const dialog = await openChartSettings(page);
    const hex = dialog
        .locator('.settings-part', { has: page.getByRole('group', { name: 'Màu tăng' }) })
        .getByRole('textbox', { name: 'Mã màu (hex)' });
    await hex.fill('#FF00FF');
    await hex.press('Enter');
    await expect.poll(() => colourPixels(page, MAGENTA)).toBeGreaterThan(200);
    expect((await stored(page)).chartSettings).toEqual({ upColor: '#FF00FF' });
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    await page.reload();
    await expect(cell(page)).toHaveAttribute('data-ready', 'true');
    await expect.poll(() => colourPixels(page, MAGENTA)).toBeGreaterThan(200);

    const again = await openChartSettings(page);
    await again.getByRole('button', { name: 'Về mặc định' }).click();
    await expect.poll(() => colourPixels(page, MAGENTA)).toBe(0);
    await expect.poll(() => colourPixels(page, UP)).toBeGreaterThan(200);
    expect((await stored(page)).chartSettings).toEqual({});
});

test('Alt+D opens the data window with OHLC and the raw prices where they differ', async ({
    page,
}) => {
    await seed(page, { 'merix.workspace': workspace({ range: 'ALL' }) });
    await open(page);
    await focusChart(page);
    await page.keyboard.press('Alt+D');
    const panel = page.locator('.bottom-panel');
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('Trỏ vào một nến để xem số liệu.');
    // Nến cũ: giá đã điều chỉnh (cổ tức, chia tách về sau) khác giá gốc.
    await hover(page, 0.5);
    for (const label of ['M', 'C', 'T', 'Đ']) await expect(dataRow(page, label)).toHaveText(/\d/);
    for (const label of ['M', 'C', 'T', 'Đ']) {
        const raw = dataRow(page, `Giá gốc ${label}`);
        await expect(raw).toHaveText(/\d/);
        expect(await raw.textContent()).not.toBe(await dataRow(page, label).textContent());
    }
    expect((await stored(page)).panel.open).toBe(true);
});

test('dragging the panel edge resizes it, and the height survives a reload', async ({ page }) => {
    await seed(page, {
        'merix.workspace': workspace({}, { panel: { open: true, height: 240 } }),
    });
    await open(page);
    const panel = page.locator('.bottom-panel');
    await expect(panel).toBeVisible();
    const before = (await panel.boundingBox())!;
    expect(Math.round(before.height)).toBe(240);
    const edge = (await page.locator('.panel-resizer').boundingBox())!;
    const x = edge.x + edge.width / 2;
    const y = edge.y + edge.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 100, { steps: 10 });
    await page.mouse.up();
    await expect.poll(async () => Math.round((await panel.boundingBox())!.height)).toBe(340);
    await expect.poll(async () => (await stored(page)).panel.height).toBe(340);
    await page.reload();
    await expect(cell(page)).toHaveAttribute('data-ready', 'true');
    await expect.poll(async () => Math.round((await panel.boundingBox())!.height)).toBe(340);
});

test('copying the chart puts a PNG on the clipboard', async ({ page }) => {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await seed(page, { 'merix.workspace': workspace({}) });
    await open(page);
    await focusChart(page);
    await page.keyboard.press('Alt+C');
    const notices = page.locator('.terminal-notices');
    await expect(notices).toContainText(
        /Đã chép ảnh biểu đồ|Trình duyệt không cho chép ảnh, đã tải ảnh xuống/,
    );
    const copied = (await notices.textContent())!.includes('Đã chép ảnh biểu đồ');
    test.skip(!copied, 'Edge headless không cho ghi ảnh vào clipboard: trang đã tải ảnh xuống');
    const types = await page.evaluate(async () =>
        (await navigator.clipboard.read()).flatMap((item) => item.types),
    );
    expect(types).toContain('image/png');
});

test('the CSV export starts with the header row', async ({ page }) => {
    await seed(page, { 'merix.workspace': workspace({}) });
    await open(page);
    const lines = await visibleCsv(page);
    expect(lines[0]).toBe('\uFEFFdate,open,high,low,close,volume');
    expect(lines.length).toBeGreaterThan(20);
    expect(lines[1]).toMatch(/^\d{4}-\d{2}-\d{2},/);
});
