import { describe, expect, it } from 'vitest';
import { regressionLine } from '../src/drawings/regression.js';
import type { Bar } from '../src/types.js';

function bar(close: number): Bar {
    return { time: 0, open: close, high: close, low: close, close, isClosed: true };
}

/** Least-squares fit over bar closes, used by the regression trend tool. */
describe('a linear regression over closes', () => {
    it('fits a perfectly straight run exactly', () => {
        const bars = [10, 20, 30, 40, 50].map(bar);
        const fit = regressionLine(bars, 0, 4)!;

        expect(fit.valueAt(0)).toBeCloseTo(10, 6);
        expect(fit.valueAt(4)).toBeCloseTo(50, 6);
        expect(fit.valueAt(2)).toBeCloseTo(30, 6);
    });

    it('reports no spread for a perfectly straight run', () => {
        const bars = [10, 20, 30, 40, 50].map(bar);
        expect(regressionLine(bars, 0, 4)!.stdev).toBeCloseTo(0, 6);
    });

    it('reports spread for a noisy run', () => {
        const bars = [10, 25, 18, 42, 31].map(bar);
        expect(regressionLine(bars, 0, 4)!.stdev).toBeGreaterThan(0);
    });

    it('is flat for a flat run', () => {
        const bars = [50, 50, 50, 50].map(bar);
        const fit = regressionLine(bars, 0, 3)!;
        expect(fit.valueAt(0)).toBeCloseTo(50, 6);
        expect(fit.valueAt(3)).toBeCloseTo(50, 6);
    });

    it('only fits the window it was given, not the whole series', () => {
        // A sharp bend outside [1, 3] would drag the fit if the whole array
        // leaked in.
        const bars = [1000, 10, 20, 30, -1000].map(bar);
        const fit = regressionLine(bars, 1, 3)!;
        expect(fit.valueAt(1)).toBeCloseTo(10, 6);
        expect(fit.valueAt(3)).toBeCloseTo(30, 6);
    });

    it('extends past its own window, the way a trend line does', () => {
        const bars = [10, 20, 30].map(bar);
        const fit = regressionLine(bars, 0, 2)!;
        expect(fit.valueAt(4)).toBeCloseTo(50, 6);
        expect(fit.valueAt(-2)).toBeCloseTo(-10, 6);
    });

    it('gives nothing for a window of one bar', () => {
        // A line needs two points' worth of spread to have a slope at all.
        expect(regressionLine([bar(10)], 0, 0)).toBeNull();
    });

    it('gives nothing for an empty or out-of-range window', () => {
        expect(regressionLine([], 0, 0)).toBeNull();
        expect(regressionLine([bar(10), bar(20)], 5, 9)).toBeNull();
    });

    it('clamps a window that runs past the data instead of throwing', () => {
        const bars = [10, 20, 30].map(bar);
        expect(() => regressionLine(bars, 0, 100)).not.toThrow();
        expect(regressionLine(bars, 0, 100)!.valueAt(2)).toBeCloseTo(30, 6);
    });
});
