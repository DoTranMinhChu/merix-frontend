import { expect, test } from '@playwright/test';
import { cell, focusChart, frames, holdChunk, open, seed, workspace } from './chart';

// Bảng lệnh (project `desktop`). Dựa trên broker_intelligence `e2e/command-palette.e2e.ts`
// (`750b1eb`); viết lại cho MERIX: mã tìm qua `searchSymbols`, không chủ đề hay ngôn ngữ.

test.beforeEach(async ({ page }) => {
    await seed(page, {
        'merix.workspace': workspace({ indicators: [{ id: 'sma:p1', defId: 'sma' }] }),
    });
});

const palette = (page: import('@playwright/test').Page) =>
    page.getByRole('dialog', { name: 'Bảng lệnh' });

test('Ctrl+K opens it and "phat lai" finds Phát lại', async ({ page }) => {
    await open(page);
    await focusChart(page);
    await page.keyboard.press('Control+K');
    await expect(palette(page)).toBeVisible();
    const input = palette(page).getByRole('combobox');
    await expect(input).toBeFocused();
    await input.fill('phat lai');
    await expect(
        palette(page)
            .getByRole('option', { name: /Phát lại/ })
            .first(),
    ).toBeVisible();
});

test('text typed right after Ctrl+K, before the chunk arrives, is all kept', async ({ page }) => {
    const release = await holdChunk(page, 'CommandPalette');
    await open(page);
    await focusChart(page);
    await page.keyboard.press('Control+K');
    await page.keyboard.type('replay');
    await expect(palette(page)).toHaveCount(0);
    release();
    await expect(palette(page).getByRole('combobox')).toHaveValue('replay');
});

test('hpg then Enter switches the chart to HPG', async ({ page }) => {
    await open(page);
    await focusChart(page);
    await page.keyboard.press('Control+K');
    const input = palette(page).getByRole('combobox');
    await input.fill('hpg');
    await expect(palette(page).getByRole('option').first()).toContainText('HPG');
    await input.press('Enter');
    await expect(palette(page)).toHaveCount(0);
    await expect(cell(page)).toHaveAttribute('data-symbol', 'HPG');
    await expect(page).toHaveURL(/\/asset\/HPG$/);
});

test('Esc closes it and gives the focus back', async ({ page }) => {
    await open(page);
    const host = cell(page).locator('.chart-host');
    await focusChart(page);
    await page.keyboard.press('Control+K');
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(palette(page)).toHaveCount(0);
    await expect(host).toBeFocused();
});

test('it does not open over the indicator settings', async ({ page }) => {
    await open(page);
    // Đối chứng trước: bảng lệnh mở được và chunk đã về, nên một lần mở nhầm dưới đây hiện ngay.
    await focusChart(page);
    await page.keyboard.press('Control+K');
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(palette(page)).toHaveCount(0);
    await cell(page).getByRole('button', { name: 'Cài đặt SMA 20' }).click();
    const settings = cell(page).locator('.indicator-settings');
    await expect(settings).toBeVisible();
    await page.keyboard.press('Control+K');
    await frames(page);
    await expect(palette(page)).toHaveCount(0);
    await expect(settings).toBeVisible();
});
