import { expect, test, type Page } from '@playwright/test';
import {
    cell,
    colourPixels,
    dataRow,
    drag,
    hover,
    open,
    plot,
    priceTicks,
    rgbOf,
    seed,
    stored,
    textProbe,
    workspace,
} from './chart';

// So sánh mã (project `desktop`). Dựa trên broker_intelligence `e2e/compare.e2e.ts` (`750b1eb`);
// viết lại cho MERIX: đường so sánh đếm bằng điểm ảnh màu của nó trên lớp `series`, thang đọc từ
// nhãn trục engine vẽ, không có hook debug.

test.beforeEach(async ({ page }) => {
    await page.addInitScript(textProbe);
});

const row = (page: Page, symbol: string) =>
    cell(page).locator(`.compare-row[data-symbol="${symbol}"]`);

/** Màu đường so sánh của `symbol`, đọc ở chấm màu của dòng chú giải. */
const colourOf = async (page: Page, symbol: string) =>
    rgbOf(
        await row(page, symbol)
            .locator('.legend-swatch')
            .evaluate((el) => getComputedStyle(el).backgroundColor),
    );

const percentAxis = async (page: Page) => {
    const ticks = await priceTicks(page);
    return ticks.length > 0 && ticks.every((label) => label.endsWith('%'));
};

test('adding VNINDEX to FPT turns the axis to percent and draws a line', async ({ page }) => {
    await seed(page, { 'merix.workspace': workspace({}) });
    await open(page);
    await expect.poll(() => percentAxis(page)).toBe(false);
    await page.locator('.top-bar').getByRole('button', { name: 'So sánh với mã khác' }).click();
    const search = page.getByRole('dialog', { name: 'Chọn mã để so sánh' }).getByRole('combobox');
    await search.fill('VNINDEX');
    await expect(
        page.locator('.symbol-popover [role="option"]').filter({ hasText: 'VNINDEX' }).first(),
    ).toBeVisible();
    await search.press('Enter');
    await expect(row(page, 'VNINDEX')).toHaveCount(1);
    await expect(row(page, 'VNINDEX').locator('.legend-value').first()).not.toHaveText('–');
    await expect.poll(() => percentAxis(page)).toBe(true);
    const colour = await colourOf(page, 'VNINDEX');
    await expect.poll(() => colourPixels(page, colour)).toBeGreaterThan(100);
    expect((await stored(page)).slots[0]!['compare']).toEqual([{ symbol: 'VNINDEX' }]);
});

test('the value at a fixed bar holds while older pages load', async ({ page }) => {
    await seed(page, { 'merix.workspace': workspace({ compare: [{ symbol: 'VNINDEX' }] }) });
    const pages: string[] = [];
    page.on('request', (r) => {
        if (r.url().includes('kind=bars') && r.url().includes('before=')) pages.push(r.url());
    });
    await open(page);
    await expect(row(page, 'VNINDEX').locator('.legend-value').first()).not.toHaveText('–');
    await page.keyboard.press('Alt+D');
    await expect(page.locator('.data-window')).toBeVisible();
    const read = async () => ({
        date: await dataRow(page, 'Thời gian').textContent(),
        // Giá của chính VNINDEX ở nến ấy; phần trăm tính từ đầu khung nhìn nên đổi khi kéo.
        close: (await dataRow(page, 'VNINDEX').textContent())!.split(' (')[0],
    });
    await hover(page, 0.2);
    await expect(dataRow(page, 'VNINDEX')).not.toHaveText('–');
    const before = await read();
    expect(before.close).toMatch(/\d/);

    // Kéo về quá khứ tới khi có trang cũ của cả hai mã, rồi kéo về đúng chừng ấy.
    const width = (await plot(page)).width;
    const step = Math.round(width * 0.6);
    let moved = 0;
    const older = () =>
        ['symbol=FPT', 'symbol=VNINDEX'].every((s) => pages.some((url) => url.includes(s)));
    while (!older() && moved < step * 20) {
        await drag(page, step);
        moved += step;
    }
    expect(older()).toBe(true);
    await page.waitForLoadState('networkidle');
    while (moved > 0) {
        await drag(page, -step);
        moved -= step;
    }
    await hover(page, 0.2);
    await expect.poll(read).toEqual(before);
});

test('the eye hides the line and stays hidden after a reload', async ({ page }) => {
    await seed(page, { 'merix.workspace': workspace({ compare: [{ symbol: 'VNINDEX' }] }) });
    await open(page);
    await expect(row(page, 'VNINDEX').locator('.legend-value').first()).not.toHaveText('–');
    const colour = await colourOf(page, 'VNINDEX');
    await expect.poll(() => colourPixels(page, colour)).toBeGreaterThan(100);
    await row(page, 'VNINDEX').getByRole('button', { name: 'Ẩn VNINDEX' }).click();
    await expect(row(page, 'VNINDEX')).toHaveClass(/is-hidden/);
    await expect.poll(() => colourPixels(page, colour)).toBeLessThan(20);
    expect((await stored(page)).slots[0]!['compare']).toEqual([
        { symbol: 'VNINDEX', hidden: true },
    ]);
    await page.reload();
    await expect(cell(page)).toHaveAttribute('data-ready', 'true');
    await expect(row(page, 'VNINDEX')).toHaveClass(/is-hidden/);
    await expect(row(page, 'VNINDEX').getByRole('button', { name: 'Hiện VNINDEX' })).toHaveCount(1);
    await expect.poll(() => colourPixels(page, colour)).toBeLessThan(20);
});

test('× removes a symbol; removing the last gives the old scale back', async ({ page }) => {
    await seed(page, {
        'merix.workspace': workspace({
            scale: { mode: 'logarithmic', inverted: false, side: 'right' },
        }),
    });
    await open(page);
    const log = cell(page).locator('.range-bar').getByRole('button', { name: 'Thang logarit' });
    await expect(log).toHaveAttribute('aria-pressed', 'true');
    for (const symbol of ['VNINDEX', 'HPG']) {
        await page.locator('.top-bar').getByRole('button', { name: 'So sánh với mã khác' }).click();
        const search = page
            .getByRole('dialog', { name: 'Chọn mã để so sánh' })
            .getByRole('combobox');
        await search.fill(symbol);
        await expect(
            page.locator('.symbol-popover [role="option"]').filter({ hasText: symbol }).first(),
        ).toBeVisible();
        await search.press('Enter');
        await expect(row(page, symbol)).toHaveCount(1);
    }
    await expect.poll(() => percentAxis(page)).toBe(true);
    await expect(log).toBeDisabled();
    await row(page, 'HPG').getByRole('button', { name: 'Bỏ so sánh HPG' }).click();
    await expect(row(page, 'HPG')).toHaveCount(0);
    await expect(row(page, 'VNINDEX')).toHaveCount(1);
    await expect.poll(() => percentAxis(page)).toBe(true);
    await row(page, 'VNINDEX').getByRole('button', { name: 'Bỏ so sánh VNINDEX' }).click();
    await expect(cell(page).locator('.compare-row')).toHaveCount(0);
    await expect(log).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => percentAxis(page)).toBe(false);
    const slot = (await stored(page)).slots[0]!;
    expect(slot['compare']).toEqual([]);
    expect(slot['scale']).toMatchObject({ mode: 'logarithmic' });
});

test('the data window has a row for the comparison', async ({ page }) => {
    await seed(page, { 'merix.workspace': workspace({ compare: [{ symbol: 'VNINDEX' }] }) });
    await open(page);
    await page.keyboard.press('Alt+D');
    await expect(page.locator('.data-window')).toBeVisible();
    await hover(page, 0.5);
    await expect(dataRow(page, 'VNINDEX')).toHaveText(/^[\d.,]+ \([+−-]?[\d.,]+%\)$/);
});
