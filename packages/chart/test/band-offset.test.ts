import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_LINE_STYLE, type LinePoint } from '../src/renderer/line.js';
import { drawBand } from '../src/renderer/plot-styles.js';
import { TimeScale } from '../src/scales/time-scale.js';
import { PriceScale } from '../src/scales/price-scale.js';
import type { Rect } from '../src/types.js';
import { createRecordingContext, type RecordingContext } from './helpers/recording-context.js';

/**
 * A band whose points carry their own indices (WP-13 re-review): Ichimoku's
 * cloud is computed on bars 0..n-1 and drawn 25 bars later, past the newest
 * bar. The bounds must be matched by index, not by array position.
 */
describe('drawBand with shifted points', () => {
    const RECT: Rect = { x: 0, y: 0, width: 400, height: 200 };
    let recording: RecordingContext;
    let timeScale: TimeScale;
    let priceScale: PriceScale;

    const shifted = (values: readonly (number | null)[], offset: number): LinePoint[] =>
        values.map((value, at) => ({ index: at + offset, value }));

    function band(lower: readonly LinePoint[], upper: readonly LinePoint[]): void {
        drawBand(recording.ctx, {
            points: [],
            timeScale,
            priceScale,
            rect: RECT,
            style: DEFAULT_LINE_STYLE,
            lower,
            upper,
            opacity: 0.1,
        });
    }

    /** The x of every vertex the band's outline went through. */
    function xs(): number[] {
        return [...recording.callsTo('moveTo'), ...recording.callsTo('lineTo')].map(
            (call) => call.args[0] as number,
        );
    }

    beforeEach(() => {
        recording = createRecordingContext();
        timeScale = new TimeScale();
        timeScale.setWidth(RECT.width);
        // Ten bars of data (0..9) and room for ten more past the newest.
        timeScale.setVisibleLogicalRange({ from: 0, to: 19 });
        priceScale = new PriceScale();
        priceScale.setHeight(RECT.height);
        priceScale.autoScaleTo({ min: 0, max: 100 });
    });

    it('draws an offset band where its points are, past the newest bar', () => {
        const values = Array.from({ length: 10 }, (_v, i) => 40 + i);
        band(
            shifted(values, 8),
            shifted(
                values.map((v) => v + 10),
                8,
            ),
        );
        expect(recording.callsTo('fill')).toHaveLength(1);
        const drawn = xs();
        expect(Math.min(...drawn)).toBeCloseTo(timeScale.indexToX(8), 6);
        expect(Math.max(...drawn)).toBeCloseTo(timeScale.indexToX(17), 6);
    });

    it('draws a band shifted back, from its first index on', () => {
        const values = Array.from({ length: 10 }, (_v, i) => 40 + i);
        band(
            shifted(values, -3),
            shifted(
                values.map((v) => v + 10),
                -3,
            ),
        );
        const drawn = xs();
        expect(Math.min(...drawn)).toBeCloseTo(timeScale.indexToX(-1), 6);
        expect(Math.max(...drawn)).toBeCloseTo(timeScale.indexToX(6), 6);
    });

    it('matches bounds by index when the two arrays differ, and draws nothing from nothing', () => {
        band([], []);
        expect(recording.callsTo('fill')).toHaveLength(0);
        // Sparse: only indices 3 and 4 have both bounds.
        band(
            [
                { index: 3, value: 10 },
                { index: 4, value: 12 },
                { index: 9, value: 15 },
            ],
            [
                { index: 1, value: 30 },
                { index: 3, value: 31 },
                { index: 4, value: 33 },
            ],
        );
        expect(recording.callsTo('fill')).toHaveLength(1);
    });

    it('leaves an unshifted band (Bollinger) as it was', () => {
        const values = Array.from({ length: 10 }, (_v, i) => 40 + i);
        band(
            shifted(values, 0),
            shifted(
                values.map((v) => v + 10),
                0,
            ),
        );
        const drawn = xs();
        expect(Math.min(...drawn)).toBeCloseTo(timeScale.indexToX(0), 6);
        expect(Math.max(...drawn)).toBeCloseTo(timeScale.indexToX(9), 6);
    });
});
