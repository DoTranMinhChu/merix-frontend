/** Trang chủ: chỉ số đã ngừng và sàn không còn mã nào không hiện. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearApiCache } from '@core/api/cache';
import { backend, openPage } from './_openPage';
import HomePage from './index.astro';

const DAYS = [18, 21, 22, 23, 24, 25, 28, 29, 30].map((d) => `2026-12-${d}`);
/** Chỉ số có giá tới phiên thứ `last` của `DAYS`. */
const index = (symbol: string, last: number) => ({
    symbol,
    name: symbol,
    level: 'MARKET',
    exchange: null,
    prices: DAYS.slice(0, last).map((date) => ({ date, close: 1600, volume: null })),
    forecast: null,
});
const exchange = (code: string) => ({
    exchange: code,
    tradingDate: '2026-12-30',
    prevTradingDate: '2026-12-29',
    advancers: 1,
    decliners: 1,
    unchanged: 1,
    gainers: [],
    losers: [],
});

beforeEach(clearApiCache);
afterEach(() => vi.unstubAllGlobals());

describe('trang chủ', () => {
    it('leaves an ended index and an exchange without stocks out, and dates a late index', async () => {
        backend({
            '/api/v1/market-snapshot': [
                200,
                {
                    items: [index('HNXINDEX', 4), index('UPCOMINDEX', 9), index('VNINDEX', 7)],
                    nextCursor: null,
                },
            ],
            '/api/v1/market-breadth': [
                200,
                { items: [exchange('HSX'), exchange('UPCOM')], refreshedAt: null },
            ],
        });
        const { html } = await openPage(HomePage, '/');
        const strip = [...html.matchAll(/<a class="pn ix"[\s\S]*?<\/a>/g)].map((m) => m[0]);
        expect(strip.map((s) => /\/asset\/(\w+)/.exec(s)![1])).toEqual(['VNINDEX', 'UPCOMINDEX']);
        expect(strip[0]).toContain('Phiên 28/12');
        expect(strip[1]).not.toContain('Phiên');
        expect([...html.matchAll(/data-exchange="(\w+)"/g)].map((m) => m[1])).toEqual([
            'HSX',
            'UPCOM',
        ]);
    });
});
