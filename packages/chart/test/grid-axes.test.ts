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

/** The vertical (time) and horizontal (price) grid lines can be toggled independently. */
describe('grid lines per axis', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;
    let recorder: RecordingContext;

    function redraw(): void {
        recorder.reset();
        chart.resize(900, 500);
        raf.tick();
    }

    /**
     * How many long straight lines each axis contributes.
     *
     * The recorder shares one context across every layer, so candle wicks also
     * count as long vertical lines — the tests below compare counts with the
     * grid on and off instead of asserting a bare zero.
     */
    function lines(): { vertical: number; horizontal: number } {
        let vertical = 0;
        let horizontal = 0;

        for (let i = 0; i < recorder.calls.length - 1; i += 1) {
            const move = recorder.calls[i]!;
            const line = recorder.calls[i + 1]!;
            if (move.method !== 'moveTo' || line.method !== 'lineTo') continue;

            const dx = Math.abs(Number(line.args[0]) - Number(move.args[0]));
            const dy = Math.abs(Number(line.args[1]) - Number(move.args[1]));
            const long = 60;

            if (dx === 0 && dy > long) vertical += 1;
            else if (dy === 0 && dx > long) horizontal += 1;
        }

        return { vertical, horizontal };
    }

    /** What the two axes contribute on top of everything else that draws. */
    function gridContribution(): { vertical: number; horizontal: number } {
        chart.setGridVisible({ vertical: false, horizontal: false });
        redraw();
        const none = lines();

        chart.setGridVisible({ vertical: true, horizontal: false });
        redraw();
        const withVertical = lines();

        chart.setGridVisible({ vertical: false, horizontal: true });
        redraw();
        const withHorizontal = lines();

        return {
            vertical: withVertical.vertical - none.vertical,
            horizontal: withHorizontal.horizontal - none.horizontal,
        };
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
        chart.addCandlestickSeries().setData(makeBars(120));
    });

    it('draws both out of the box', () => {
        const drawn = gridContribution();

        expect(drawn.vertical).toBeGreaterThan(0);
        expect(drawn.horizontal).toBeGreaterThan(0);
    });

    it('keeps the price lines when the time lines are switched off', () => {
        chart.setGridVisible({ vertical: false, horizontal: false });
        redraw();
        const none = lines();

        chart.setGridVisible({ horizontal: true });
        redraw();
        const only = lines();

        expect(only.vertical).toBe(none.vertical);
        expect(only.horizontal).toBeGreaterThan(none.horizontal);
    });

    it('keeps the time lines when the price lines are switched off', () => {
        chart.setGridVisible({ vertical: false, horizontal: false });
        redraw();
        const none = lines();

        chart.setGridVisible({ vertical: true });
        redraw();
        const only = lines();

        expect(only.horizontal).toBe(none.horizontal);
        expect(only.vertical).toBeGreaterThan(none.vertical);
    });

    it('draws neither when both are off', () => {
        chart.setGridVisible({ vertical: true, horizontal: true });
        redraw();
        const both = lines();

        chart.setGridVisible({ vertical: false, horizontal: false });
        redraw();
        const neither = lines();

        expect(neither.vertical).toBeLessThan(both.vertical);
        expect(neither.horizontal).toBeLessThan(both.horizontal);
    });

    it('changes one axis without disturbing the other', () => {
        // A partial update: naming one axis leaves the other axis's visibility unchanged.
        chart.setGridVisible({ vertical: false });
        chart.setGridVisible({ horizontal: false });
        chart.setGridVisible({ vertical: true });

        expect(chart.gridVisible()).toEqual({ vertical: true, horizontal: false });
    });

    it('reports what it is showing', () => {
        chart.setGridVisible({ horizontal: false });
        expect(chart.gridVisible()).toEqual({ vertical: true, horizontal: false });
    });

    it('remembers the choice across a reload', () => {
        chart.setGridVisible({ vertical: false });
        const saved = chart.saveState();

        chart.setGridVisible({ vertical: true });
        chart.loadState(saved);

        expect(chart.gridVisible().vertical).toBe(false);
    });
});

describe('resetting the viewport', () => {
    let chart: IChart;
    let raf: FakeRaf;

    beforeEach(() => {
        const container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        const recorder = createRecordingContext();
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => recorder.ctx,
            width: 900,
            height: 500,
        });
        chart.addCandlestickSeries().setData(makeBars(200));
    });

    it('goes back to the default spacing with the newest bar at the right margin (K-34)', () => {
        chart.timeScale().setVisibleLogicalRange({ from: 100, to: 104 });
        chart.resetViewport();

        const range = chart.timeScale().visibleLogicalRange();
        // TradingView opens a chart at 6 px a bar, not with the whole history crammed in.
        expect(chart.timeScale().barSpacing()).toBeCloseTo(6, 6);
        expect(range.to).toBeCloseTo(199 + chart.rightMargin(), 6);
        expect(chart.rightMargin()).toBe(5);
    });

    it("puts every pane's scale back on auto, not only the main one", () => {
        chart.addPane('rsi');
        chart.paneScale('rsi')!.setAutoScale(false);
        chart.priceScale().setAutoScale(false);
        chart.resetViewport();

        expect(chart.paneScale('rsi')!.isAutoScaled()).toBe(true);
        expect(chart.priceScale().isAutoScaled()).toBe(true);
    });

    it('puts the price scale back to following the data', () => {
        chart.priceScale().setAutoScale(false);
        chart.resetViewport();

        expect(chart.priceScale().isAutoScaled()).toBe(true);
    });

    it("keeps the reader's scale mode (K-34)", () => {
        chart.setPriceScaleMode('logarithmic');
        chart.resetViewport();

        expect(chart.priceScaleMode()).toBe('logarithmic');
    });

    it('does nothing to a chart with no bars rather than failing', () => {
        const container = document.createElement('div');
        document.body.append(container);
        const empty = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => createRecordingContext().ctx,
            width: 900,
            height: 500,
        });

        expect(() => empty.resetViewport()).not.toThrow();
    });
});
