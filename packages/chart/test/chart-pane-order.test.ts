// @vitest-environment happy-dom
//
// Panes stack top to bottom in the order they were added; movePane lets a
// reader reorder them without removing and re-adding one.
import { beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart } from '../src/core/chart.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
} from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

describe('pane order', () => {
    let chart: IChart;
    let raf: FakeRaf;

    beforeEach(() => {
        const container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => createRecordingContext().ctx,
            width: 1000,
            height: 600,
        });
        chart.addCandlestickSeries().setData(makeBars(60));
        raf.tick();
    });

    function ids(): readonly string[] {
        return chart.panes().map((pane) => pane.id);
    }

    it('stacks panes in the order they were added', () => {
        chart.addPane('rsi', 0.3);
        chart.addPane('macd', 0.3);
        expect(ids()).toEqual(['main', 'rsi', 'macd']);
    });

    it('moves a pane up, below the main pane', () => {
        chart.addPane('rsi', 0.3);
        chart.addPane('macd', 0.3);
        chart.movePane('macd', -1);
        expect(ids()).toEqual(['main', 'macd', 'rsi']);
    });

    it('moves a pane down', () => {
        chart.addPane('rsi', 0.3);
        chart.addPane('macd', 0.3);
        chart.movePane('rsi', 1);
        expect(ids()).toEqual(['main', 'macd', 'rsi']);
    });

    it('will not move a pane above the main pane', () => {
        // The main pane is always first; every other pane's time axis lines up under it.
        chart.addPane('rsi', 0.3);
        chart.movePane('rsi', -1);
        expect(ids()).toEqual(['main', 'rsi']);
    });

    it('refuses to move the main pane at all', () => {
        chart.addPane('rsi', 0.3);
        chart.movePane('main', 1);
        expect(ids()).toEqual(['main', 'rsi']);
    });

    it('does nothing at the far edge', () => {
        chart.addPane('rsi', 0.3);
        chart.addPane('macd', 0.3);
        chart.movePane('macd', 1);
        expect(ids()).toEqual(['main', 'rsi', 'macd']);
    });

    it('does nothing for a pane that does not exist', () => {
        chart.addPane('rsi', 0.3);
        chart.movePane('nope', -1);
        expect(ids()).toEqual(['main', 'rsi']);
    });

    it("keeps each pane's height where it was", () => {
        chart.addPane('rsi', 0.2);
        chart.addPane('macd', 0.5);
        chart.movePane('macd', -1);

        const heights = new Map(chart.panes().map((pane) => [pane.id, pane.heightRatio]));
        expect(heights.get('rsi')).toBeCloseTo(0.2, 6);
        expect(heights.get('macd')).toBeCloseTo(0.5, 6);
    });

    it('draws the moved pane in its new position', () => {
        chart.addPane('rsi', 0.3);
        chart.addPane('macd', 0.3);
        chart.movePane('macd', -1);

        // Checks the on-screen rect order, not just the array order.
        expect(chart.paneRect('macd').y).toBeLessThan(chart.paneRect('rsi').y);
    });
});
