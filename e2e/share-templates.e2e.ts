import { expect, test, type Page } from '@playwright/test';
import { cell, open, ready, seed, stored } from './chart';

// Liên kết chia sẻ và mẫu biểu đồ (project `desktop`). Dựa trên broker_intelligence
// `e2e/layouts.e2e.ts` và `e2e/library.e2e.ts` (`750b1eb`); viết lại cho MERIX: liên kết
// `#view=1.…`, mẫu ở `merix.workspace` riêng (`merix.chartTemplates`).

const SLOTS = [
    {
        symbol: 'FPT',
        range: '6M',
        indicators: [{ id: 'rsi:p1', defId: 'rsi' }],
        compare: [{ symbol: 'VNINDEX' }],
    },
    { symbol: 'HPG', range: '6M', indicators: [{ id: 'sma:p2', defId: 'sma' }] },
    { symbol: 'VCB', range: '6M', indicators: [] },
    { symbol: 'VNINDEX', range: '1Y', timeframe: '1W', indicators: [] },
];

const legendNames = (page: Page, slot: number) =>
    cell(page, slot).locator('.legend-row:not(.compare-row) .legend-name');

/** Mở lưới bốn `SLOTS` rồi chép liên kết của nó từ menu "Thêm"; trả URL trong bộ nhớ tạm. */
async function copyQuadLink(page: Page): Promise<string> {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await seed(page, {
        'merix.workspace': JSON.stringify({ version: 3, layout: 'quad', slots: SLOTS }),
    });
    await open(page, '/chart/FPT', 4);
    await expect(cell(page).locator('.compare-row[data-symbol="VNINDEX"]')).toHaveCount(1);
    // "Sao chép liên kết" chỉ có trong menu "Thêm" (task 12).
    await page.locator('.top-bar').getByRole('button', { name: 'Thao tác khác' }).click();
    await page.getByRole('menuitem', { name: 'Sao chép liên kết' }).click();
    await expect(page.locator('.terminal-notices')).toContainText('Đã sao chép liên kết');
    const url = await page.evaluate(() => navigator.clipboard.readText());
    expect(url).toMatch(/\/chart\/FPT#view=1\.[A-Za-z0-9_-]+$/);
    return url;
}

const undoLink = (page: Page) =>
    page
        .locator('.terminal-notices p', { hasText: 'Đã mở biểu đồ từ liên kết' })
        .getByRole('button', { name: 'Hoàn tác' })
        .click();

test('a copied link opens the same quad in an empty browser, and undo gives the old one back', async ({
    page,
    browser,
}) => {
    const url = await copyQuadLink(page);

    const context = await browser.newContext({ locale: 'vi-VN' });
    const fresh = await context.newPage();
    await fresh.goto(url);
    await expect(ready(fresh)).toHaveCount(4);
    // Hash đã xoá: tải lại hay chép URL không mở lại liên kết.
    await expect.poll(() => new URL(fresh.url()).hash).toBe('');
    await expect(fresh.locator('[data-slot]')).toHaveCount(4);
    for (const [i, slot] of SLOTS.entries())
        await expect(cell(fresh, i)).toHaveAttribute('data-symbol', slot.symbol);
    await expect(legendNames(fresh, 0)).toHaveText(['RSI 14']);
    await expect(cell(fresh, 0).locator('.compare-row[data-symbol="VNINDEX"]')).toHaveCount(1);
    await expect(legendNames(fresh, 1)).toHaveText(['SMA 20']);
    const ws = await stored(fresh);
    // Kho luôn giữ đủ tám ô; bốn ô đầu là của liên kết.
    expect(ws.slots.slice(0, 4).map((s) => s['symbol'])).toEqual(SLOTS.map((s) => s.symbol));
    expect(ws.slots[0]!['compare']).toEqual([{ symbol: 'VNINDEX' }]);
    expect(ws.slots[3]!['timeframe']).toBe('1W');

    // Hoàn tác: về kho đã lưu trước khi mở liên kết. Kho trống nên là mặc định: một ô, mã mặc định
    // (không phải mã trên URL của liên kết, quyết định của task 9).
    await undoLink(fresh);
    await expect(fresh.locator('[data-slot]')).toHaveCount(1);
    await expect(ready(fresh)).toHaveCount(1);
    await expect(cell(fresh, 0).locator('.compare-row')).toHaveCount(0);
    await expect(legendNames(fresh, 0)).not.toHaveText(['RSI 14']);
    const undone = await stored(fresh);
    expect(undone.layout).toBe('single');
    expect(undone.slots[0]!['compare']).toEqual([]);
    const symbol = undone.slots[0]!['symbol'] as string;
    await expect(cell(fresh, 0)).toHaveAttribute('data-symbol', symbol);
    await expect(fresh).toHaveURL(new RegExp(`/chart/${symbol}$`));
    await context.close();
});

test('undo after a link gives back the store that was there, not the defaults', async ({
    page,
    browser,
}) => {
    const url = await copyQuadLink(page);
    // Trình duyệt kia đã có kho riêng: một ô MWG, khung tuần, MACD; khác hẳn mặc định và liên kết.
    const context = await browser.newContext({ locale: 'vi-VN' });
    const fresh = await context.newPage();
    const prior = {
        symbol: 'MWG',
        range: '1Y',
        timeframe: '1W',
        indicators: [{ id: 'macd:p1', defId: 'macd' }],
    };
    await seed(fresh, {
        'merix.workspace': JSON.stringify({ version: 3, layout: 'single', slots: [prior] }),
    });
    await fresh.goto(url);
    await expect(ready(fresh)).toHaveCount(4);
    await expect(cell(fresh, 0)).toHaveAttribute('data-symbol', 'FPT');

    await undoLink(fresh);
    await expect(fresh.locator('[data-slot]')).toHaveCount(1);
    await expect(ready(fresh)).toHaveCount(1);
    await expect(cell(fresh, 0)).toHaveAttribute('data-symbol', 'MWG');
    await expect(fresh).toHaveURL(/\/chart\/MWG$/);
    await expect(legendNames(fresh, 0)).toHaveText([/^MACD/]);
    const undone = await stored(fresh);
    expect(undone.layout).toBe('single');
    expect(undone.slots[0]).toMatchObject(prior);
    await context.close();
});

test('a saved template applies timeframe, type and indicators but keeps the symbol', async ({
    page,
}) => {
    await seed(page, {
        'merix.workspace': JSON.stringify({
            version: 3,
            layout: 'single',
            slots: [
                {
                    symbol: 'FPT',
                    range: '1Y',
                    timeframe: '1W',
                    chartType: 'heikinAshi',
                    indicators: [{ id: 'rsi:p1', defId: 'rsi' }],
                },
            ],
        }),
    });
    await open(page);
    const bar = page.locator('.top-bar');
    await bar.getByRole('button', { name: 'Mẫu biểu đồ' }).click();
    await page.getByRole('menuitem', { name: 'Lưu mẫu biểu đồ…' }).click();
    const name = bar.getByRole('textbox', { name: 'Tên mẫu' });
    await name.fill('Tuần HA');
    await name.press('Enter');
    await expect(name).toHaveCount(0);
    expect(
        JSON.parse((await page.evaluate(() => localStorage.getItem('merix.chartTemplates')))!),
    ).toMatchObject({ version: 1, templates: [{ name: 'Tuần HA', timeframe: '1W' }] });

    // Sang mã khác, về nến ngày, kiểu thường, không chỉ báo.
    await page.locator('.top-bar .symbol-select').click();
    const input = page.locator('.symbol-popover').getByRole('combobox');
    await input.fill('HPG');
    await input.press('Enter');
    await expect(cell(page)).toHaveAttribute('data-symbol', 'HPG');
    await bar.getByRole('button', { name: 'Nến ngày' }).click();
    await bar.getByRole('button', { name: 'Kiểu biểu đồ' }).click();
    await page.getByRole('menuitemradio', { name: 'Thường', exact: true }).click();
    await expect(page.getByRole('menu')).toHaveCount(0);
    await cell(page).getByRole('button', { name: 'Gỡ bỏ RSI 14' }).click();
    await expect(legendNames(page, 0)).toHaveCount(0);

    await bar.getByRole('button', { name: 'Mẫu biểu đồ' }).click();
    await page.getByRole('menuitem', { name: 'Tuần HA', exact: true }).click();
    await expect(cell(page)).toHaveAttribute('data-symbol', 'HPG');
    await expect(bar.getByRole('button', { name: 'Nến tuần' })).toHaveAttribute(
        'aria-pressed',
        'true',
    );
    await expect(
        cell(page).locator('.chart-header .chart-meta', { hasText: 'Heikin Ashi' }),
    ).toHaveCount(1);
    await expect(legendNames(page, 0)).toHaveText(['RSI 14']);
    const slot = (await stored(page)).slots[0]!;
    expect(slot['symbol']).toBe('HPG');
    expect(slot['timeframe']).toBe('1W');
    expect(slot['chartType']).toBe('heikinAshi');
    expect((slot['indicators'] as { defId: string }[]).map((each) => each.defId)).toEqual(['rsi']);
});
