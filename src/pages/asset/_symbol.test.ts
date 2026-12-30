/** Trang mã khi backend chưa có dự báo: mã có thật khác mã không tồn tại. */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearApiCache } from '@core/api/cache';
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

/** Trả lời theo đường gọi; đường không khai thì 404 `NOT_FOUND`. */
function backend(routes: Record<string, [number, unknown]>) {
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string | URL | Request) => {
            const path = new URL(input instanceof Request ? input.url : input).pathname;
            const [status, body] = routes[path] ?? [404, { code: 'NOT_FOUND', message: 'none' }];
            return new Response(JSON.stringify(body), {
                status,
                headers: { 'Content-Type': 'application/json' },
            });
        }),
    );
}
async function open(symbol: string) {
    const container = await AstroContainer.create();
    // Trang đọc `Astro.clientAddress`; container không có adapter nên gắn IP như adapter làm.
    const request = Object.assign(new Request(`http://localhost/asset/${symbol}`), {
        [Symbol.for('astro.clientAddress')]: '127.0.0.1',
    });
    const res = await container.renderToResponse(AssetPage, {
        params: { symbol },
        request,
        locals: { locale: 'vi', user: null, profile: null },
    });
    return { status: res.status, html: await res.text() };
}

beforeEach(clearApiCache);
afterEach(() => vi.unstubAllGlobals());

describe('trang mã chưa có dự báo', () => {
    it('a listed stock without a forecast is a page with its name, exchange, price and chart', async () => {
        backend({
            '/api/v1/forecasts': [404, { code: 'FORECAST_NOT_READY', message: 'not yet' }],
            '/api/v1/market-series': [200, { ...DSH, currency: 'VND' }],
            '/api/v1/market-snapshot': [200, { items: [DSH], nextCursor: null }],
        });
        const { status, html } = await open('DSH');
        expect(status).toBe(200);
        expect(html).toContain('Chưa có dự báo cho mã này');
        expect(html).toContain('Công ty Cổ phần Đông Sơn Holdings');
        expect(html).toContain('HOSE');
        expect(html).toContain('9.79');
        expect(html).toContain('id="candle-body"');
    });

    it('an unknown symbol is still a 404', async () => {
        backend({});
        const { status, html } = await open('ZZZZ');
        expect(status).toBe(404);
        expect(html).toContain('Không tìm thấy mã này');
        expect(html).not.toContain('id="candle-body"');
    });
});
