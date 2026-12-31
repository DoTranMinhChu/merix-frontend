import { expect, test } from '@playwright/test';
import { horizontalOverflow } from './overflow';

// Terminal `/asset/[symbol]` trên điện thoại (project `phone`: 390×844, cảm ứng).

const tabBar = 'nav.mobile-tab-bar';
const scrollWidth = (page: import('@playwright/test').Page) =>
    page.evaluate(() => document.documentElement.scrollWidth);

test('one chart and a tab bar', async ({ page }) => {
    await page.goto('/asset/FPT');
    await expect(page.locator('[data-slot][data-ready="true"]')).toHaveCount(1);
    await expect(page.locator('[data-slot]')).toHaveCount(1);
    // Theo dõi, Chỉ báo, Thêm; "Biểu đồ" chỉ có ở hàng thẻ của trang mã.
    await expect(page.locator(`${tabBar} button`)).toHaveCount(3);
    expect(await scrollWidth(page)).toBeLessThanOrEqual(390);
    // `scrollWidth` không thấy phần bị `.chart-main` cắt: soi từng phần tử của ô và thanh thẻ.
    expect(await horizontalOverflow(page, '[data-slot]')).toEqual([]);
    expect(await horizontalOverflow(page, tabBar)).toEqual([]);
});

test('eight on a phone mounts one chart', async ({ page }) => {
    await page.addInitScript(() =>
        localStorage.setItem('merix.workspace', JSON.stringify({ version: 1, layout: 'eight' })),
    );
    await page.goto('/asset/FPT');
    await expect(page.locator('[data-slot][data-ready="true"]')).toHaveCount(1);
    await expect(page.locator('[data-slot]')).toHaveCount(1);
    await expect(page.locator('.slot-switcher')).toContainText('1/8');
});

test('landscape', async ({ page }) => {
    await page.goto('/asset/FPT');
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
    await page.goto('/asset/FPT');
    await expect(page.locator('[data-slot][data-ready="true"]')).toHaveCount(1);
    await page.locator(`${tabBar} [data-tab="more"]`).click();
    const drawer = page.locator('.more-drawer');
    await expect(drawer).toBeVisible();
    await page.goBack();
    await expect(drawer).toHaveCount(0);
    await expect(page).toHaveURL(/\/asset\/FPT$/);
});

/** Hộp nằm trọn trong khung nhìn 390×844 và không có gì tràn ngang. */
async function fits(page: import('@playwright/test').Page, selector: string) {
    const box = (await page.locator(selector).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y + box.height).toBeLessThanOrEqual(844);
    expect(await horizontalOverflow(page, selector)).toEqual([]);
}

test('More lists the viewing features of 1e', async ({ page }) => {
    await page.goto('/asset/FPT');
    await expect(page.locator('[data-slot][data-ready="true"]')).toHaveCount(1);
    await page.locator(`${tabBar} [data-tab="more"]`).click();
    const drawer = page.locator('.more-drawer');
    for (const name of [
        'So sánh với mã khác',
        'Phát lại',
        'Mẫu biểu đồ',
        'Cửa sổ dữ liệu',
        'Lưu ảnh chụp',
        'Chép biểu đồ thành ảnh',
        'Sao chép liên kết',
        'Xuất các nến đang xem',
        'Soạn công thức',
        'Cài đặt biểu đồ',
        'Tìm lệnh',
    ])
        await expect(drawer.getByRole('button', { name }), name).toBeVisible();
    expect(await horizontalOverflow(page, '.more-drawer')).toEqual([]);
});

test('More opens the data window as a sheet', async ({ page }) => {
    await page.goto('/asset/FPT');
    await expect(page.locator('[data-slot][data-ready="true"]')).toHaveCount(1);
    await page.locator(`${tabBar} [data-tab="more"]`).click();
    await page.locator('.more-drawer').getByRole('button', { name: 'Cửa sổ dữ liệu' }).click();
    const sheet = page.locator('.more-drawer', { has: page.locator('.data-window') });
    await expect(sheet).toBeVisible();
    // Điện thoại không trỏ chuột: tấm đọc nến cuối.
    await expect(
        sheet
            .locator('.data-row')
            .filter({ has: page.locator('.data-label', { hasText: /^Thời gian$/ }) })
            .locator('.data-value'),
    ).toHaveText(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(await horizontalOverflow(page, '.data-window')).toEqual([]);
    await page.goBack();
    await expect(sheet).toHaveCount(0);
});

test('the chart settings and the command palette fit 390×844', async ({ page }) => {
    await page.goto('/asset/FPT');
    await expect(page.locator('[data-slot][data-ready="true"]')).toHaveCount(1);
    await page.locator(`${tabBar} [data-tab="more"]`).click();
    await page.locator('.more-drawer').getByRole('button', { name: 'Cài đặt biểu đồ' }).click();
    const settings = page.getByRole('dialog', { name: 'Cài đặt biểu đồ' });
    await expect(settings).toBeVisible();
    await fits(page, '.chart-settings');
    await settings.getByRole('button', { name: 'Đóng' }).first().click();
    await expect(settings).toHaveCount(0);

    await page.locator(`${tabBar} [data-tab="more"]`).click();
    await page.locator('.more-drawer').getByRole('button', { name: 'Tìm lệnh' }).click();
    const palette = page.getByRole('dialog', { name: 'Bảng lệnh' });
    await expect(palette).toBeVisible();
    await palette.getByRole('combobox').fill('phat lai');
    await expect(palette.getByRole('option').first()).toBeVisible();
    await fits(page, '.command-palette');
});

test('the indicators tab adds an indicator and Back closes it', async ({ page }) => {
    await page.goto('/asset/FPT');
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
    await expect(page).toHaveURL(/\/asset\/FPT$/);
});
