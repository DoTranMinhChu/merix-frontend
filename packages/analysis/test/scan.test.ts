import { describe, expect, it } from 'vitest';
import type { ColumnOutput } from '@merix/formula';
import { isQuiet, scanHit } from '../src/index.js';

function column(name: string, values: readonly (number | null)[]): ColumnOutput {
    return {
        columnId: name,
        name,
        format: 'number',
        decimals: null,
        colorScale: 'none',
        align: 'right',
        values,
    };
}

const COLUMNS = [column('a', [1, 2, 3, 4]), column('b', [10, null, 30, null])];

describe('scanHit', () => {
    it('the latest match inside the window wins', () => {
        const filter = [true, true, true, false];
        expect(scanHit({ filter, columns: COLUMNS }, 4, 4)).toEqual({ index: 2, values: [3, 30] });
        expect(scanHit({ filter, columns: COLUMNS }, 4, 2)).toEqual({ index: 2, values: [3, 30] });
        expect(scanHit({ filter, columns: COLUMNS }, 4, 1)).toBeNull();
    });

    it('a match gives the blanks of its own bar', () => {
        const filter = [false, true, false, false];
        expect(scanHit({ filter, columns: COLUMNS }, 4, 3)).toEqual({
            index: 1,
            values: [2, null],
        });
        expect(scanHit({ filter, columns: [] }, 4, 3)).toEqual({ index: 1, values: [] });
    });

    it('a window longer than the history looks at all of it', () => {
        expect(scanHit({ filter: [true, false], columns: [] }, 2, 20)?.index).toBe(0);
    });

    it('columns without a filter list the last bar', () => {
        expect(scanHit({ filter: null, columns: COLUMNS }, 4, 3)).toEqual({
            index: 3,
            values: [4, null],
        });
    });

    it('neither gives nothing', () => {
        expect(scanHit({ filter: null, columns: [] }, 4, 1)).toBeNull();
    });

    it('a symbol without bars gives nothing', () => {
        expect(scanHit({ filter: null, columns: [column('a', [])] }, 0, 5)).toBeNull();
        expect(scanHit({ filter: [], columns: [] }, 0, 5)).toBeNull();
    });
});

describe('isQuiet', () => {
    // Bảy phiên, có kỳ nghỉ cuối tuần ở giữa.
    const market = ['18', '21', '22', '23', '24', '25', '28'].map((day) => `2026-12-${day}`);

    it('a symbol without a recent session is left out and counted', () => {
        const last = {
            FPT: '2026-12-28',
            THIN: '2026-12-22',
            GONE: '2026-12-21',
            OLD: '2025-06-30',
        };
        const quiet = Object.entries(last).filter(([, session]) => isQuiet(session, market));
        expect(quiet.map(([symbol]) => symbol)).toEqual(['GONE', 'OLD']);
    });

    it('a short or empty market calendar leaves nobody out by mistake', () => {
        expect(isQuiet('2026-12-24', ['2026-12-24', '2026-12-25'])).toBe(false);
        expect(isQuiet('2026-12-23', ['2026-12-24', '2026-12-25'])).toBe(true);
        expect(isQuiet('2026-12-23', [])).toBe(false);
    });
});
