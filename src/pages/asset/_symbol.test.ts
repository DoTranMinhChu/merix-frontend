/** Trang mã khi backend không trả dự báo: mã có thật khác mã đã thôi giao dịch và mã không tồn tại. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearApiCache } from '@core/api/cache';
import { backend, openPage } from '../_openPage';
import AssetPage from './[symbol].astro';

const PRICES = [
    { date: '2026-12-28', open: 9950, high: 9990, low: 9500, close: 9790, volume: 31300 },
    { date: '2026-12-29', open: 9760, high: 9790, low: 9400, close: 9790, volume: 58100 },
];
const DSH = {
    symbol: 'DSH',
    name: 'Công ty Cổ phần Đông Sơn Holdings',
    level: 'STOCK',
    exchange: 'HSX',
    prices: PRICES,
};
const DAR = {
    symbol: 'DAR',
    name: 'Công ty Cổ phần Xe lửa Dĩ An',
    level: 'STOCK',
    exchange: null,
    prices: PRICES.map((p, i) => ({ ...p, date: `2022-05-${30 + i}` })),
};
const NOT_READY: [number, unknown] = [404, { code: 'FORECAST_NOT_READY', message: 'not yet' }];

/** Mã không có dự báo; thị trường có giá tới 29/12/2026. */
const withoutForecast = (stock: typeof DSH | typeof DAR) => ({
    '/api/v1/forecasts': NOT_READY,
    '/api/v1/market-series': [200, { ...stock, currency: 'VND' }] as [number, unknown],
    '/api/v1/market-snapshot': [200, { items: [stock], nextCursor: null }] as [number, unknown],
    '/api/v1/data-status': [200, { latestTradingDate: '2026-12-29' }] as [number, unknown],
});
const open = (symbol: string, locale: 'vi' | 'en' = 'vi') =>
    openPage(AssetPage, `/asset/${symbol}`, { symbol }, locale);
const NOINDEX = /<meta name="robots" content="noindex/;

beforeEach(clearApiCache);
afterEach(() => vi.unstubAllGlobals());

describe('trang mã chưa có dự báo', () => {
    it('a listed stock without a forecast is a page with its name, exchange, price and chart', async () => {
        backend(withoutForecast(DSH));
        const { status, html } = await open('DSH');
        expect(status).toBe(200);
        expect(html).toContain('Chưa có dự báo cho mã này');
        expect(html).toContain('Công ty Cổ phần Đông Sơn Holdings');
        expect(html).toContain('HOSE');
        expect(html).toContain('9.79');
        expect(html).toContain('id="candle-body"');
        expect(html).toContain('id="asset-watch"');
        expect(html).toContain('Dự báo được tính theo lô');
        expect(html).not.toContain('không còn giao dịch');
        expect(html).not.toMatch(NOINDEX);
        // Kết quả tìm kiếm không hứa xác suất mà trang không có.
        expect(html).toContain('lịch sử giá của DSH; hiện không có dự báo.');
        expect(html).not.toContain('xác suất tăng / không tăng của DSH');
    });

    it('a stock that stopped trading says when its last price is, and promises nothing', async () => {
        backend(withoutForecast(DAR));
        const { status, html } = await open('DAR');
        expect(status).toBe(200);
        expect(html).toContain(
            'Giá gần nhất: ngày 31/05/2022. Mã này không còn giao dịch gần đây.',
        );
        expect(html).toContain('Không có dự báo cho mã này');
        expect(html).toContain('id="candle-body"');
        expect(html).toMatch(/<span class="r mute num"[^>]*>\s*tới 31\/05\/2022/);
        expect(html).toMatch(NOINDEX);
        expect(html).not.toContain('id="asset-watch"');
        expect(html).not.toContain('Dự báo được tính theo lô');
        expect(html).not.toContain('Chưa có dự báo cho mã này');
        expect(html).not.toMatch(/niêm yết/);
        expect((await open('DAR', 'en')).html).toContain(
            'Latest price: 2022-05-31. This symbol has not traded recently.',
        );
    });

    it('a late market is not a stock that stopped trading', async () => {
        backend({
            ...withoutForecast(DAR),
            '/api/v1/data-status': [200, { latestTradingDate: '2022-06-01' }],
        });
        const { html } = await open('DAR');
        expect(html).not.toContain('không còn giao dịch');
        expect(html).toContain('id="asset-watch"');
    });

    it('without the last session of the market, no stock is said to have stopped trading', async () => {
        backend({ ...withoutForecast(DAR), '/api/v1/data-status': null });
        const { status, html } = await open('DAR');
        expect(status).toBe(200);
        expect(html).not.toContain('không còn giao dịch');
        expect(html).toContain('id="asset-watch"');
    });

    it('a stock without a forecast and without a price is still a 404', async () => {
        backend(withoutForecast({ ...DAR, symbol: 'BLU', name: 'BLU', prices: [] }));
        const { status, html } = await open('BLU');
        expect(status).toBe(404);
        expect(html).toMatch(NOINDEX);
        expect(html).toContain('Mã này không có dữ liệu giá.');
        expect(html).not.toContain('id="candle-body"');
        expect(html).not.toContain('id="asset-watch"');
    });

    it('prices that could not be loaded are an error, not a stock without prices', async () => {
        backend({ ...withoutForecast(DSH), '/api/v1/market-series': null });
        const { status, html } = await open('DSH');
        expect(status).toBe(200);
        expect(html).toContain('Không tải được giá. Không kết nối được máy chủ.');
        expect(html).not.toContain('không có dữ liệu giá');
        expect(html).not.toContain('id="candle-body"');
        expect(html).toMatch(NOINDEX);
    });

    it('an unknown symbol is still a 404', async () => {
        backend({});
        const { status, html } = await open('ZZZZ');
        expect(status).toBe(404);
        expect(html).toContain('Không tìm thấy mã này');
        expect(html).not.toContain('id="candle-body"');
    });

    it('a backend that is down is never "no forecast"', async () => {
        backend({ '/api/v1/forecasts': null, '/api/v1/market-series': null });
        const { status, html } = await open('FPT');
        expect(status).toBe(200);
        expect(html).toContain('Không lấy được dự báo');
        expect(html).toContain('Không kết nối được máy chủ.');
        expect(html).not.toMatch(/(Chưa|Không) có dự báo cho mã này|Không tìm thấy mã này/);
    });
});
