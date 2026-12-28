// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart } from '../src/core/chart.js';
import { DEFAULT_LINE_STYLE, type LinePoint } from '../src/renderer/line.js';
import { drawBand } from '../src/renderer/plot-styles.js';
import { PriceScale } from '../src/scales/price-scale.js';
import { TimeScale } from '../src/scales/time-scale.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
    type RecordingContext,
} from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

/**
 * Việc mỗi khung hình khi kéo (e2e `indicators-perf`, trung vị dưới 16 ms): khung vẽ lại không được
 * dựng lại thứ chỉ đổi khi dữ liệu đổi.
 */
describe('per-frame work', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let recordings: RecordingContext[];
    let chart: IChart;
    const series = (): RecordingContext => recordings[1]!;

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
            width: 1000,
            height: 600,
        });
        chart.addCandlestickSeries().setData(makeBars(300));
        raf.tick();
    });

    afterEach(() => {
        chart.destroy();
        container.remove();
    });

    it('a pan repaint builds no Intl formatter', () => {
        chart.addVolumePane();
        chart.addPane('pane:rsi');
        chart
            .addLineSeries({ paneId: 'pane:rsi' })
            .setPoints(Array.from({ length: 300 }, (_, index) => ({ index, value: 50 })));
        raf.tick();

        const RealNumber = Intl.NumberFormat;
        const RealDate = Intl.DateTimeFormat;
        let made = 0;
        Intl.NumberFormat = function (...args: ConstructorParameters<typeof RealNumber>) {
            made += 1;
            return new RealNumber(...args);
        } as unknown as typeof Intl.NumberFormat;
        Intl.DateTimeFormat = function (...args: ConstructorParameters<typeof RealDate>) {
            made += 1;
            return new RealDate(...args);
        } as unknown as typeof Intl.DateTimeFormat;
        try {
            chart.timeScale().setVisibleLogicalRange({ from: 100, to: 200 });
            raf.tick();
            chart.timeScale().setVisibleLogicalRange({ from: 120, to: 220 });
            raf.tick();
        } finally {
            Intl.NumberFormat = RealNumber;
            Intl.DateTimeFormat = RealDate;
        }
        expect(made).toBe(0);
    });

    it('a band set again from the same arrays, changed in place, draws the new values', () => {
        const lower = Array.from({ length: 300 }, (_, index) => ({ index, value: 1100 }));
        const upper = Array.from({ length: 300 }, (_, index) => ({ index, value: 1300 }));
        const band = chart.addLineSeries();
        const ys = () =>
            series()
                .callsTo('lineTo')
                .map((call) => call.args[1] as number);
        band.setBand(lower, upper, 0.2);
        series().reset();
        raf.tick();
        const before = ys();
        expect(before.length).toBeGreaterThan(0);

        for (const point of upper) point.value = 1200;
        band.setBand(lower, upper, 0.2);
        series().reset();
        raf.tick();
        expect(ys()).not.toEqual(before);
    });
});

describe('drawBand', () => {
    it('indexes each bound once, not on every frame', () => {
        const timeScale = new TimeScale();
        timeScale.setWidth(400);
        timeScale.setVisibleLogicalRange({ from: 0, to: 9 });
        const priceScale = new PriceScale();
        priceScale.setHeight(200);
        priceScale.autoScaleTo({ min: 0, max: 100 });
        let indexed = 0;
        const counted = (points: LinePoint[]): LinePoint[] => {
            const map = points.map.bind(points);
            Object.defineProperty(points, 'map', {
                value: (...args: Parameters<typeof map>) => {
                    indexed += 1;
                    return map(...args);
                },
            });
            return points;
        };
        const lower = counted(Array.from({ length: 10 }, (_, index) => ({ index, value: 40 })));
        const upper = counted(Array.from({ length: 10 }, (_, index) => ({ index, value: 60 })));
        const recording = createRecordingContext();
        const draw = () =>
            drawBand(recording.ctx, {
                points: [],
                timeScale,
                priceScale,
                rect: { x: 0, y: 0, width: 400, height: 200 },
                style: DEFAULT_LINE_STYLE,
                lower,
                upper,
                opacity: 0.1,
            });
        draw();
        draw();
        draw();
        expect(indexed).toBe(2);
        expect(recording.callsTo('fill')).toHaveLength(3);
    });
});
