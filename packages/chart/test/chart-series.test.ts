// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart } from '../src/core/chart.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
    type RecordingContext,
} from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

const WIDTH = 1000;
const HEIGHT = 600;

describe('chart series and panes', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let recordings: RecordingContext[];
    let chart: IChart;

    const grid = (): RecordingContext => recordings[0]!;
    const series = (): RecordingContext => recordings[1]!;
    const overlay = (): RecordingContext => recordings[3]!;

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        recordings = [];
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => {
                const recording = createRecordingContext();
                recordings.push(recording);
                return recording.ctx;
            },
            width: WIDTH,
            height: HEIGHT,
        });
        chart.addCandlestickSeries().setData(makeBars(120));
        // The last price line also fills a rectangle for its axis label, so it
        // is turned off here to keep body counts exact.
        chart.setLastPriceLine(false);
        raf.tick();
    });

    describe('series type', () => {
        it('draws candle bodies by default', () => {
            expect(series().callsTo('fillRect').length).toBeGreaterThan(0);
        });

        it('line stops drawing candle bodies', () => {
            series().reset();
            chart.setSeriesType('line');
            raf.tick();
            expect(series().callsTo('fillRect')).toHaveLength(0);
            expect(series().callsTo('stroke').length).toBeGreaterThan(0);
        });

        it('bar draws strokes rather than filled bodies', () => {
            series().reset();
            chart.setSeriesType('bar');
            raf.tick();
            expect(series().callsTo('fillRect')).toHaveLength(0);
            expect(series().callsTo('stroke').length).toBeGreaterThan(0);
        });

        it('area fills beneath the line', () => {
            series().reset();
            chart.setSeriesType('area');
            raf.tick();
            expect(series().callsTo('fill').length).toBeGreaterThan(0);
        });

        it('switching back to candlestick restores bodies', () => {
            chart.setSeriesType('line');
            raf.tick();
            series().reset();
            chart.setSeriesType('candlestick');
            raf.tick();
            expect(series().callsTo('fillRect').length).toBeGreaterThan(0);
        });

        it('redraws without the caller resupplying data', () => {
            chart.setSeriesType('line');
            raf.tick();
            expect(series().callsTo('stroke').length).toBeGreaterThan(0);
        });

        it('rejects an unknown series type', () => {
            expect(() => chart.setSeriesType('spaghetti' as 'line')).toThrow(/series type/i);
        });

        it('reports the current series type', () => {
            chart.setSeriesType('area');
            expect(chart.seriesType()).toBe('area');
        });
    });

    describe('overlay line series', () => {
        it('draws on the main pane', () => {
            series().reset();
            const line = chart.addLineSeries();
            line.setPoints(makeBars(120).map((bar, i) => ({ index: i, value: bar.close })));
            raf.tick();
            expect(series().callsTo('stroke').length).toBeGreaterThan(0);
        });

        it('widens the main price scale to include overlay values', () => {
            const before = chart.priceScale().visibleRange();
            const line = chart.addLineSeries();
            line.setPoints([{ index: 0, value: before.max * 2 }]);
            raf.tick();
            expect(chart.priceScale().visibleRange().max).toBeGreaterThan(before.max);
        });

        it('stops drawing once removed', () => {
            const line = chart.addLineSeries();
            line.setPoints(makeBars(120).map((bar, i) => ({ index: i, value: bar.close })));
            raf.tick();

            // Count a full frame with the line present…
            series().reset();
            chart.resize(WIDTH, HEIGHT - 1);
            raf.tick();
            const withLine = series().callsTo('stroke').length;

            // …then the same frame without it.
            series().reset();
            line.remove();
            raf.tick();

            expect(series().callsTo('stroke').length).toBeLessThan(withLine);
        });

        it('applies a style change without resupplying points', () => {
            const line = chart.addLineSeries({ style: { color: '#111111' } });
            line.setPoints([
                { index: 0, value: 1200 },
                { index: 1, value: 1210 },
            ]);
            raf.tick();
            series().reset();
            line.setStyle({ color: '#EAB308' });
            raf.tick();
            expect(series().assignmentsTo('strokeStyle')).toContain('#EAB308');
        });
    });

    describe('indicator panes', () => {
        it('adds a pane that autoscales to its own values', () => {
            chart.addPane('rsi', 0.25);
            const line = chart.addLineSeries({ paneId: 'rsi' });
            line.setPoints([
                { index: 0, value: 30 },
                { index: 1, value: 70 },
            ]);
            raf.tick();

            const range = chart.paneScale('rsi')!.visibleRange();
            expect(range.min).toBeLessThanOrEqual(30);
            expect(range.max).toBeGreaterThanOrEqual(70);
        });

        it("does not let a pane's values move the main price scale", () => {
            const before = chart.priceScale().visibleRange();
            chart.addPane('rsi', 0.25);
            chart.addLineSeries({ paneId: 'rsi' }).setPoints([{ index: 0, value: 999_999 }]);
            raf.tick();
            expect(chart.priceScale().visibleRange().max).toBeCloseTo(before.max, 6);
        });

        it('shrinks the main pane when a pane is added', () => {
            const before = chart.paneRect('main').height;
            chart.addPane('rsi', 0.25);
            raf.tick();
            expect(chart.paneRect('main').height).toBeLessThan(before);
        });

        it('returns the height when a pane is removed', () => {
            chart.addPane('rsi', 0.25);
            raf.tick();
            const shrunk = chart.paneRect('main').height;
            chart.removePane('rsi');
            raf.tick();
            expect(chart.paneRect('main').height).toBeGreaterThan(shrunk);
        });

        it('rejects a duplicate pane id', () => {
            chart.addPane('rsi', 0.25);
            expect(() => chart.addPane('rsi', 0.25)).toThrow(/rsi/);
        });

        it('removing an unknown pane does not throw', () => {
            expect(() => chart.removePane('nope')).not.toThrow();
        });

        it('a pane too short to draw is skipped without throwing', () => {
            chart.addPane('a', 0.25);
            chart.addPane('b', 0.25);
            chart.addPane('c', 0.25);
            expect(() => {
                chart.resize(WIDTH, 60);
                raf.tick();
            }).not.toThrow();
        });

        it('paneScale returns null for an unknown pane', () => {
            expect(chart.paneScale('nope')).toBeNull();
        });
    });

    describe('crosshair axis labels', () => {
        function movePointer(x: number, y: number): void {
            container.dispatchEvent(
                new window.PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true }),
            );
        }

        it('draws a boxed price on the price axis', () => {
            overlay().reset();
            movePointer(400, 200);
            raf.tick();
            expect(overlay().callsTo('roundRect').length).toBeGreaterThan(0);
            expect(overlay().callsTo('fillText').length).toBeGreaterThan(0);
        });

        it('draws a boxed time on the time axis', () => {
            overlay().reset();
            movePointer(400, 200);
            raf.tick();
            // One label on each axis.
            expect(overlay().callsTo('roundRect').length).toBeGreaterThanOrEqual(2);
        });

        it('erases the labels when the pointer leaves', () => {
            movePointer(400, 200);
            raf.tick();
            overlay().reset();
            container.dispatchEvent(new window.PointerEvent('pointerleave', { bubbles: true }));
            raf.tick();
            expect(overlay().callsTo('fillText')).toHaveLength(0);
        });

        it("formats the price label in the chart's locale", () => {
            overlay().reset();
            movePointer(400, 200);
            raf.tick();
            const texts = overlay()
                .callsTo('fillText')
                .map((c) => c.args[0] as string);
            expect(texts.some((text) => /\d/.test(text))).toBe(true);
        });
    });

    describe('grid', () => {
        it('draws gridlines on the grid layer', () => {
            grid().reset();
            chart.resize(WIDTH, HEIGHT - 1);
            raf.tick();
            expect(grid().callsTo('moveTo').length).toBeGreaterThan(0);
        });
    });
});
