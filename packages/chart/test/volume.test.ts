import { beforeEach, describe, expect, it } from 'vitest';
import { BarSeriesStore } from '../src/data/series-store.js';
import { TimeScale } from '../src/scales/time-scale.js';
import { PriceScale } from '../src/scales/price-scale.js';
import { DEFAULT_VOLUME_STYLE, drawVolume } from '../src/renderer/volume.js';
import type { Bar, Rect } from '../src/types.js';
import { createRecordingContext, type RecordingContext } from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

const RECT: Rect = { x: 0, y: 400, width: 800, height: 120 };
const STYLE = { ...DEFAULT_VOLUME_STYLE, upColor: '#16A34A80', downColor: '#DC262680' };

function bar(spec: Partial<Bar> & { time: number }): Bar {
    return { open: 100, high: 110, low: 90, close: 105, isClosed: true, ...spec };
}

describe('drawVolume', () => {
    let recording: RecordingContext;
    let store: BarSeriesStore;
    let timeScale: TimeScale;
    let priceScale: PriceScale;

    function autoScale(from: number, to: number): void {
        const max = store.maxVolume(from, to);
        priceScale.autoScaleTo(max === null ? null : { min: 0, max });
    }

    function draw(overscan = 0): void {
        drawVolume(recording.ctx, {
            store,
            timeScale,
            priceScale,
            rect: RECT,
            style: STYLE,
            overscan,
        });
    }

    beforeEach(() => {
        recording = createRecordingContext();
        store = new BarSeriesStore();
        timeScale = new TimeScale();
        timeScale.setWidth(RECT.width);
        // No bottom margin: volume bars stand on the pane floor.
        priceScale = new PriceScale({ topMarginRatio: 0.1, bottomMarginRatio: 0 });
        priceScale.setHeight(RECT.height);
    });

    describe('bars', () => {
        beforeEach(() => {
            store.setData(makeBars(40));
            timeScale.setVisibleLogicalRange({ from: 0, to: 19 });
            autoScale(0, 20);
        });

        it('draws one bar per visible bar', () => {
            draw();
            expect(recording.callsTo('fillRect')).toHaveLength(20);
        });

        it('anchors every bar at the pane floor', () => {
            draw();
            const floor = RECT.y + priceScale.priceToY(0);
            for (const call of recording.callsTo('fillRect')) {
                const [, y, , height] = call.args as number[];
                expect(y! + height!).toBeCloseTo(floor, 6);
            }
        });

        it('gives the tallest bar the full scaled height', () => {
            draw();
            const max = store.maxVolume(0, 20)!;
            const tallest = Math.max(
                ...recording.callsTo('fillRect').map((c) => c.args[3] as number),
            );
            expect(tallest).toBeCloseTo(priceScale.priceToY(0) - priceScale.priceToY(max), 6);
        });

        it('scales bar height with volume', () => {
            draw();
            const heights = recording.callsTo('fillRect').map((c) => c.args[3] as number);
            const volumes = [...Array(20).keys()].map((i) => store.at(i)!.volume!);
            const tallestIndex = volumes.indexOf(Math.max(...volumes));
            expect(heights[tallestIndex]).toBe(Math.max(...heights));
        });

        it('draws only the visible window, not the whole series', () => {
            store.setData(makeBars(2_000));
            timeScale.setVisibleLogicalRange({ from: 500, to: 530 });
            autoScale(500, 531);
            recording.reset();

            draw();

            expect(recording.callsTo('fillRect')).toHaveLength(31);
        });
    });

    describe('colour', () => {
        it('colours each bar by the candle direction of the same index', () => {
            store.setData([
                bar({ time: 1_000, open: 100, close: 108, volume: 500 }),
                bar({ time: 2_000, open: 108, close: 100, volume: 400 }),
            ]);
            timeScale.setVisibleLogicalRange({ from: 0, to: 1 });
            autoScale(0, 2);

            draw();

            expect(recording.assignmentsTo('fillStyle')).toEqual([STYLE.upColor, STYLE.downColor]);
        });

        it('treats a doji as up, matching the candle renderer', () => {
            store.setData([bar({ time: 1_000, open: 100, close: 100, volume: 500 })]);
            timeScale.setVisibleLogicalRange({ from: 0, to: 1 });
            autoScale(0, 1);

            draw();

            expect(recording.assignmentsTo('fillStyle')).toEqual([STYLE.upColor]);
        });
    });

    describe('missing and empty volume', () => {
        it('skips bars whose volume is undefined', () => {
            store.setData([
                bar({ time: 1_000, volume: 500 }),
                bar({ time: 2_000 }), // no volume
                bar({ time: 3_000, volume: 300 }),
            ]);
            timeScale.setVisibleLogicalRange({ from: 0, to: 2 });
            autoScale(0, 3);

            draw();

            expect(recording.callsTo('fillRect')).toHaveLength(2);
        });

        it('draws nothing when every visible volume is zero', () => {
            store.setData([bar({ time: 1_000, volume: 0 }), bar({ time: 2_000, volume: 0 })]);
            timeScale.setVisibleLogicalRange({ from: 0, to: 1 });
            autoScale(0, 2);

            draw();

            expect(recording.callsTo('fillRect')).toHaveLength(0);
        });

        it('draws nothing when no visible bar carries volume', () => {
            store.setData(makeBars(10, { withVolume: false }));
            timeScale.setVisibleLogicalRange({ from: 0, to: 9 });
            autoScale(0, 10);

            draw();

            expect(recording.callsTo('fillRect')).toHaveLength(0);
        });

        it('draws nothing when the store is empty', () => {
            timeScale.setVisibleLogicalRange({ from: 0, to: 20 });
            draw();
            expect(recording.callsTo('fillRect')).toHaveLength(0);
        });

        it('draws nothing into a zero-height rect', () => {
            store.setData(makeBars(10));
            timeScale.setVisibleLogicalRange({ from: 0, to: 9 });
            autoScale(0, 10);

            drawVolume(recording.ctx, {
                store,
                timeScale,
                priceScale,
                rect: { ...RECT, height: 0 },
                style: STYLE,
            });

            expect(recording.callsTo('fillRect')).toHaveLength(0);
        });
    });

    describe('safety', () => {
        beforeEach(() => {
            store.setData(makeBars(20));
            timeScale.setVisibleLogicalRange({ from: 0, to: 19 });
            autoScale(0, 20);
        });

        it('clips drawing to the pane rect', () => {
            draw();
            expect(recording.calls.map((c) => c.method)).toContain('clip');
        });

        it('restores the context state it changed', () => {
            draw();
            expect(recording.callsTo('save')).toHaveLength(1);
            expect(recording.callsTo('restore')).toHaveLength(1);
        });

        it('keeps bars at least one pixel wide when densely packed', () => {
            store.setData(makeBars(3_000));
            timeScale.setVisibleLogicalRange({ from: 0, to: 2_500 });
            autoScale(0, 2_500);
            recording.reset();

            draw();

            for (const call of recording.callsTo('fillRect')) {
                expect(call.args[2] as number).toBeGreaterThanOrEqual(1);
            }
        });
    });
});
