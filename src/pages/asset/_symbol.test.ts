/** Trang mã máy chủ dựng: đọc được khi không có JavaScript, và nói thật khi thiếu giá hay dự báo. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearApiCache } from '@core/api/cache';
import { ABSTAIN, forecasts } from '@modules/forecast/fixture';
import type { SymbolOverview } from '@core/api/symbolOverview';
import { INDEX, STOCK } from '../../terminal/components/symbol/fixture';
import { backend, openPage } from '../_openPage';
import AssetPage from './[symbol].astro';
import ChartPage from '../chart/[symbol].astro';

const NOT_READY: [number, unknown] = [404, { code: 'FORECAST_NOT_READY', message: 'not yet' }];
const FORECAST = forecasts();
const DAR: SymbolOverview = {
    ...STOCK,
    symbol: 'DAR',
    name: 'Công ty Cổ phần Xe lửa Dĩ An',
    quote: { ...STOCK.quote!, tradingDate: '2022-05-31' },
};
const routes = (o: SymbolOverview, forecast: [number, unknown] | null = NOT_READY) => ({
    [`/api/v1/symbol-overview/${o.symbol}`]: [200, o] as [number, unknown],
    '/api/v1/m0-forecasts': forecast,
    '/api/v1/data-status': [200, { latestTradingDate: '2026-12-30' }] as [number, unknown],
});
const open = (symbol: string, locale: 'vi' | 'en' = 'vi') =>
    openPage(AssetPage, `/asset/${symbol}`, { symbol }, locale);
const NOINDEX = /<meta name="robots" content="noindex/;
const starHidden = (html: string) => / hidden/.test(/class="btn watch"[^>]*/.exec(html)![0]);

beforeEach(() => {
    clearApiCache();
    // Buổi tối của phiên mà dự báo mẫu nói tới.
    vi.useFakeTimers({ now: new Date('2026-12-30T12:00:00Z'), toFake: ['Date'] });
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('trang mã', () => {
    it('có tiêu đề, dãy số, dự báo, các phiên và tin trong HTML; công cụ tìm kiếm đọc được', async () => {
        backend(routes(STOCK, [200, FORECAST]));
        const { status, html } = await open('FPT');
        expect(status).toBe(200);
        expect(html).toContain('<title>FPT — Công ty Cổ phần FPT · MERIX</title>');
        expect(html).toMatch(/<h1[^>]*>\s*FPT, Công ty Cổ phần FPT, 44\.60, −1\.76%\s*<\/h1>/);
        expect(html).toContain('<dt>Tham chiếu</dt>');
        expect(html).toMatch(/1 tuần<\/th><td>47%<\/td><td>8%<\/td>/);
        expect(html).toContain('<b>Thử nghiệm.</b>');
        expect(html).toContain('29/12');
        expect(html).toContain('https://cafef.vn/a.chn');
        expect(html).toContain('id="terminal-root"');
        expect(starHidden(html)).toBe(false);
        expect(html).not.toMatch(NOINDEX);
        expect(html).not.toMatch(/<script(?![^>]*src=)[^>]*>/);
    });

    it('chỉ số: không trần, sàn, khối ngoại, theo dõi hay cùng ngành', async () => {
        backend(routes(INDEX, [200, FORECAST]));
        const { html } = await open('VNINDEX');
        expect(html).not.toMatch(/<dt[^>]*>(Trần|Sàn|<span class="wide">)/);
        expect(starHidden(html)).toBe(true);
        expect(html).toMatch(/data-view="peers"[^>]* hidden/);
    });

    it('a listed stock without a forecast keeps its page and says so', async () => {
        backend(routes(STOCK));
        const { status, html } = await open('FPT');
        expect(status).toBe(200);
        expect(html).toContain('Chưa có dự báo cho mã này');
        expect(html).not.toContain('không còn giao dịch');
        expect(html).not.toMatch(NOINDEX);
        // Kết quả tìm kiếm không hứa xác suất mà trang không có.
        expect(html).toContain('lịch sử giá của FPT; hiện không có dự báo.');
        clearApiCache();
        backend(routes(STOCK, [200, forecasts(ABSTAIN)]));
        expect((await open('FPT')).html).toContain('hiện không có dự báo.');
    });

    it('a stock that stopped trading says when its last price is, and promises nothing', async () => {
        backend(routes(DAR));
        const { status, html } = await open('DAR');
        expect(status).toBe(200);
        expect(html).toContain(
            'Giá gần nhất: ngày 31/05/2022. Mã này không còn giao dịch gần đây.',
        );
        expect(html).toContain('Không có dự báo cho mã này');
        expect(html).toMatch(NOINDEX);
        expect(starHidden(html)).toBe(true);
        expect((await open('DAR', 'en')).html).toContain('This symbol has not traded recently.');
    });

    it('without the last session of the market, no stock is said to have stopped trading', async () => {
        backend({ ...routes(DAR), '/api/v1/data-status': null });
        const { status, html } = await open('DAR');
        expect(status).toBe(200);
        expect(html).not.toContain('không còn giao dịch');
        expect(html).not.toMatch(NOINDEX);
    });

    it('a stock without a forecast and without a price is a 404 that says why', async () => {
        backend(routes({ ...STOCK, symbol: 'BLU', quote: null, sessions: [], news: [] }));
        const { status, html } = await open('BLU');
        expect(status).toBe(404);
        expect(html).toMatch(NOINDEX);
        expect(html).toContain('Mã này không có dữ liệu giá.');
    });

    it('an unknown symbol and a malformed one are 404 with a way out', async () => {
        backend({});
        for (const symbol of ['ZZZZ', '<x>']) {
            const { status, html } = await open(symbol);
            expect(status).toBe(404);
            expect(html).toContain('Không có mã ');
            expect(html).toContain('href="/asset/VNINDEX"');
            expect(html).not.toContain('id="terminal-root"');
        }
        const asked = vi.mocked(fetch).mock.calls.map(([url]) => String(url));
        expect(asked.some((url) => /%3C|</i.test(url))).toBe(false);
    });

    it('a backend that is down is never "no forecast": the chart still mounts, each part can retry', async () => {
        backend({
            '/api/v1/symbol-overview/FPT': null,
            '/api/v1/m0-forecasts': null,
            '/api/v1/data-status': null,
        });
        const { status, html } = await open('FPT');
        expect(status).toBe(200);
        expect(html).toContain('Không lấy được dự báo');
        expect(html).toContain('Không kết nối được máy chủ.');
        expect(html).toContain('data-retry');
        expect(html).toContain('id="terminal-root"');
        expect(html).not.toMatch(/(Chưa|Không) có dự báo cho mã này|Không có mã/);
        expect(html).not.toMatch(NOINDEX);
    });

    it('only one of the two parts down: the other one is still there', async () => {
        backend(routes(STOCK, null));
        const noForecast = await open('FPT');
        expect(noForecast.status).toBe(200);
        expect(noForecast.html).toContain('<dt>Tham chiếu</dt>');
        expect(noForecast.html).toContain('Không lấy được dự báo');
        expect(noForecast.html).not.toMatch(/(Chưa|Không) có dự báo cho mã này/);

        clearApiCache();
        backend({ ...routes(STOCK, [200, FORECAST]), '/api/v1/symbol-overview/FPT': null });
        const noOverview = await open('FPT');
        expect(noOverview.status).toBe(200);
        expect(noOverview.html).toMatch(/1 tuần<\/th><td>47%<\/td><td>8%<\/td>/);
        expect(noOverview.html).toContain('data-retry');
        expect(noOverview.html).not.toContain('<dt>Tham chiếu</dt>');
        expect(noOverview.html).not.toMatch(NOINDEX);
    });
});

describe('một mã một địa chỉ', () => {
    it.each([
        [ChartPage, '/chart/fpt?x=1', 'fpt', 'vi', '/asset/FPT?x=1'],
        [ChartPage, '/en/chart/FPT', 'FPT', 'en', '/en/asset/FPT'],
        [AssetPage, '/asset/fpt?x=1', 'fpt', 'vi', '/asset/FPT?x=1'],
    ] as const)('%#: %s', async (page, path, symbol, locale, to) => {
        backend({});
        const res = await openPage(page, path, { symbol }, locale);
        expect([res.status, res.location]).toEqual([301, to]);
    });
});
