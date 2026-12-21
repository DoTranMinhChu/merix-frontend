// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart } from '../src/core/chart.js';
import type { LinePoint } from '../src/renderer/line.js';
import type { PlotShape } from '../src/renderer/plot-styles.js';
import { makeBars } from './helpers/fixtures.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
    type RecordingContext,
} from './helpers/recording-context.js';

/**
 * Verifies each plot style draws with the right canvas primitive, asserted
 * against recorded calls rather than stored config. Counts are diffed
 * against an empty chart, since the chart draws its own grid furniture too.
 */
describe('plot styles', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;
    let recorder: RecordingContext;
    let baseline: Map<string, number>;

    function points(values: readonly (number | null)[]): LinePoint[] {
        return values.map((value, index) => ({ index, value }));
    }

    function counts(): Map<string, number> {
        const tally = new Map<string, number>();
        for (const call of recorder.calls) {
            tally.set(call.method, (tally.get(call.method) ?? 0) + 1);
        }
        return tally;
    }

    /** How many more times a method was called than on an empty chart. */
    function extra(method: string): number {
        return (counts().get(method) ?? 0) - (baseline.get(method) ?? 0);
    }

    /** Plots one series (removing any previous one first) and draws a frame. */
    let plotted: { remove(): void } | null = null;

    function plot(
        shape: PlotShape | 'line' | 'area',
        values: readonly (number | null)[],
        options: { readonly baseline?: number } = {},
    ): void {
        plotted?.remove();
        const series = chart.addLineSeries({
            shape,
            style: { color: '#ABCDEF' },
            ...(options.baseline === undefined ? {} : { baseline: options.baseline }),
        });
        series.setPoints(points(values));
        plotted = series;
        recorder.reset();
        raf.tick();
    }

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        recorder = createRecordingContext();
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => recorder.ctx,
            width: 900,
            height: 500,
        });

        chart.addCandlestickSeries().setData(makeBars(40));
        chart.timeScale().fitContent(40);
        // The last price line draws on its own layer; turn it off so it doesn't
        // affect the baseline.
        chart.setLastPriceLine(false);

        // First redraw with nothing plotted becomes the baseline; a later tick
        // would draw nothing since the scheduler skips clean layers.
        recorder.reset();
        raf.tick();
        baseline = counts();
        plotted = null;
    });

    it('draws a plain line by stroking, and fills no rectangles', () => {
        plot('line', [100, 104, 101]);

        expect(extra('stroke')).toBeGreaterThan(0);
        expect(extra('fillRect')).toBe(0);
    });

    it('draws a histogram by filling one rectangle per bar', () => {
        plot('histogram', [103, 97, 101], { baseline: 100 });

        expect(extra('fillRect')).toBe(3);
    });

    it('gives columns a wider bar than a histogram', () => {
        // Line series draw after the candlestick series, so the series' own
        // rectangle is the last one filled.
        const seriesBarWidth = (): number =>
            recorder.calls.filter((call) => call.method === 'fillRect').at(-1)?.args[2] as number;

        plot('histogram', [103], { baseline: 100 });
        const thin = seriesBarWidth();

        plot('columns', [103], { baseline: 100 });
        const wide = seriesBarWidth();

        expect(wide).toBeGreaterThan(thin);
    });

    it('fills a histogram bar from its baseline, so which side of it shows', () => {
        plot('histogram', [103, 97], { baseline: 100 });

        const tops = recorder.calls
            .filter((call) => call.method === 'fillRect')
            .map((call) => call.args[1] as number);

        expect(Math.max(...tops)).toBeGreaterThan(Math.min(...tops));
    });

    it('draws a bar for a value sitting exactly on the baseline', () => {
        plot('histogram', [100, 100], { baseline: 100 });

        // Zero height would be invisible, which reads as missing data.
        expect(extra('fillRect')).toBe(2);
        const heights = recorder.calls
            .filter((call) => call.method === 'fillRect')
            .map((call) => call.args[3] as number);
        expect(heights.every((height) => height >= 1)).toBe(true);
    });

    it('leaves a gap out of a histogram rather than filling it', () => {
        plot('histogram', [102, null, 104], { baseline: 100 });

        expect(extra('fillRect')).toBe(2);
    });

    it('draws dots as arcs', () => {
        plot('dots', [100, 101, 102]);

        expect(extra('arc')).toBe(3);
    });

    it('draws crosses by stroking, with no arcs at all', () => {
        plot('cross', [100, 101, 102]);

        expect(extra('stroke')).toBeGreaterThan(0);
        expect(extra('arc')).toBe(0);
    });

    it('draws a step line with a riser and a tread per step', () => {
        plot('stepLine', [100, 104, 101]);
        const stepped = extra('lineTo');

        recorder.reset();
        plot('line', [100, 104, 101]);
        const straight = extra('lineTo');

        expect(stepped).toBeGreaterThan(straight);
    });

    it('changes how a series is drawn without rebuilding it', () => {
        const series = chart.addLineSeries({ style: { color: '#ABCDEF' } });
        series.setPoints(points([100, 104, 101]));
        recorder.reset();
        raf.tick();
        expect(extra('fillRect')).toBe(0);

        series.setShape('histogram');
        recorder.reset();
        raf.tick();

        expect(extra('fillRect')).toBe(3);
    });
});

describe('band fills', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;
    let recorder: RecordingContext;
    let baselineFills: number;

    function points(values: readonly (number | null)[]): LinePoint[] {
        return values.map((value, index) => ({ index, value }));
    }

    function fills(): number {
        return recorder.calls.filter((call) => call.method === 'fill').length - baselineFills;
    }

    function band(
        lower: readonly (number | null)[],
        upper: readonly (number | null)[],
        opacity = 0.2,
    ): void {
        const series = chart.addLineSeries({ style: { color: '#ABCDEF' } });
        series.setBand(points(lower), points(upper), opacity);
        recorder.reset();
        raf.tick();
    }

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        recorder = createRecordingContext();
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => recorder.ctx,
            width: 900,
            height: 500,
        });

        chart.addCandlestickSeries().setData(makeBars(40));
        chart.timeScale().fitContent(40);
        // The last price line draws on its own layer; turn it off so it doesn't
        // affect the baseline.
        chart.setLastPriceLine(false);

        recorder.reset();
        raf.tick();
        baselineFills = recorder.calls.filter((call) => call.method === 'fill').length;
    });

    it('fills the region between the two bounds', () => {
        band([98, 98, 98], [102, 102, 102]);

        expect(fills()).toBe(1);
    });

    it('draws it at the opacity it was given', () => {
        band([98, 98, 98], [102, 102, 102], 0.2);

        expect(recorder.assignmentsTo('globalAlpha')).toContain(0.2);
    });

    it('restores full opacity, so nothing drawn after it is faint', () => {
        band([98, 98, 98], [102, 102, 102], 0.2);

        expect(recorder.assignmentsTo('globalAlpha').at(-1)).toBe(1);
    });

    it('breaks the band where either bound is missing', () => {
        band([98, null, 98, 98], [102, 102, 102, 102]);

        // The single bar before the gap makes no band on its own; the two after
        // it make one.
        expect(fills()).toBe(1);
    });

    it('fills twice for two separated runs', () => {
        band([98, 98, null, 98, 98], [102, 102, 102, 102, 102]);

        expect(fills()).toBe(2);
    });

    it('draws nothing when a bound is missing throughout', () => {
        band([null, null], [102, 102]);

        expect(fills()).toBe(0);
    });
});
