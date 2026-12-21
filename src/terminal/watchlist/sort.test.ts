// Chép nguyên từ broker_intelligence `frontend/test/watchlist-sort.test.ts` ở commit `750b1eb`
// (bỏ test lưu theo danh mục, chuyển sang `workspace/watchlists.test.ts`).
// Sorting a watchlist by a column, and the order a header click cycles through.
import { describe, expect, it } from 'vitest';
import { nextSort, sortSymbols } from './sort';

describe('watchlist sort', () => {
    it("cycles ascending, descending, then the reader's own order", () => {
        const first = nextSort(null, 'changePercent');
        expect(first).toEqual({ column: 'changePercent', dir: 'asc' });
        const second = nextSort(first, 'changePercent');
        expect(second).toEqual({ column: 'changePercent', dir: 'desc' });
        expect(nextSort(second, 'changePercent')).toBeNull();
    });

    it('starts ascending on a different column', () => {
        expect(nextSort({ column: 'last', dir: 'desc' }, 'changePercent')).toEqual({
            column: 'changePercent',
            dir: 'asc',
        });
    });

    const values: Record<string, number | null> = { A: 2, B: -1, C: null, D: 5 };
    const read = (symbol: string): number | null => values[symbol] ?? null;

    it('orders by the value, with missing values last either way', () => {
        expect(sortSymbols(['A', 'B', 'C', 'D'], { column: 'x', dir: 'asc' }, read)).toEqual([
            'B',
            'A',
            'D',
            'C',
        ]);
        expect(sortSymbols(['A', 'B', 'C', 'D'], { column: 'x', dir: 'desc' }, read)).toEqual([
            'D',
            'A',
            'B',
            'C',
        ]);
    });

    it('orders text alphabetically', () => {
        expect(
            sortSymbols(['VN30', 'FPT', 'HPG'], { column: 'symbol', dir: 'asc' }, (s) => s),
        ).toEqual(['FPT', 'HPG', 'VN30']);
    });

    it('keeps the manual order when there is no sort', () => {
        expect(sortSymbols(['A', 'B'], null, read)).toEqual(['A', 'B']);
    });
});
