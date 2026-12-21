// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart } from '../src/core/chart.js';
import { createFakeRaf, createRecordingContext } from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

/** The viewport is saved anchored to a bar's time, not its logical index, since loading more history renumbers every index. */
describe('viewport persistence', () => {
    const BARS = makeBars(200);

    function chartWith(bars: readonly { time: number }[]): IChart {
        const container = document.createElement('div');
        document.body.append(container);
        const raf = createFakeRaf();
        const chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => createRecordingContext().ctx,
            width: 900,
            height: 500,
        });
        chart.addCandlestickSeries().setData(bars as never);
        return chart;
    }

    /** The bar times the viewport's edges currently sit on. */
    function edgeTimes(chart: IChart): { from: number; to: number } {
        const bars = chart.bars();
        const range = chart.timeScale().visibleLogicalRange();
        return {
            from: bars[Math.round(range.from)]!.time,
            to: bars[Math.round(range.to)]!.time,
        };
    }

    beforeEach(() => {
        document.body.replaceChildren();
    });

    it('comes back to the same bars when the whole history is there', () => {
        const saved = chartWith(BARS);
        saved.timeScale().setVisibleLogicalRange({ from: 50, to: 80 });
        const before = edgeTimes(saved);
        const state = saved.saveState();

        const restored = chartWith(BARS);
        restored.loadState(state);

        expect(edgeTimes(restored)).toEqual(before);
    });

    it('comes back to the same bars when less history is loaded', () => {
        const saved = chartWith(BARS);
        saved.timeScale().setVisibleLogicalRange({ from: 120, to: 160 });
        const before = edgeTimes(saved);
        const state = saved.saveState();

        // Fewer bars loaded here, so the same bar now sits at a lower index.
        const restored = chartWith(BARS.slice(50));
        restored.loadState(state);

        expect(edgeTimes(restored)).toEqual(before);
        expect(restored.timeScale().visibleLogicalRange().to).toBeCloseTo(110, 6);
    });

    it('keeps the gap the user left past the newest bar', () => {
        const saved = chartWith(BARS);
        // The right edge sits ten bars past the last bar — an empty margin to draw into.
        saved.timeScale().setVisibleLogicalRange({ from: 169, to: 209 });
        const state = saved.saveState();

        const restored = chartWith(BARS);
        restored.loadState(state);

        expect(restored.timeScale().visibleLogicalRange().to).toBeCloseTo(209, 6);
    });

    it('leaves the viewport alone when the saved anchor is gone', () => {
        const saved = chartWith(BARS);
        saved.timeScale().setVisibleLogicalRange({ from: 50, to: 80 });
        const state = saved.saveState();

        // A different instrument, or a history that does not reach that far.
        const restored = chartWith(makeBars(40, { startTime: Date.UTC(2031, 0, 6) }));
        const framed = restored.timeScale().visibleLogicalRange();
        restored.loadState(state);

        expect(restored.timeScale().visibleLogicalRange()).toEqual(framed);
    });

    it('still reads a viewport written by the previous build', () => {
        // Version 1 payloads store raw logical indices and must still load.
        const legacy = JSON.stringify({
            version: 1,
            seriesType: 'candlestick',
            visibleRange: { from: 10, to: 60 },
            drawings: [],
        });

        const restored = chartWith(BARS);
        restored.loadState(legacy);

        expect(restored.timeScale().visibleLogicalRange().from).toBeCloseTo(10, 6);
    });

    it('saves no viewport for a chart with no bars', () => {
        const container = document.createElement('div');
        document.body.append(container);
        const raf = createFakeRaf();
        const empty = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => createRecordingContext().ctx,
            width: 900,
            height: 500,
        });

        const parsed = JSON.parse(empty.saveState()) as Record<string, unknown>;
        expect(parsed['viewport']).toBeNull();
    });
});

/** Scale mode and last-price-line visibility round-trip through saved state. */
describe('scale settings persistence', () => {
    const BARS = makeBars(120);

    function chartWith(bars: readonly { time: number }[]): IChart {
        const container = document.createElement('div');
        document.body.append(container);
        const raf = createFakeRaf();
        const chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => createRecordingContext().ctx,
            width: 900,
            height: 500,
        });
        chart.addCandlestickSeries().setData(bars as never);
        return chart;
    }

    beforeEach(() => {
        document.body.replaceChildren();
    });

    it('remembers a logarithmic price scale', () => {
        const saved = chartWith(BARS);
        saved.setPriceScaleMode('logarithmic');

        const restored = chartWith(BARS);
        restored.loadState(saved.saveState());

        expect(restored.priceScaleMode()).toBe('logarithmic');
    });

    it('remembers that the last price line was turned off', () => {
        const saved = chartWith(BARS);
        saved.setLastPriceLine(false);

        const restored = chartWith(BARS);
        restored.loadState(saved.saveState());

        expect(restored.lastPriceLineVisible()).toBe(false);
    });

    it('keeps the defaults when a version 1 payload says nothing about them', () => {
        const legacy = JSON.stringify({
            version: 1,
            seriesType: 'candlestick',
            visibleRange: { from: 10, to: 60 },
            drawings: [],
        });

        const restored = chartWith(BARS);
        restored.setPriceScaleMode('logarithmic');
        restored.loadState(legacy);

        // A legacy payload with no scale-mode field must not override the current setting.
        expect(restored.priceScaleMode()).toBe('logarithmic');
    });
});
