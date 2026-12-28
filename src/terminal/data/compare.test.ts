// Dựa trên broker_intelligence `frontend/test/compare.test.ts` (`750b1eb`); đã sửa: import
// `@merix/chart`, phần kho theo `addComparison(ws, ô, mã)` của MERIX; mã của chính ô được giữ (ô không
// vẽ nó, xem `global-constraints.md`), mã sai mẫu bị từ chối thay cho mã "không biết".
//
// Overlaying a second symbol: rebasing both series to a common starting
// value so the comparison is about shape, not absolute price.
import { describe, expect, it } from 'vitest';
import type { Bar } from '@merix/chart';
import {
    COMPARE_COLOURS,
    alignedCloses,
    compareColours,
    compareReading,
    rebasedPoints,
} from './compare';
import {
    DEFAULT_WORKSPACE,
    addComparison,
    readWorkspace,
    removeComparison,
    toggleComparisonHidden,
    type TerminalWorkspace,
} from '../workspace/storage';

const DAY = 86_400_000;

function bars(closes: readonly number[], from = 0): Bar[] {
    return closes.map((close, index) => ({
        time: (from + index) * DAY,
        open: close,
        high: close,
        low: close,
        close,
        isClosed: true,
    }));
}

function workspace(overrides: Partial<TerminalWorkspace> = {}): TerminalWorkspace {
    return { ...DEFAULT_WORKSPACE, ...overrides };
}

const symbols = (ws: TerminalWorkspace, at = 0) => ws.slots[at]?.compare.map((e) => e.symbol);

/** Rebased from the first bar, as a chart scrolled to its oldest bar draws it. */
function fromStart(main: readonly Bar[], other: readonly Bar[]): ReturnType<typeof rebasedPoints> {
    return rebasedPoints(main, alignedCloses(main, other), 0);
}

describe('rebasing a comparison', () => {
    it('starts the comparison where the main series starts', () => {
        const points = fromStart(bars([100, 110, 120]), bars([50, 55, 60]));

        // Same first value, same shape: both series rose 10% then another 9%.
        expect(points.map((point) => point.value)).toEqual([100, 110, 120]);
    });

    it('keeps a divergence rather than flattening it', () => {
        const points = fromStart(bars([100, 100, 100]), bars([50, 60, 40]));

        expect(points.map((point) => Math.round(point.value ?? NaN))).toEqual([100, 120, 80]);
    });

    it('aligns on time, not on position', () => {
        // The other instrument starts two days later — a stock that listed after
        // the index did, which is ordinary.
        const points = fromStart(bars([100, 110, 120, 130]), bars([50, 60], 2));

        expect(points.map((point) => point.index)).toEqual([2, 3]);
        expect(points[0]?.value).toBe(120);
    });

    it('carries the last known value through a missing bar', () => {
        const other = [...bars([50, 55]), ...bars([60], 3)];
        const points = fromStart(bars([100, 110, 120, 130]), other);

        expect(points.map((point) => Math.round(point.value ?? NaN))).toEqual([100, 110, 110, 120]);
    });

    it('gives nothing when the two never overlap', () => {
        expect(fromStart(bars([100, 110]), bars([50, 60], 50))).toEqual([]);
    });

    it('refuses to divide by a zero first price', () => {
        expect(fromStart(bars([100, 110]), bars([0, 10]))).toEqual([]);
    });

    it('starts from the first visible bar, so the line meets the price there', () => {
        const main = bars([100, 110, 120, 130]);
        const points = rebasedPoints(main, alignedCloses(main, bars([50, 60, 30, 45])), 2);

        // At index 2 both read 120; the rest keep the other's own moves from there.
        expect(points.find((point) => point.index === 2)?.value).toBe(120);
        expect(points.find((point) => point.index === 3)?.value).toBe(180);
        expect(points.find((point) => point.index === 0)?.value).toBe(200);
    });
});

describe('time-keyed alignment survives older history', () => {
    // Three hundred older bars prepended renumber every bar: a line keyed by
    // index would slide 300 bars to the left of the dates it belongs to.
    const older = 300;
    const mainAll = bars(Array.from({ length: older + 220 }, (_, i) => 100 + Math.sin(i / 7) * 10));
    const otherAll = bars(Array.from({ length: older + 220 }, (_, i) => 50 + (i % 13)));
    const mainRecent = mainAll.slice(older);

    it('reads the same close at the same date before and after the page', () => {
        const before = alignedCloses(mainRecent, otherAll);
        const after = alignedCloses(mainAll, otherAll);
        for (const at of [0, 57, 219]) {
            expect(after[at + older]).toBe(before[at]);
            expect(after[at + older]).toBe(otherAll[at + older]!.close);
        }
    });

    it('draws the same line over the same visible bars', () => {
        const before = rebasedPoints(mainRecent, alignedCloses(mainRecent, otherAll), 100);
        const after = rebasedPoints(mainAll, alignedCloses(mainAll, otherAll), 100 + older);
        const at = (points: typeof before, index: number): number | null | undefined =>
            points.find((point) => point.index === index)?.value;
        expect(at(after, 150 + older)).toBeCloseTo(at(before, 150)!, 9);
    });
});

describe("a comparison's own reading", () => {
    const other = bars([50, 55, 44], 10);

    it('is its close at that time and the move from its previous close', () => {
        expect(compareReading(other, 11 * DAY)?.close).toBe(55);
        expect(compareReading(other, 11 * DAY)?.percent).toBeCloseTo(10, 9);
        expect(compareReading(other, 12 * DAY)?.percent).toBeCloseTo(-20, 9);
    });

    it('is the nearest earlier bar between two, and nothing before the first', () => {
        expect(compareReading(other, 11 * DAY + 5)?.close).toBe(55);
        expect(compareReading(other, 9 * DAY)).toBeNull();
        expect(compareReading(other, 10 * DAY)).toEqual({ close: 50, percent: null });
    });
});

describe('which symbols a chart compares against', () => {
    it('adds one to the active chart and leaves the others alone', () => {
        const next = addComparison(workspace({ activeSlot: 1 }), 1, 'FPT');

        expect(symbols(next, 1)).toEqual(['FPT']);
        expect(symbols(next, 0)).toEqual([]);
    });

    it('will not add the same symbol twice', () => {
        const once = addComparison(workspace(), 0, 'FPT');
        expect(symbols(addComparison(once, 0, 'FPT'))).toEqual(['FPT']);
    });

    // MERIX: mã của ô vẫn được giữ (đổi mã ô đi rồi đổi lại), ô chỉ không vẽ nó.
    it("keeps the chart's own symbol, for the chart to leave undrawn", () => {
        const symbol = DEFAULT_WORKSPACE.slots[0]!.symbol;
        expect(symbols(addComparison(workspace(), 0, symbol))).toEqual([symbol]);
    });

    it('refuses a malformed symbol', () => {
        expect(symbols(addComparison(workspace(), 0, '<script>'))).toEqual([]);
    });

    it('removes one by name', () => {
        const two = addComparison(addComparison(workspace(), 0, 'FPT'), 0, 'HPG');
        expect(symbols(removeComparison(two, 0, 'FPT'))).toEqual(['HPG']);
    });

    it("forgets a removed comparison's hidden eye, so adding it again shows it", () => {
        const hidden = toggleComparisonHidden(addComparison(workspace(), 0, 'FPT'), 0, 'FPT');
        expect(hidden.slots[0]?.compare).toEqual([{ symbol: 'FPT', hidden: true }]);
        const removed = removeComparison(hidden, 0, 'FPT');
        expect(removed.slots[0]?.compare).toEqual([]);
        expect(addComparison(removed, 0, 'FPT').slots[0]?.compare).toEqual([{ symbol: 'FPT' }]);
    });

    it('starts with none', () => {
        for (const slot of DEFAULT_WORKSPACE.slots) expect(slot.compare).toEqual([]);
    });

    it('reads none from a slot saved without the field, not the whole watchlist', () => {
        const raw = JSON.stringify({ version: 1, slots: [{ symbol: 'VN30' }] });
        expect(readWorkspace(raw).slots[0]?.compare).toEqual([]);
    });
});

// WP-08 review M-4: a comparison keeps its colour while others come and go.
describe("a comparison's colour", () => {
    it('is given in order, then kept by symbol when an earlier one goes', () => {
        const two = compareColours(['FPT', 'HPG'], new Map());
        expect([...two.values()]).toEqual([COMPARE_COLOURS[0], COMPARE_COLOURS[1]]);

        const left = compareColours(['HPG'], two);
        expect(left.get('HPG')).toBe(COMPARE_COLOURS[1]);

        // The freed colour goes to the next one added.
        const next = compareColours(['HPG', 'VCB'], left);
        expect(next.get('VCB')).toBe(COMPARE_COLOURS[0]);
        expect(next.get('HPG')).toBe(COMPARE_COLOURS[1]);
    });

    it('repeats the palette only when every colour is taken', () => {
        const many = ['A', 'B', 'C', 'D', 'E', 'F'];
        const colours = compareColours(many, new Map());
        expect(new Set([...colours.values()].slice(0, COMPARE_COLOURS.length)).size).toBe(
            COMPARE_COLOURS.length,
        );
        expect(colours.get('F')).toBe(COMPARE_COLOURS[0]);
    });
});
