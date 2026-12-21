import { beforeEach, describe, expect, it } from 'vitest';
import { BarSeriesStore, InvalidBarError } from '../src/data/series-store.js';
import type { Bar } from '../src/types.js';
import {
    INDEX_AFTER_GAP,
    ONE_DAY_MS,
    SATURDAY_IN_GAP,
    makeBars,
    makeBarsWithWeekendGap,
} from './helpers/fixtures.js';

const VALID: Bar = { time: 1_000, open: 10, high: 12, low: 9, close: 11, isClosed: true };

function bar(overrides: Partial<Bar> = {}): Bar {
    return { ...VALID, ...overrides };
}

describe('BarSeriesStore', () => {
    let store: BarSeriesStore;

    beforeEach(() => {
        store = new BarSeriesStore();
    });

    describe('validation', () => {
        it('rejects non-finite values naming the offending field', () => {
            expect(() => store.setData([bar({ high: NaN })])).toThrow(InvalidBarError);
            expect(() => store.setData([bar({ high: NaN })])).toThrow(/high/);
            expect(() => store.setData([bar({ close: Infinity })])).toThrow(/close/);
            expect(() => store.setData([bar({ open: -Infinity })])).toThrow(/open/);
        });

        it('exposes the offending field on the error', () => {
            try {
                store.setData([bar({ low: NaN })]);
                expect.unreachable('setData should have thrown');
            } catch (error) {
                expect(error).toBeInstanceOf(InvalidBarError);
                expect((error as InvalidBarError).field).toBe('low');
            }
        });

        it('rejects a non-finite volume', () => {
            expect(() => store.setData([bar({ volume: NaN })])).toThrow(/volume/);
        });

        it('rejects a non-finite timestamp', () => {
            expect(() => store.setData([bar({ time: NaN })])).toThrow(/time/);
        });

        it('rejects out-of-order timestamps', () => {
            expect(() => store.setData([bar({ time: 2_000 }), bar({ time: 1_000 })])).toThrow(
                InvalidBarError,
            );
        });

        it('rejects duplicate timestamps', () => {
            expect(() => store.setData([bar({ time: 1_000 }), bar({ time: 1_000 })])).toThrow(
                InvalidBarError,
            );
        });

        it('rejects high < low', () => {
            expect(() => store.setData([bar({ high: 5, low: 9 })])).toThrow(InvalidBarError);
            expect(() => store.setData([bar({ high: 5, low: 9 })])).toThrow(/high/);
        });

        it('rejects a high below open or close', () => {
            expect(() => store.setData([bar({ open: 10, close: 11, high: 10.5, low: 9 })])).toThrow(
                InvalidBarError,
            );
        });

        it('rejects a low above open or close', () => {
            expect(() =>
                store.setData([bar({ open: 10, close: 11, high: 12, low: 10.5 })]),
            ).toThrow(InvalidBarError);
        });

        it('leaves existing data intact when setData rejects', () => {
            store.setData(makeBars(5));
            expect(() => store.setData([bar({ high: NaN })])).toThrow();
            expect(store.length).toBe(5);
        });
    });

    describe('time index', () => {
        it('finds an exact timestamp by binary search', () => {
            const bars = makeBars(20);
            store.setData(bars);
            expect(store.indexOfTime(bars[7]!.time)).toBe(7);
            expect(store.indexOfTime(bars[0]!.time)).toBe(0);
            expect(store.indexOfTime(bars[19]!.time)).toBe(19);
        });

        it('returns the insertion point for a timestamp inside a weekend gap', () => {
            store.setData(makeBarsWithWeekendGap());
            expect(store.indexOfTime(SATURDAY_IN_GAP)).toBe(INDEX_AFTER_GAP);
        });

        it('returns 0 for a time before the first bar', () => {
            const bars = makeBars(10);
            store.setData(bars);
            expect(store.indexOfTime(bars[0]!.time - ONE_DAY_MS)).toBe(0);
        });

        it('returns length for a time after the last bar', () => {
            const bars = makeBars(10);
            store.setData(bars);
            expect(store.indexOfTime(bars[9]!.time + ONE_DAY_MS)).toBe(10);
        });

        it('returns 0 for an empty store', () => {
            expect(store.indexOfTime(1_000)).toBe(0);
        });

        it('does not scan linearly', () => {
            // 100k bars: a linear scan would be visible against a binary search budget.
            store.setData(makeBars(100_000));
            const started = performance.now();
            for (let i = 0; i < 1_000; i += 1) store.indexOfTime(Math.random() * 1e13);
            expect(performance.now() - started).toBeLessThan(100);
        });
    });

    describe('append and update', () => {
        it('append adds a bar after the last timestamp', () => {
            const bars = makeBars(5);
            store.setData(bars);
            const next = bar({ time: bars[4]!.time + ONE_DAY_MS });
            store.append(next);
            expect(store.length).toBe(6);
            expect(store.at(5)).toEqual(next);
        });

        it('append rejects a bar at or before the last timestamp', () => {
            const bars = makeBars(5);
            store.setData(bars);
            expect(() => store.append(bar({ time: bars[4]!.time }))).toThrow(InvalidBarError);
            expect(() => store.append(bar({ time: bars[4]!.time - 1 }))).toThrow(InvalidBarError);
            expect(store.length).toBe(5);
        });

        it('append validates the bar', () => {
            store.setData(makeBars(5));
            expect(() => store.append(bar({ time: 9e12, high: NaN }))).toThrow(/high/);
        });

        it('updateLast replaces the final bar and keeps length', () => {
            const bars = makeBars(5);
            store.setData(bars);
            // A forming bar whose price has run up to the session high.
            const revised = { ...bars[4]!, close: bars[4]!.high, isClosed: false };
            store.updateLast(revised);
            expect(store.length).toBe(5);
            expect(store.at(4)).toEqual(revised);
        });

        it('updateLast rejects a timestamp that differs from the last bar', () => {
            const bars = makeBars(5);
            store.setData(bars);
            expect(() => store.updateLast(bar({ time: bars[4]!.time + 1 }))).toThrow(
                InvalidBarError,
            );
        });

        it('updateLast on an empty store throws', () => {
            expect(() => store.updateLast(bar())).toThrow(InvalidBarError);
        });
    });

    describe('access', () => {
        it('at returns undefined outside the range', () => {
            store.setData(makeBars(3));
            expect(store.at(-1)).toBeUndefined();
            expect(store.at(3)).toBeUndefined();
        });

        it('slice clamps to the available range', () => {
            store.setData(makeBars(10));
            expect(store.slice(-5, 3)).toHaveLength(3);
            expect(store.slice(8, 50)).toHaveLength(2);
            expect(store.slice(5, 5)).toHaveLength(0);
        });
    });

    describe('priceRange', () => {
        it('spans only the requested window', () => {
            const bars = makeBars(20);
            store.setData(bars);
            const range = store.priceRange(3, 7);
            const window = bars.slice(3, 7);
            expect(range).toEqual({
                min: Math.min(...window.map((b) => b.low)),
                max: Math.max(...window.map((b) => b.high)),
            });
        });

        it('returns null for an empty store', () => {
            expect(store.priceRange(0, 10)).toBeNull();
        });

        it('returns null for an empty window', () => {
            store.setData(makeBars(10));
            expect(store.priceRange(5, 5)).toBeNull();
        });

        it("of a single bar returns that bar's low and high", () => {
            const bars = makeBars(10);
            store.setData(bars);
            expect(store.priceRange(2, 3)).toEqual({ min: bars[2]!.low, max: bars[2]!.high });
        });

        it('of a single flat bar returns min === max', () => {
            store.setData([bar({ open: 10, high: 10, low: 10, close: 10 })]);
            expect(store.priceRange(0, 1)).toEqual({ min: 10, max: 10 });
        });
    });

    describe('volume', () => {
        it('maxVolume ignores bars without volume', () => {
            store.setData(makeBars(10, { withVolume: false }));
            expect(store.maxVolume(0, 10)).toBeNull();
        });

        it('maxVolume spans only the requested window', () => {
            const bars = makeBars(10);
            store.setData(bars);
            const expected = Math.max(...bars.slice(2, 6).map((b) => b.volume ?? 0));
            expect(store.maxVolume(2, 6)).toBe(expected);
        });
    });
});
