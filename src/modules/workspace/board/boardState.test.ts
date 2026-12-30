import { describe, expect, it } from 'vitest';
import {
    openTab,
    parseSaved,
    sortBy,
    stateFromUrl,
    visibleRows,
    type BoardRow,
} from './boardState';

const row = (symbol: string, over: Partial<BoardRow> = {}): BoardRow => ({
    symbol,
    sector: '8300',
    changePct: 0,
    probabilityUp: null,
    weekPct: null,
    monthPct: null,
    valueVnd: 1,
    volume: 1,
    foreignNetVnd: 0,
    volumeRatio: null,
    ...over,
});
const symbols = (rows: BoardRow[]) => rows.map((r) => r.symbol).join(' ');

describe('visibleRows', () => {
    const rows = [
        row('AAA', { probabilityUp: 0.4, changePct: -2, foreignNetVnd: 5 }),
        row('BBB', { changePct: 1, foreignNetVnd: null, volumeRatio: 1.99 }),
        row('CCC', { probabilityUp: 0.6, changePct: 3, foreignNetVnd: -5, volumeRatio: 2 }),
        row('DDD', { sector: null, valueVnd: null }),
    ];

    it('keeps a missing number last in both directions', () => {
        const down = sortBy(openTab('active'), 'probabilityUp');
        expect(symbols(visibleRows(rows, down))).toBe('CCC AAA BBB DDD');
        expect(symbols(visibleRows(rows, sortBy(down, 'probabilityUp')))).toBe('AAA CCC BBB DDD');
    });

    it('keeps the given order on ties and never changes the given list', () => {
        expect(symbols(visibleRows(rows, openTab('active')))).toBe('AAA BBB CCC DDD');
        visibleRows(rows, sortBy(openTab('active'), 'changePct'));
        expect(symbols(rows)).toBe('AAA BBB CCC DDD');
    });

    it('each tab keeps its own rows in its own order', () => {
        const at = (tab: Parameters<typeof openTab>[0]) =>
            symbols(visibleRows(rows, openTab(tab), new Set(['DDD', 'AAA'])));
        expect(at('up')).toBe('CCC BBB');
        expect(at('down')).toBe('AAA');
        expect(at('buy')).toBe('AAA');
        expect(at('sell')).toBe('CCC');
        expect(at('burst')).toBe('CCC');
        expect(at('watch')).toBe('AAA DDD');
    });

    it('a sector keeps only its stocks; an unknown one gives an empty list', () => {
        expect(symbols(visibleRows(rows, openTab('active', '8300')))).toBe('AAA BBB CCC');
        expect(visibleRows(rows, openTab('active', 'nope'))).toEqual([]);
    });
});

describe('trạng thái', () => {
    it('a header starts from the largest, the symbol from A, and a second press turns it', () => {
        const first = sortBy(openTab('active'), 'symbol');
        expect(first).toMatchObject({ sort: 'symbol', asc: true });
        expect(sortBy(first, 'symbol').asc).toBe(false);
        expect(sortBy(first, 'volume')).toMatchObject({ sort: 'volume', asc: false });
        expect(sortBy(openTab('active'), 'valueVnd').asc).toBe(true);
    });

    it('reads the old links', () => {
        expect(stateFromUrl(new URLSearchParams('view=watchlist')).tab).toBe('watch');
        expect(stateFromUrl(new URLSearchParams('sector=8300'))).toEqual(openTab('active', '8300'));
    });

    it('reads what was saved, and nothing from broken data', () => {
        const saved = { ...openTab('down', '8300'), top: 320 };
        expect(parseSaved(JSON.stringify(saved))).toEqual(saved);
        for (const raw of [null, '{', '3', '{}', JSON.stringify({ ...saved, tab: 'x' })])
            expect(parseSaved(raw)).toBeNull();
    });
});
