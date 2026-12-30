import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    fetchQuotes,
    listSectors,
    rankRecent,
    rememberName,
    searchSymbols,
    symbolName,
} from './symbols';

const asset = (symbol: string, level: string, extra: Record<string, unknown> = {}) => ({
    assetId: 1,
    symbol,
    name: `${symbol} name`,
    level,
    exchange: level === 'STOCK' ? 'HOSE' : null,
    sector: null,
    currency: 'VND',
    prices: [],
    forecast: null,
    ...extra,
});

let fetchMock: ReturnType<typeof vi.fn>;
/** Trả lời theo `level` của URL; mỗi level một danh sách mã. */
function serve(byLevel: Record<string, string[]>) {
    fetchMock = vi.fn(async (url: string) => {
        const level = new URL(url, 'http://x').searchParams.get('level')!;
        const items = (byLevel[level] ?? []).map((s) => asset(s, level));
        return new Response(JSON.stringify({ items, nextCursor: null }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
}
const urls = () => fetchMock.mock.calls.map((c) => String(c[0]));

beforeEach(() => serve({}));
afterEach(() => vi.unstubAllGlobals());

describe('searchSymbols', () => {
    it("'ALL' asks each level once and lists MARKET first", async () => {
        serve({ STOCK: ['FPT'], MARKET: ['VNINDEX'], SECTOR: ['ICB9500'] });
        const hits = await searchSymbols('  fp ', { kind: 'ALL' });
        expect(urls()).toHaveLength(3);
        expect(
            urls().some((u) => u.includes('kind=snapshot&level=MARKET&search=fp&limit=20')),
        ).toBe(true);
        expect(urls().some((u) => u.includes('kind=snapshot&level=STOCK&search=fp&limit=20'))).toBe(
            true,
        );
        expect(
            urls().some((u) => u.includes('kind=snapshot&level=SECTOR&search=fp&limit=20')),
        ).toBe(true);
        expect(hits.map((h) => h.symbol)).toEqual(['VNINDEX', 'FPT', 'ICB9500']);
        expect(hits[1]).toEqual({
            symbol: 'FPT',
            name: 'FPT name',
            level: 'STOCK',
            exchange: 'HOSE',
            sector: null,
        });
    });

    it('one kind asks one level, with the sector filter', async () => {
        await searchSymbols('h', { kind: 'STOCK', sector: '1700', limit: 5 });
        expect(urls()).toEqual([
            '/api/market?kind=snapshot&level=STOCK&search=h&limit=5&sector=1700',
        ]);
    });

    it('caps the query at 120 characters', async () => {
        await searchSymbols('x'.repeat(200), { kind: 'MARKET' });
        expect(urls()[0]).toContain(`search=${'x'.repeat(120)}&`);
    });

    it('an exact ticker goes first, the rest keep their order', async () => {
        serve({ STOCK: ['FOC', 'FOX', 'FPT'], MARKET: ['VNFIN'] });
        const hits = await searchSymbols('fpt', { kind: 'ALL' });
        expect(hits.map((h) => h.symbol)).toEqual(['FPT', 'VNFIN', 'FOC', 'FOX']);
    });
});

describe('fetchQuotes', () => {
    it('asks each level for the symbols and maps them', async () => {
        serve({ STOCK: ['FPT'], MARKET: ['VNINDEX'] });
        const quotes = await fetchQuotes(['FPT', 'VNINDEX']);
        expect(urls()).toHaveLength(3);
        for (const u of urls()) expect(u).toContain('symbols=FPT%2CVNINDEX&limit=90&horizon=5');
        expect([...quotes.keys()].sort()).toEqual(['FPT', 'VNINDEX']);
    });

    it('no symbols, no request', async () => {
        expect((await fetchQuotes([])).size).toBe(0);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('150 symbols go in batches of 90 per level', async () => {
        const many = Array.from({ length: 150 }, (_, i) => `S${i}`);
        await fetchQuotes(many);
        expect(urls()).toHaveLength(6);
        const counts = urls().map(
            (u) => new URL(u, 'http://x').searchParams.get('symbols')!.split(',').length,
        );
        expect(counts.sort((a, b) => a - b)).toEqual([60, 60, 60, 90, 90, 90]);
    });

    it('quote batches fit the proxy limit', async () => {
        // Mã dài nhất `SYMBOL_PATTERN` cho phép là 20 ký tự; proxy từ chối tham số dài quá 2.000.
        const long = Array.from({ length: 200 }, (_, i) => `S${String(i).padStart(19, '0')}`);
        await fetchQuotes(long);
        const lengths = urls().map(
            (u) => new URL(u, 'http://x').searchParams.get('symbols')!.length,
        );
        expect(Math.max(...lengths)).toBeLessThanOrEqual(2000);
    });
});

describe('listSectors', () => {
    it('reads the sector level and derives the code', async () => {
        fetchMock = vi.fn(
            async () =>
                new Response(
                    JSON.stringify({
                        items: [
                            asset('ICB0500', 'SECTOR', { sector: '0500', name: 'Dầu khí' }),
                            asset('ICB9500', 'SECTOR', { name: 'Công nghệ' }),
                        ],
                    }),
                ),
        );
        vi.stubGlobal('fetch', fetchMock);
        expect(await listSectors()).toEqual([
            { code: '0500', name: 'Dầu khí' },
            { code: '9500', name: 'Công nghệ' },
        ]);
        expect(urls()).toEqual(['/api/market?kind=snapshot&level=SECTOR&limit=100']);
    });
});

describe('rankRecent', () => {
    it('favourites, then recents, then the rest in their order', () => {
        const list = ['A', 'B', 'C', 'D'].map((symbol) => ({ symbol }));
        expect(rankRecent(list, ['C', 'B'], ['D']).map((i) => i.symbol)).toEqual([
            'D',
            'C',
            'B',
            'A',
        ]);
    });
});

describe('symbolName', () => {
    it('asks once per symbol, and not at all for one seen in a search', async () => {
        serve({ STOCK: ['FPT'] });
        const fpt = { symbol: 'FPT', name: 'FPT name', exchange: 'HOSE' };
        expect(await symbolName('FPT')).toMatchObject(fpt);
        expect(await symbolName('FPT')).toMatchObject(fpt);
        expect(fetchMock).toHaveBeenCalledTimes(3);
        const hpg = { symbol: 'HPG', name: 'HPG Corp', exchange: 'HSX' };
        rememberName(hpg);
        expect(await symbolName('HPG')).toEqual(hpg);
        expect(fetchMock).toHaveBeenCalledTimes(3);
    });

    it('a failed lookup is not kept', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response('{}', { status: 503 })),
        );
        expect((await symbolName('VCB')).name).toBe('');
        serve({ STOCK: ['VCB'] });
        expect((await symbolName('VCB')).name).toBe('VCB name');
    });
});
