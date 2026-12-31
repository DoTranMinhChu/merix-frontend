import { expect, test, type Page } from '@playwright/test';
import { legendField, open, ready, searchSymbol, seed, stored, workspace } from './chart';
import { horizontalOverflow } from './overflow';

// Trang mã `/asset/[symbol]` ngoài phần biểu đồ: dãy số, các ngăn của mã, địa chỉ cũ, điện thoại.
// Cần backend có `/api/v1/symbol-overview` và `/api/v1/market-board`.

const facts = (page: Page) => page.locator('.facts');
const panels = (page: Page) => page.locator('.sidebar .symbol-panels');
const button = (page: Page, name: string) =>
    page.locator('.widget-bar').getByRole('button', { name, exact: true });
const tab = (page: Page, name: string) =>
    page.getByRole('tablist', { name: 'Thông tin về mã' }).getByRole('tab', { name, exact: true });

test('old chart addresses move here and keep query and hash', async ({ page, request }) => {
    for (const [from, to] of [
        ['/chart/fpt?x=1', '/asset/FPT?x=1'],
        ['/en/chart/FPT', '/en/asset/FPT'],
    ]) {
        const res = await request.get(from!, { maxRedirects: 0 });
        expect(res.status()).toBe(301);
        expect(res.headers().location).toBe(to);
    }
    // Trình duyệt mang phần `#` sang địa chỉ mới; terminal nhận nó và báo liên kết hỏng.
    await page.goto('/chart/FPT#view=hong');
    await expect(page).toHaveURL(/\/asset\/FPT$/);
    await expect(ready(page)).toHaveCount(1);
    await expect(page.locator('.terminal-notices')).toContainText('Liên kết');
});

test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false });
    test('the page still tells the price, the forecast, the sessions and the news', async ({
        page,
    }) => {
        await page.goto('/asset/FPT');
        await expect(page.locator('h1')).toHaveText(/^\s*FPT, .+, \d+\.\d\d, [+−]?\d+\.\d\d%\s*$/);
        await expect(facts(page)).toContainText('Tham chiếu');
        const aside = page.locator('.symbol-aside');
        await expect(aside).toBeVisible();
        for (const name of ['Dự báo', 'Phiên gần đây', 'Tin mới'])
            await expect(aside.getByRole('heading', { name })).toBeVisible();
        await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
        await expect(page.locator('h1')).toHaveCount(1);
    });
});

test.describe('desktop', () => {
    test.skip(({ isMobile }) => isMobile, 'cột icon chỉ có trên máy tính');

    test('a new visitor sees the forecast and the sessions; the bar opens the other panels', async ({
        page,
    }) => {
        await open(page);
        await expect(page.locator('.symbol-aside')).toHaveCount(0);
        await expect(panels(page).getByRole('heading')).toHaveText(['Dự báo', 'Phiên gần đây']);
        await expect(
            panels(page).locator('[data-table="forecast"] tbody th[scope="row"]').first(),
        ).toHaveText('1 phiên');
        await button(page, 'Tin mới').click();
        await expect(panels(page).getByRole('heading')).toHaveText(['Tin mới']);
        await button(page, 'Cùng ngành').click();
        const peer = panels(page).locator('[data-table="peers"] tbody tr').first();
        const symbol = (await peer.getAttribute('data-s'))!;
        await peer.click();
        // Biểu đồ, địa chỉ, dãy số và tiêu đề cùng sang mã đó.
        await expect(page.locator(`[data-slot][data-symbol="${symbol}"]`)).toHaveCount(1);
        await expect(page).toHaveURL(new RegExp(`/asset/${symbol}$`));
        await expect(facts(page)).toHaveAttribute('aria-label', `Số liệu của ${symbol}`);
        await expect(page).toHaveTitle(new RegExp(`^${symbol}`));
        await expect(page.locator('h1')).toHaveText(new RegExp(`^${symbol}, `));
        await expect(facts(page)).not.toHaveClass(/busy/);
    });

    test('the last session of the figures is the last bar of the chart', async ({ page }) => {
        await open(page);
        const price = /, (\d[\d,]*\.\d\d), /.exec((await page.locator('h1').textContent())!)![1]!;
        await expect(legendField(page, 'Đ')).toHaveText(price);
    });

    test('an index has no ceiling, no foreign flow, no news and no sector', async ({ page }) => {
        await open(page);
        await searchSymbol(page, 'VNINDEX');
        await expect(page.locator('h1')).toHaveText(/^VN-Index, 1,/);
        for (const label of ['Trần', 'Sàn', 'Khối ngoại'])
            await expect(facts(page)).not.toContainText(label);
        await expect(button(page, 'Tin mới')).toHaveCount(0);
        await expect(button(page, 'Cùng ngành')).toHaveCount(0);
        await expect(page.locator('.facts .watch')).toBeHidden();
    });

    test('a late answer never replaces the figures of the symbol on screen', async ({ page }) => {
        await open(page);
        await page.route(/kind=overview&symbol=VCB/, async (route) => {
            await new Promise((done) => setTimeout(done, 1500));
            await route.continue().catch(() => {});
        });
        await searchSymbol(page, 'VCB');
        await searchSymbol(page, 'HPG');
        await expect(page.locator('h1')).toHaveText(/^HPG, /);
        await page.waitForTimeout(1800);
        await expect(page.locator('h1')).toHaveText(/^HPG, /);
    });

    test('a failed answer is one line with a retry that works', async ({ page }) => {
        await open(page);
        await page.route(/kind=overview&symbol=HPG/, (route) => route.abort());
        await searchSymbol(page, 'HPG');
        const retry = facts(page).getByRole('button', { name: 'Thử lại' });
        await expect(retry).toBeVisible();
        await page.unroute(/kind=overview&symbol=HPG/);
        await retry.click();
        await expect(facts(page)).toContainText('Tham chiếu');
    });

    test('the saved "details" page opens the forecast; another saved page stays', async ({
        page,
    }) => {
        const sidebar = (name: string) =>
            workspace({}, { sidebar: { collapsed: false, width: 320, page: name } });
        await seed(page, { 'merix.workspace': sidebar('details') });
        await open(page);
        await expect(button(page, 'Dự báo')).toHaveAttribute('aria-pressed', 'true');
        await page.evaluate((v) => localStorage.setItem('merix.workspace', v), sidebar('objects'));
        await page.reload();
        await expect(button(page, 'Cây đối tượng')).toHaveAttribute('aria-pressed', 'true');
    });

    test('a saved watch list opens the forecast once; a later choice stays', async ({ page }) => {
        await seed(page, {
            'merix.workspace': workspace(
                {},
                { sidebar: { collapsed: false, width: 320, page: 'watchlist' } },
            ),
        });
        await open(page);
        await expect(button(page, 'Dự báo')).toHaveAttribute('aria-pressed', 'true');
        await button(page, 'Danh mục theo dõi').click();
        await expect(page.locator('.sidebar .watchlist')).toBeVisible();
        await page.reload();
        await expect(button(page, 'Danh mục theo dõi')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('.sidebar .watchlist')).toBeVisible();
    });

    test('two tabs: each follows what the other saves, keeps its symbol, and they never answer each other', async ({
        page,
        context,
    }) => {
        await context.addInitScript(() => {
            const set = Storage.prototype.setItem;
            Storage.prototype.setItem = function (key: string, value: string) {
                if (key === 'merix.workspace')
                    document.documentElement.dataset.writes = String(
                        Number(document.documentElement.dataset.writes ?? 0) + 1,
                    );
                set.call(this, key, value);
            };
        });
        const other = await context.newPage();
        await open(page);
        await open(other, '/asset/VCB');
        const writes = (each: Page) =>
            each.evaluate(() => Number(document.documentElement.dataset.writes ?? 0));
        const week = (each: Page) => each.getByRole('button', { name: 'Nến tuần', exact: true });
        const before = await writes(other);
        await week(page).click();
        await expect(week(other)).toHaveAttribute('aria-pressed', 'true');
        await expect(other.locator('[data-slot][data-symbol="VCB"]')).toHaveCount(1);
        const mine = await writes(page);
        await page.waitForTimeout(500);
        expect([await writes(page), await writes(other)]).toEqual([mine, before]);
        // Trang kia lưu tiếp thì không đánh mất thứ trang này vừa đổi.
        await button(other, 'Tin mới').click();
        expect((await stored(other)).slots[0]).toMatchObject({ symbol: 'VCB', timeframe: '1W' });
        await expect(button(page, 'Tin mới')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('[data-slot][data-symbol="FPT"]')).toHaveCount(1);
    });

    // Các ô của thư viện chỉ báo.
    for (const [list, names] of [
        ['sma:20,sma:50', ['SMA 20', 'SMA 50']],
        ['ema:12,ema:26', ['EMA 12', 'EMA 26']],
        ['donchian', ['DC']],
        ['bbands', ['BB']],
        ['atr', ['ATR']],
        ['rsi', ['RSI']],
        ['macd', ['MACD']],
        ['stochastic', ['Stoch']],
        ['volumeMa', ['Vol']],
    ] as const)
        test(`#indicator=${list} shows on the chart and is saved only when kept`, async ({
            page,
        }) => {
            await seed(page, { 'merix.workspace': workspace({}) });
            await open(page, `/asset/FPT#indicator=${list}`);
            await expect(page).toHaveURL(/\/asset\/FPT$/);
            const ids = async () =>
                ((await stored(page)).slots[0]!.indicators as { defId: string }[]).map(
                    (each) => each.defId,
                );
            for (const name of names)
                await expect(
                    page.locator('.chart-legend', { hasText: name }).first(),
                ).toBeVisible();
            expect(await ids()).toEqual([]);
            await page
                .locator('.terminal-notices')
                .getByRole('button', { name: 'Giữ lại' })
                .click();
            expect(await ids()).toEqual(list.split(',').map((part) => part.split(':')[0]));
        });

    test('two links of the library in turn leave nothing behind', async ({ page }) => {
        const mine = [{ id: 'ema:a', defId: 'ema' }];
        await seed(page, { 'merix.workspace': workspace({ indicators: mine }) });
        const legend = (name: string) => page.locator('.chart-legend', { hasText: name }).first();
        await open(page, '/asset/FPT#indicator=rsi');
        await expect(legend('RSI')).toBeVisible();
        await page.goto('/library');
        await open(page, '/asset/FPT#indicator=macd');
        await expect(legend('MACD')).toBeVisible();
        await expect(page.locator('.chart-legend', { hasText: 'RSI' })).toHaveCount(0);
        await page.reload();
        await expect(legend('EMA')).toBeVisible();
        await expect(page.locator('.chart-legend', { hasText: 'MACD' })).toHaveCount(0);
        expect((await stored(page)).slots[0]!.indicators).toEqual(mine);
    });

    test('nothing scrolls but the panel, from 1024 to 1920', async ({ page }) => {
        for (const width of [1024, 1100, 1366, 1920]) {
            await page.setViewportSize({ width, height: 768 });
            await open(page);
            const size = await page.evaluate(() => {
                const { scrollWidth, scrollHeight } = document.documentElement;
                return [scrollWidth, scrollHeight];
            });
            expect(size, `${width}`).toEqual([width, 768]);
            expect(await horizontalOverflow(page, '.facts'), `${width}`).toEqual([]);
        }
    });
});

test('phone: tabs above the chart, back button, star', async ({ page, isMobile }) => {
    test.skip(!isMobile, 'chỉ project phone');
    await open(page);
    await expect(tab(page, 'Biểu đồ')).toHaveAttribute('aria-selected', 'true');
    expect(await horizontalOverflow(page, '.facts')).toEqual([]);
    // Biểu đồ không ở trên màn hình thì dãy số nói giá; ba dòng ở mọi thẻ.
    const now = page.locator('.facts .f-now');
    await expect(now).toBeHidden();
    const strip = (await page.locator('.facts-row').boundingBox())!.height;
    for (const [name, table] of [
        ['Dự báo', 'forecast'],
        ['Phiên', 'sessions'],
        ['Cùng ngành', 'peers'],
    ]) {
        await tab(page, name!).tap();
        await expect(tab(page, name!)).toHaveAttribute('aria-selected', 'true');
        await expect(page.locator(`[data-table="${table}"]`)).toBeVisible();
        expect(await horizontalOverflow(page, '.symbol-panels')).toEqual([]);
        await expect(now).toHaveText(/^FPT\s*\d+\.\d\d [+−]?\d+\.\d\d%$/);
        await expect(page.locator('.facts .f-up')).toBeVisible({ visible: name !== 'Dự báo' });
        expect((await page.locator('.facts-row').boundingBox())!.height).toBe(strip);
    }
    await tab(page, 'Biểu đồ').tap();
    await expect(page.locator('.sidebar')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    const star = page.locator('.facts .watch');
    const box = (await star.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(40);
    await star.tap();
    await expect(star).toHaveAttribute('aria-pressed', 'true');
});
