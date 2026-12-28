import { expect, test } from '@playwright/test';
import { horizontalOverflow } from './overflow';

// Terminal `/chart/[symbol]` trên điện thoại (project `phone`: 390×844, cảm ứng).

const tabBar = 'nav.mobile-tab-bar';
const scrollWidth = (page: import('@playwright/test').Page) =>
    page.evaluate(() => document.documentElement.scrollWidth);

test('one chart and a tab bar', async ({ page }) => {
    await page.goto('/chart/FPT');
    await expect(page.locator('[data-slot][data-ready="true"]')).toHaveCount(1);
    await expect(page.locator('[data-slot]')).toHaveCount(1);
    await expect(page.locator(`${tabBar} button`)).toHaveCount(4);
    expect(await scrollWidth(page)).toBeLessThanOrEqual(390);
    // `scrollWidth` không thấy phần bị `.chart-main` cắt: soi từng phần tử của ô và thanh thẻ.
    expect(await horizontalOverflow(page, '[data-slot]')).toEqual([]);
    expect(await horizontalOverflow(page, tabBar)).toEqual([]);
});

test('eight on a phone mounts one chart', async ({ page }) => {
    await page.addInitScript(() =>
        localStorage.setItem('merix.workspace', JSON.stringify({ version: 1, layout: 'eight' })),
    );
    await page.goto('/chart/FPT');
    await expect(page.locator('[data-slot][data-ready="true"]')).toHaveCount(1);
    await expect(page.locator('[data-slot]')).toHaveCount(1);
    await expect(page.locator('.slot-switcher')).toContainText('1/8');
});

test('landscape', async ({ page }) => {
    await page.goto('/chart/FPT');
    await expect(page.locator('[data-slot][data-ready="true"]')).toHaveCount(1);
    await page.setViewportSize({ width: 844, height: 390 });
    // Nằm ngang vẫn là bố cục điện thoại (cao ≤ 499 và cảm ứng): thanh thẻ thành cột ở mép phải.
    await expect(page.locator(tabBar)).toBeVisible();
    await expect
        .poll(async () => (await page.locator(tabBar).boundingBox())!.x)
        .toBeGreaterThanOrEqual(844 - 80);
    const cell = (await page.locator('[data-slot]').boundingBox())!;
    expect(cell.height).toBeGreaterThanOrEqual(200);
    expect(await scrollWidth(page)).toBeLessThanOrEqual(844);
});

test('Back closes More', async ({ page }) => {
    await page.goto('/chart/FPT');
    await expect(page.locator('[data-slot][data-ready="true"]')).toHaveCount(1);
    await page.locator(`${tabBar} [data-tab="more"]`).click();
    const drawer = page.locator('.more-drawer');
    await expect(drawer).toBeVisible();
    await page.goBack();
    await expect(drawer).toHaveCount(0);
    await expect(page).toHaveURL(/\/chart\/FPT$/);
});

test('the indicators tab adds an indicator and Back closes it', async ({ page }) => {
    await page.goto('/chart/FPT');
    await expect(page.locator('[data-slot][data-ready="true"]')).toHaveCount(1);
    const tab = page.locator(`${tabBar} [data-tab="indicators"]`);
    await tab.click();
    const drawer = page.locator('.more-drawer');
    await expect(drawer.locator('.indicator-browser.panel')).toBeVisible();
    // Ô tìm không tự lấy tiêu điểm: bàn phím ảo không che danh sách.
    await expect(drawer.getByRole('combobox')).not.toBeFocused();
    await drawer.getByRole('option', { name: /^RSI/ }).click();
    await expect(drawer).toHaveCount(0);
    await expect(page.locator('.terminal-notices')).toContainText('RSI 14');
    await tab.click();
    await expect(drawer).toBeVisible();
    await page.goBack();
    await expect(drawer).toHaveCount(0);
    await expect(page).toHaveURL(/\/chart\/FPT$/);
});
