import { expect } from '@playwright/test';
import { accountBox, forgetAccounts, newAccount, signIn, test } from './account';
import { open, ready, seed, workspace } from './chart';
import { horizontalOverflow } from './overflow';

const bar = (page: import('@playwright/test').Page) => page.locator('.top-bar');

test.afterAll(forgetAccounts);

test.beforeEach(async ({ page }) => {
    await seed(page, { 'merix.workspace': workspace({}) });
});

test('at 768 px nothing scrolls sideways and the layout is picked from More', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await open(page);
    const more = bar(page).getByRole('button', { name: 'Thao tác khác' });
    await expect(more).toBeVisible();
    await expect(bar(page).locator('.tb-item.folded').first()).toBeAttached();
    expect(await horizontalOverflow(page, '.top-bar')).toEqual([]);
    await expect(bar(page).locator('.tb-item[data-tb="layout"]')).toHaveClass(/folded/);
    await expect(bar(page).locator('.tb-item[data-tb="layout"]')).toBeHidden();

    await more.click();
    const menu = page.getByRole('menu', { name: 'Thao tác khác' });
    await menu.getByRole('menuitem', { name: 'Lưới biểu đồ' }).click();
    await page
        .getByRole('menu', { name: 'Lưới biểu đồ' })
        .getByRole('menuitemradio', { name: '4 biểu đồ' })
        .click();
    await expect(ready(page)).toHaveCount(4);
    expect(await horizontalOverflow(page, '.top-bar')).toEqual([]);
});

test('at 1440 px no button is folded', async ({ page }) => {
    await open(page);
    await expect(bar(page).locator('.tb-item').first()).toBeVisible();
    await expect(bar(page).locator('.tb-item.folded')).toHaveCount(0);
    const button = (name: string) => bar(page).getByRole('button', { name, exact: true });
    await expect(button('Lưới biểu đồ')).toBeVisible();
    await expect(button('Liên kết biểu đồ')).toHaveCount(0);
    expect(await horizontalOverflow(page, '.top-bar')).toEqual([]);
    await bar(page).getByRole('button', { name: 'Thao tác khác' }).click();
    const menu = page.getByRole('menu', { name: 'Thao tác khác' });
    await expect(menu.getByRole('menuitem')).toHaveText([
        /^Cỡ giao diện/,
        /^Tìm lệnh/,
        'Lưu ảnh chụp',
        'Chép biểu đồ thành ảnh',
        'Sao chép liên kết',
        'Xuất các nến đang xem',
        'Cửa sổ dữ liệu',
        'Soạn công thức',
        'Kiểm thử',
        'Cài đặt biểu đồ',
        'Phím tắt',
    ]);
});

test('the account box never widens the site bar', async ({ page }) => {
    test.setTimeout(90_000);
    const acc = await newAccount();
    for (const user of [null, acc]) {
        if (user) await signIn(page, user);
        for (const width of [360, 390, 768]) {
            await page.setViewportSize({ width, height: 900 });
            for (const path of ['/', '/asset/FPT']) {
                await page.goto(path);
                // Trang biểu đồ trên điện thoại chỉ có nút quay lại, không có ô tài khoản.
                if (path === '/') await expect(accountBox(page)).toBeInViewport({ ratio: 1 });
                else await expect(page.locator('header.top .back')).toBeInViewport({ ratio: 1 });
                expect(
                    await page.evaluate(() => document.documentElement.scrollWidth),
                    `${path} at ${width}`,
                ).toBeLessThanOrEqual(width);
                expect(await horizontalOverflow(page, 'header.top')).toEqual([]);
            }
            if (user && width === 390)
                await page.screenshot({ path: test.info().outputPath('top-bar-390.png') });
        }
    }
});
