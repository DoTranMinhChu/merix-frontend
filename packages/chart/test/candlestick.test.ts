import { beforeEach, describe, expect, it } from 'vitest';
import { BarSeriesStore } from '../src/data/series-store.js';
import { TimeScale } from '../src/scales/time-scale.js';
import { PriceScale } from '../src/scales/price-scale.js';
import { DEFAULT_CANDLE_STYLE, drawCandlesticks } from '../src/renderer/candlestick.js';
import type { Bar, Rect } from '../src/types.js';
import { createRecordingContext, type RecordingContext } from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

const RECT: Rect = { x: 0, y: 0, width: 800, height: 400 };
const STYLE = {
    ...DEFAULT_CANDLE_STYLE,
    upColor: '#16A34A',
    downColor: '#DC2626',
    wickUpColor: '#15803D',
    wickDownColor: '#B91C1C',
};

/** Explicit bars, so colour and geometry assertions do not depend on generated data. */
function bars(...specs: Array<Pick<Bar, 'open' | 'high' | 'low' | 'close'>>): Bar[] {
    return specs.map((spec, i) => ({ ...spec, time: 1_000 + i * 60_000, isClosed: true }));
}

describe('drawCandlesticks', () => {
    let recording: RecordingContext;
    let store: BarSeriesStore;
    let timeScale: TimeScale;
    let priceScale: PriceScale;

    function draw(overscan?: number): void {
        drawCandlesticks(recording.ctx, {
            store,
            timeScale,
            priceScale,
            rect: RECT,
            style: STYLE,
            ...(overscan === undefined ? {} : { overscan }),
        });
    }

    beforeEach(() => {
        recording = createRecordingContext();
        store = new BarSeriesStore();
        timeScale = new TimeScale();
        timeScale.setWidth(RECT.width);
        priceScale = new PriceScale();
        priceScale.setHeight(RECT.height);
    });

    describe('visible range only', () => {
        it('draws one body per visible bar plus overscan, not the whole series', () => {
            store.setData(makeBars(1_000));
            timeScale.setVisibleLogicalRange({ from: 100, to: 150 });
            priceScale.autoScaleTo(store.priceRange(100, 150));

            draw(2);

            // indices 98..152 inclusive
            expect(recording.callsTo('fillRect')).toHaveLength(55);
        });

        it('scales with the visible window, not with history length', () => {
            store.setData(makeBars(1_000));
            timeScale.setVisibleLogicalRange({ from: 0, to: 20 });
            priceScale.autoScaleTo(store.priceRange(0, 20));

            draw(0);

            expect(recording.callsTo('fillRect')).toHaveLength(21);
        });

        it('clamps the overscan at the start of the series', () => {
            store.setData(makeBars(50));
            timeScale.setVisibleLogicalRange({ from: 0, to: 10 });
            priceScale.autoScaleTo(store.priceRange(0, 10));

            draw(5);

            // 0..15, never a negative index
            expect(recording.callsTo('fillRect')).toHaveLength(16);
        });

        it('clamps the overscan at the end of the series', () => {
            store.setData(makeBars(50));
            timeScale.setVisibleLogicalRange({ from: 40, to: 49 });
            priceScale.autoScaleTo(store.priceRange(40, 50));

            draw(5);

            // 35..49, never past the last bar
            expect(recording.callsTo('fillRect')).toHaveLength(15);
        });

        it('draws nothing when the visible range is entirely past the series', () => {
            store.setData(makeBars(10));
            timeScale.setVisibleLogicalRange({ from: 500, to: 550 });
            priceScale.autoScaleTo(store.priceRange(0, 10));

            draw(0);

            expect(recording.callsTo('fillRect')).toHaveLength(0);
        });
    });

    describe('colour', () => {
        beforeEach(() => {
            store.setData(
                bars(
                    { open: 100, high: 112, low: 98, close: 110 }, // up
                    { open: 110, high: 111, low: 95, close: 100 }, // down
                ),
            );
            timeScale.setVisibleLogicalRange({ from: 0, to: 1 });
            priceScale.autoScaleTo(store.priceRange(0, 2));
        });

        it('uses upColor when close is above open', () => {
            draw(0);
            expect(recording.assignmentsTo('fillStyle')).toContain(STYLE.upColor);
        });

        it('uses downColor when close is below open', () => {
            draw(0);
            expect(recording.assignmentsTo('fillStyle')).toContain(STYLE.downColor);
        });

        it('colours the wick by the same direction as the body', () => {
            draw(0);
            const strokes = recording.assignmentsTo('strokeStyle');
            expect(strokes).toContain(STYLE.wickUpColor);
            expect(strokes).toContain(STYLE.wickDownColor);
        });

        it('treats a doji as up, so a flat bar is not red', () => {
            store.setData(bars({ open: 100, high: 105, low: 95, close: 100 }));
            timeScale.setVisibleLogicalRange({ from: 0, to: 1 });
            priceScale.autoScaleTo(store.priceRange(0, 1));

            draw(0);

            expect(recording.assignmentsTo('fillStyle')).toContain(STYLE.upColor);
            expect(recording.assignmentsTo('fillStyle')).not.toContain(STYLE.downColor);
        });
    });

    describe('geometry', () => {
        beforeEach(() => {
            store.setData(
                bars(
                    { open: 100, high: 112, low: 98, close: 110 },
                    { open: 110, high: 120, low: 105, close: 115 },
                    { open: 115, high: 118, low: 100, close: 102 },
                ),
            );
            timeScale.setVisibleLogicalRange({ from: 0, to: 2 });
            priceScale.autoScaleTo(store.priceRange(0, 3));
        });

        it("places the wick at the bar's centre x", () => {
            draw(0);
            const moves = recording.callsTo('moveTo');
            for (let i = 0; i < 3; i += 1) {
                const expected = RECT.x + timeScale.indexToX(i);
                expect(Math.abs((moves[i]!.args[0] as number) - expected)).toBeLessThanOrEqual(1);
            }
        });

        it('spans the wick from high to low', () => {
            draw(0);
            const bar = store.at(1)!;
            const moveY = recording.callsTo('moveTo')[1]!.args[1] as number;
            const lineY = recording.callsTo('lineTo')[1]!.args[1] as number;
            expect(moveY).toBeCloseTo(RECT.y + priceScale.priceToY(bar.high), 9);
            expect(lineY).toBeCloseTo(RECT.y + priceScale.priceToY(bar.low), 9);
        });

        it('spans the body from open to close', () => {
            draw(0);
            const bar = store.at(0)!;
            const [, top, , height] = recording.callsTo('fillRect')[0]!.args as number[];
            const openY = RECT.y + priceScale.priceToY(bar.open);
            const closeY = RECT.y + priceScale.priceToY(bar.close);
            expect(top!).toBeCloseTo(Math.min(openY, closeY), 6);
            expect(height!).toBeCloseTo(Math.abs(openY - closeY), 6);
        });

        it('gives a doji a body at least one pixel tall', () => {
            store.setData(bars({ open: 100, high: 105, low: 95, close: 100 }));
            timeScale.setVisibleLogicalRange({ from: 0, to: 1 });
            priceScale.autoScaleTo(store.priceRange(0, 1));

            draw(0);

            const [, , , height] = recording.callsTo('fillRect')[0]!.args as number[];
            expect(height!).toBeGreaterThanOrEqual(1);
        });

        it('keeps the body at least one pixel wide when bars are densely packed', () => {
            store.setData(makeBars(5_000));
            timeScale.setVisibleLogicalRange({ from: 0, to: 4_000 });
            priceScale.autoScaleTo(store.priceRange(0, 4_000));

            draw(0);

            for (const call of recording.callsTo('fillRect')) {
                expect(call.args[2] as number).toBeGreaterThanOrEqual(1);
            }
        });

        it('honours the rect offset so a pane below the main one draws in place', () => {
            const offset: Rect = { x: 0, y: 300, width: 800, height: 100 };
            drawCandlesticks(recording.ctx, {
                store,
                timeScale,
                priceScale,
                rect: offset,
                style: STYLE,
                overscan: 0,
            });

            const [, top] = recording.callsTo('fillRect')[0]!.args as number[];
            expect(top!).toBeGreaterThanOrEqual(offset.y);
        });
    });

    describe('safety', () => {
        it('draws nothing when the store is empty', () => {
            timeScale.setVisibleLogicalRange({ from: 0, to: 50 });
            draw(0);
            expect(recording.callsTo('fillRect')).toHaveLength(0);
        });

        it('draws nothing into a zero-height rect', () => {
            store.setData(makeBars(10));
            timeScale.setVisibleLogicalRange({ from: 0, to: 9 });
            priceScale.autoScaleTo(store.priceRange(0, 10));

            drawCandlesticks(recording.ctx, {
                store,
                timeScale,
                priceScale,
                rect: { x: 0, y: 0, width: 800, height: 0 },
                style: STYLE,
            });

            expect(recording.callsTo('fillRect')).toHaveLength(0);
        });

        it('clips drawing to the pane rect', () => {
            store.setData(makeBars(10));
            timeScale.setVisibleLogicalRange({ from: 0, to: 9 });
            priceScale.autoScaleTo(store.priceRange(0, 10));

            draw(0);

            expect(recording.calls.map((c) => c.method)).toContain('clip');
        });

        it('restores the context state it changed', () => {
            store.setData(makeBars(10));
            timeScale.setVisibleLogicalRange({ from: 0, to: 9 });
            priceScale.autoScaleTo(store.priceRange(0, 10));

            draw(0);

            expect(recording.callsTo('save')).toHaveLength(1);
            expect(recording.callsTo('restore')).toHaveLength(1);
        });
    });
});
