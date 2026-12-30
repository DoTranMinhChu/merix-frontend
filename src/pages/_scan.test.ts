/** Trang Lọc mã dựng ở máy chủ: danh sách điều kiện, bảng của điều kiện trong địa chỉ, trống và lỗi. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { clearApiCache } from '@core/api/cache';
import { boardItem, marketBoard } from '@modules/workspace/board/fixture';
import { backend, openPage } from './_openPage';
import ScanPage from './scan.astro';

const board = marketBoard({
    items: [
        boardItem({ symbol: 'AAA', volumeRatio: 3, volume: 10_154_700, rsi14: 50 }),
        boardItem({ symbol: 'BBB', volumeRatio: 1, rsi14: 24.4, foreignNetVnd: -7.4e9 }),
    ],
});
const open = (answer: [number, unknown] | null, path = '/scan', locale: 'vi' | 'en' = 'vi') => {
    backend({ '/api/v1/market-board': answer });
    return openPage(ScanPage, path, {}, locale);
};
/** Các bảng đang hiện, theo mã của điều kiện. */
const shown = (html: string) =>
    [...html.matchAll(/<div[^>]*data-set="(\w+)"[^>]*>/g)]
        .filter(([tag]) => !/\shidden/.test(tag))
        .map((m) => m[1]);
const set = (html: string, id: string) =>
    html.slice(html.indexOf(`data-set="${id}"`)).split('data-set=')[1]!;

beforeEach(() => {
    clearApiCache();
    vi.useFakeTimers({ now: new Date('2026-12-31T02:00:00Z'), toFake: ['Date'] });
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it('readable without a script: conditions with their counts and the table of the one asked for', async () => {
    const { html } = await open([200, board]);
    expect(shown(html)).toEqual(['kl']);
    expect(set(html, 'kl')).toContain('data-s="AAA"');
    expect(set(html, 'kl')).toContain('10,154,700');
    expect(set(html, 'kl')).not.toContain('data-s="BBB"');
    expect(html).toMatch(/href="\?c=kl"[^>]*aria-current="true"[^>]*>[^<]*<span[^>]*>1</);
    expect(html).toContain('href="/asset/AAA"');

    const rsi = (await open([200, board], '/scan?c=rsi30')).html;
    expect(shown(rsi)).toEqual(['rsi30']);
    expect(set(rsi, 'rsi30')).toContain('24.4');
    expect(set(rsi, 'ban')).toContain('\u22127.4');
    expect(rsi).toContain('Mở trang BBB');
    expect(rsi).not.toContain('NaN');
});

it('asks for the 250 most traded stocks and says so', async () => {
    const { html } = await open([200, board]);
    expect(String(vi.mocked(fetch).mock.calls[0]![0])).toMatch(/market-board\?limit=250$/);
    expect(html).toContain('Lọc trong 250 mã giao dịch nhiều nhất.');
});

it('a condition nothing meets says so', async () => {
    const { html } = await open([200, board], '/scan?c=tran');
    expect(shown(html)).toEqual(['tran']);
    expect(set(html, 'tran')).toContain('không có mã nào thoả');
    expect(html).toMatch(/<a[^>]*data-open="[^"]*"[^>]*\shidden/);
});

it('the figures of foreigners carry their day while it is the one before', async () => {
    const { html } = await open([200, { ...board, foreignDate: '2026-12-29' }], '/scan?c=ban');
    expect(set(html, 'ban')).toContain('Ròng 29/12');
});

it('no session yet, and a backend that is away', async () => {
    const none = marketBoard({ tradingDate: null, items: [] });
    expect((await open([200, none])).html).toContain('Chưa có số liệu phiên nào.');
    clearApiCache();
    const { html, status } = await open(null, '/scan?c=rsi30');
    expect(status).toBe(200);
    expect(html).toContain('role="alert"');
    // Tải lại vẫn ở điều kiện ấy; điều kiện của tôi vẫn mở được.
    expect(html).toMatch(/class="btn btn-secondary" href="\/scan\?c=rsi30"/);
    expect(html).toContain('href="?c=mine"');
});

it('my own conditions need a script; English says the same', async () => {
    const { html } = await open([200, board], '/en/scan?c=mine', 'en');
    expect(shown(html)).toEqual(['mine']);
    expect(html).toContain('href="/en/asset/AAA"');
    expect(html).toContain('<noscript>');
});
