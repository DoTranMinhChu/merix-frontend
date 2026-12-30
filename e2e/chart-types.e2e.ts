import { expect, test, type Page } from '@playwright/test';
import {
    axisTexts,
    cell,
    frames,
    legendChange,
    legendField,
    open,
    seed,
    textProbe,
    visibleCsv,
    workspace,
} from './chart';

// Kiểu biến đổi (project `desktop`). Dựa trên broker_intelligence `e2e/chart-types.e2e.ts`
// (`750b1eb`); viết lại cho MERIX: số viên đếm bằng CSV nến đang thấy, ô giá cuối đọc từ chữ engine
// vẽ lên lớp `series`, không có hook debug.

test.beforeEach(async ({ page }) => {
    await page.addInitScript(textProbe);
});

/** Chọn kiểu biến đổi trong menu "Kiểu biểu đồ"; kiểu có tham số giữ menu mở thì Esc đóng. */
async function chooseType(page: Page, name: string) {
    await page.locator('.top-bar').getByRole('button', { name: 'Kiểu biểu đồ' }).click();
    await page.getByRole('menuitemradio', { name, exact: true }).click();
    if (await page.getByRole('menu').count()) await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
}

/** Ô giá cuối trên trục (lớp `series`; không chỉ báo nên chỉ có ô này). */
async function lastPriceLabel(page: Page): Promise<string | undefined> {
    await frames(page);
    return (await axisTexts(page, 'series'))[0]?.text;
}

const meta = (page: Page) => cell(page).locator('.chart-header .chart-meta');

test('Heikin Ashi is named in the legend and the axis shows the real last close', async ({
    page,
}) => {
    await seed(page, {
        'merix.workspace': workspace({ symbol: 'HPG', chartType: 'heikinAshi' }),
    });
    await open(page, '/asset/HPG');
    await expect(meta(page).filter({ hasText: /^Heikin Ashi$/ })).toHaveCount(1);
    await expect.poll(() => lastPriceLabel(page)).toBeTruthy();
    const ha = (await lastPriceLabel(page))!;
    // Chú giải đọc nến đã vẽ: giá đóng Heikin Ashi là trung bình, khác giá đóng thật.
    await expect(legendField(page, 'Đ')).not.toHaveText(ha);
    await chooseType(page, 'Thường');
    await expect(meta(page).filter({ hasText: /^Heikin Ashi$/ })).toHaveCount(0);
    await expect.poll(() => lastPriceLabel(page)).toBe(ha);
    await expect(legendField(page, 'Đ')).toHaveText(ha);
});

test('Renko on HPG has at least 20 bricks, and a fixed box changes the count', async ({ page }) => {
    await seed(page, {
        'merix.workspace': workspace({ symbol: 'HPG', range: 'ALL', chartType: 'renko' }),
    });
    await open(page, '/asset/HPG');
    await expect(meta(page).filter({ hasText: /^Renko$/ })).toHaveCount(1);
    const bricks = async () => (await visibleCsv(page)).length - 1;
    await expect.poll(bricks).toBeGreaterThanOrEqual(20);
    const atr = await bricks();

    await page.locator('.top-bar').getByRole('button', { name: 'Kiểu biểu đồ' }).click();
    await page.getByLabel('Kích thước hộp: cách tính').selectOption('fixed');
    const size = page.getByLabel('Kích thước hộp', { exact: true });
    await size.fill('5');
    await size.press('Enter');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toHaveCount(0);
    await expect
        .poll(async () => {
            const slot = (await page.evaluate(
                () => JSON.parse(localStorage.getItem('merix.workspace')!).slots[0],
            )) as { chartTypeParams: { renkoBox: unknown } };
            return slot.chartTypeParams.renkoBox;
        })
        .toEqual({ kind: 'fixed', value: 5 });
    await expect.poll(bricks).not.toBe(atr);
    expect(await bricks()).toBeGreaterThan(0);
});

test('Kagi and Line Break show the real change in the legend', async ({ page }) => {
    await seed(page, { 'merix.workspace': workspace({ symbol: 'HPG' }) });
    await open(page, '/asset/HPG');
    await expect(legendChange(page)).toHaveText(/%$/);
    const real = (await legendChange(page).textContent())!;
    for (const type of ['Kagi', 'Line Break']) {
        await chooseType(page, type);
        await expect(meta(page).filter({ hasText: new RegExp(`^${type}$`) })).toHaveCount(1);
        await expect(cell(page)).toHaveAttribute('data-ready', 'true');
        await expect(legendChange(page), type).toHaveText(real);
    }
});
