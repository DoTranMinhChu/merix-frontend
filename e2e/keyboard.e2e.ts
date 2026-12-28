import { expect, test } from '@playwright/test';
import { cell, focusChart, open, seed, stored, workspace } from './chart';

// Phím tắt (project `desktop`). Dựa trên broker_intelligence `e2e/keyboard.e2e.ts` (`750b1eb`);
// viết lại cho MERIX: bảng phím của MERIX, đổi phím lưu ở `merix.shortcuts`.

test.beforeEach(async ({ page }) => {
    await seed(page, { 'merix.workspace': workspace({}) });
});

test('? opens the shortcut list', async ({ page }) => {
    await open(page);
    await focusChart(page);
    await page.keyboard.press('?');
    const dialog = page.getByRole('dialog', { name: 'Phím tắt' });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.shortcut-row', { hasText: 'Tới một ngày' })).toContainText(
        'Alt + G',
    );
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
});

test('goToDate moved to Alt+J opens the date box on Alt+J only, after a reload too', async ({
    page,
}) => {
    await open(page);
    await focusChart(page);
    await page.keyboard.press('?');
    const help = page.getByRole('dialog', { name: 'Phím tắt' });
    await help.getByRole('button', { name: 'Đổi Tới một ngày' }).click();
    await expect(help.getByRole('button', { name: 'Đổi Tới một ngày' })).toHaveText(
        'Nhấn một phím…',
    );
    await page.keyboard.press('Alt+J');
    await expect(help.locator('.shortcut-row', { hasText: 'Tới một ngày' })).toContainText(
        'Alt + J',
    );
    await page.keyboard.press('Escape');
    await expect(help).toHaveCount(0);
    const shortcuts = await page.evaluate(() => localStorage.getItem('merix.shortcuts'));
    expect(JSON.parse(shortcuts!)).toMatchObject({ version: 1, overrides: { goToDate: {} } });

    const date = page.getByRole('dialog', { name: 'Tới ngày' });
    for (const round of ['before', 'after reload']) {
        await focusChart(page);
        await page.keyboard.press('Alt+G');
        // Hai khung hình cho Solid dựng hộp nếu có mở nhầm, rồi mới khẳng định là không.
        await page.evaluate(
            () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))),
        );
        await expect(date, round).toHaveCount(0);
        await page.keyboard.press('Alt+J');
        await expect(date, round).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(date).toHaveCount(0);
        if (round === 'before') {
            await page.reload();
            await expect(cell(page)).toHaveAttribute('data-ready', 'true');
        }
    }
});

test('typing f on the chart opens the symbol search with f', async ({ page }) => {
    await open(page);
    await focusChart(page);
    await page.keyboard.press('f');
    const input = page.getByRole('dialog', { name: 'Tìm mã' }).getByRole('combobox');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue(/^f$/i);
});

test('typing 3 opens the timeframe box with 3', async ({ page }) => {
    await open(page);
    await focusChart(page);
    await page.keyboard.press('3');
    const input = page.getByRole('textbox', { name: 'Đổi khung thời gian' });
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('3');
});

test('Alt+2 switches to weekly bars', async ({ page }) => {
    await open(page);
    await focusChart(page);
    await page.keyboard.press('Alt+2');
    await expect(
        page.locator('.top-bar').getByRole('button', { name: 'Nến tuần' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await stored(page)).slots[0]!['timeframe']).toBe('1W');
    await expect(cell(page)).toHaveAttribute('data-ready', 'true');
});
