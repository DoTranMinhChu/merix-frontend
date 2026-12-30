import { expect, type Page } from '@playwright/test';
import { DIACRITIC } from '../src/core/i18n/hardcoded';
import { drawHorizontal, pickRange, stored, test } from './account';
import { cell, open, seed, workspace } from './chart';
import { hasNumber, legendRow } from './formulas';
import { frameText, horizontalOverflow } from './overflow';
import { scanPanel } from './tools';

// Trang Lọc mã `/scan`: điều kiện có sẵn, bảng và biểu đồ thật bên cạnh. Lọc bằng công thức ở `scan.e2e.ts`.

const set = (page: Page) => page.locator('[data-set]:not([hidden])');
const rows = (page: Page) => set(page).locator('tr[data-s]');
const list = (page: Page) => page.locator('.screen-found select[name="c"]');
/** Mã của dòng đang chọn cũng là mã trên biểu đồ. */
async function onChart(page: Page, symbol: string): Promise<void> {
    await expect(set(page).locator('tr[aria-current]')).toHaveAttribute('data-s', symbol);
    await expect(cell(page)).toHaveAttribute('data-symbol', symbol);
    await expect(cell(page)).toHaveAttribute('data-ready', 'true');
}
const symbolAt = async (page: Page, i: number) => (await rows(page).nth(i).getAttribute('data-s'))!;

test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('the counts and the table of the condition in the address are there', async ({ page }) => {
        await page.goto('/scan?c=mua');
        await expect(list(page)).toHaveValue('mua');
        const option = await list(page).locator('option[value="mua"]').textContent();
        const count = Number(/\((\d+)\)\s*$/.exec(option!)![1]);
        await expect(rows(page)).toHaveCount(count);
        await expect(page.locator('h1')).toHaveCount(1);
        await expect(page.getByText(/Lọc trong 250 mã/)).toHaveCount(2); // Một cho mỗi khổ màn hình.
        if (count > 0)
            await expect(rows(page).first().getByRole('link')).toHaveAttribute(
                'href',
                `/asset/${await symbolAt(page, 0)}`,
            );
    });
});

test.describe('desktop', () => {
    test.skip(({ isMobile }) => isMobile, 'biểu đồ cạnh bảng chỉ có trên máy tính');

    test('choosing rows and conditions drives the real chart', async ({ page }) => {
        await page.goto('/scan');
        await expect(page.locator('header.top [aria-current="page"]')).toHaveText('Lọc mã');
        await onChart(page, await symbolAt(page, 0));
        // Đủ thanh công cụ: thanh trên, cột vẽ, cột icon.
        for (const part of ['.top-bar', '.drawing-rail', '.widget-bar', '.range-bar'])
            await expect(page.locator(`.screen-chart ${part}`), part).toBeVisible();

        await rows(page).nth(1).locator('td').last().click();
        await onChart(page, await symbolAt(page, 1));
        await page.keyboard.press('ArrowDown');
        await onChart(page, await symbolAt(page, 2));

        await list(page).selectOption('rsi70');
        await expect(page).toHaveURL(/\/scan\?c=rsi70$/);
        await onChart(page, await symbolAt(page, 0));
        await hasNumber(page, 'RSI 14');
        await list(page).selectOption('mua');
        await expect(legendRow(page, 'RSI 14')).toHaveCount(0);
        await page.reload();
        await expect(list(page)).toHaveValue('mua');
    });

    test('nothing of the page is written into the layout of the visitor; a drawing is', async ({
        page,
    }) => {
        const mine = workspace({ indicators: [{ id: 'ema:a', defId: 'ema' }] });
        await seed(page, { 'merix.workspace': mine });
        await page.goto('/scan?c=rsi70');
        await hasNumber(page, 'RSI 14');
        // Bố cục và chỉ báo của người dùng vẫn được dùng.
        await expect(legendRow(page, 'EMA 20')).toHaveCount(1);
        const lost = page.getByText(
            'Thay đổi trên biểu đồ ở trang này không được lưu, trừ hình vẽ.',
        );
        await expect(lost).toHaveCount(0);
        await pickRange(page, '1Y');
        await expect(lost).toBeVisible();
        expect(JSON.parse((await stored(page, 'merix.workspace'))!)).toEqual(JSON.parse(mine));

        // Đưa biểu đồ về FPT qua ô tìm mã, vẽ, rồi mở trang mã: hình ở đó.
        await page.locator('.screen-chart .symbol-select').click();
        const search = page.locator('.symbol-popover').getByRole('combobox');
        await search.fill('FPT');
        await search.press('Enter');
        await expect(cell(page)).toHaveAttribute('data-symbol', 'FPT');
        await expect(cell(page)).toHaveAttribute('data-ready', 'true');
        await drawHorizontal(page);
        await expect(page).toHaveURL(/\/scan\?c=rsi70$/);
        // Bấm lại đúng dòng đã chọn trước đó thì biểu đồ về mã ấy.
        await rows(page).first().locator('td').last().click();
        await onChart(page, await symbolAt(page, 0));
        await open(page, '/asset/FPT');
        await expect(legendRow(page, 'RSI 14')).toHaveCount(0);
        const kept = JSON.parse((await stored(page, 'merix.drawings.FPT'))!);
        expect(kept.drawings).toHaveLength(1);
    });

    test('old links with a formula lead here, and Back leaves', async ({ page }) => {
        await page.goto('/library');
        await page.goto('/chart/FPT#scan=999999999');
        await expect(page).toHaveURL(/\/scan\?c=mine#scan=999999999$/);
        await expect(scanPanel(page)).toBeVisible();
        await expect(list(page)).toHaveValue('mine');
        // Không có phiên bản ấy: nói vậy, mẫu sẵn vẫn dùng được.
        await expect(scanPanel(page)).toContainText('không tìm thấy trong thư viện');
        await page.goBack();
        await expect(page).toHaveURL(/\/library$/);
        // Công thức đang soạn không có ở thẻ này.
        await page.goto('/scan#scan=formula');
        await expect(page.getByRole('alert')).toContainText('Không thấy công thức đang soạn');
        await expect(scanPanel(page)).toBeVisible();
    });

    test('the arrow keys of an open menu do not change the stock', async ({ page }) => {
        await page.goto('/scan');
        const first = await symbolAt(page, 0);
        await onChart(page, first);
        await page
            .locator('.screen-chart .top-bar')
            .getByRole('button', { name: 'Thao tác khác' })
            .click();
        await expect(page.getByRole('menu')).toBeVisible();
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('ArrowDown');
        await expect(set(page).locator('tr[aria-current]')).toHaveAttribute('data-s', first);
        await page.keyboard.press('Escape');
        await rows(page).first().getByRole('link').focus();
        await page.keyboard.press('ArrowDown');
        await expect(rows(page).nth(1).getByRole('link')).toBeFocused();
        await onChart(page, await symbolAt(page, 1));
    });

    test('the table scrolls, never the page, from 1024 to 1920', async ({ page }) => {
        for (const [width, height] of [
            [1024, 768],
            [1366, 768],
            [1440, 900],
            [1920, 1080],
        ] as const) {
            await page.setViewportSize({ width, height });
            await page.goto('/scan?c=mua');
            await expect(cell(page)).toHaveAttribute('data-ready', 'true');
            const size = await page.evaluate(() => {
                const { scrollWidth, scrollHeight } = document.documentElement;
                return [scrollWidth, scrollHeight];
            });
            expect(size, `${width}`).toEqual([width, height]);
            expect(await horizontalOverflow(page, '.screen-found'), `${width}`).toEqual([]);
        }
    });
});

test('phone: a list, and a tap opens the page of the symbol', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'chỉ project phone');
    await page.goto('/scan');
    await expect(page.locator('.screen-list')).toBeHidden();
    await list(page).selectOption('mua');
    await expect(page).toHaveURL(/\?c=mua$/);
    expect(await horizontalOverflow(page, '.screen-found')).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    // Không tải biểu đồ nhỏ cạnh bảng.
    await expect(page.locator('.chart-host')).toHaveCount(0);
    const symbol = await symbolAt(page, 1);
    await rows(page).nth(1).tap();
    await expect(page).toHaveURL(new RegExp(`/asset/${symbol}$`));
    await page.goBack();
    await expect(list(page)).toHaveValue('mua');
    await expect(rows(page).nth(1)).toBeVisible();
});

test('the English page has no Vietnamese', async ({ page, isMobile }) => {
    await page.goto('/en/scan?c=mine');
    await expect(scanPanel(page)).toBeVisible();
    if (!isMobile) await expect(cell(page)).toHaveAttribute('data-ready', 'true');
    // Tên công ty là tên riêng.
    await page.evaluate(() =>
        document.querySelectorAll('.screen-table small').forEach((el) => el.remove()),
    );
    expect(await frameText(page, '.screen-page')).not.toMatch(DIACRITIC);
});
