// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart } from '../src/core/chart.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
} from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

const WIDTH = 900;
const HEIGHT = 600;

describe('resizing a pane', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;

    function pointer(type: string, x: number, y: number): void {
        container.dispatchEvent(
            new window.PointerEvent(type, { clientX: x, clientY: y, bubbles: true }),
        );
    }

    /** The y of the line between the main pane and the one below it. */
    function dividerY(): number {
        const main = chart.paneRect('main');
        return main.y + main.height;
    }

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => createRecordingContext().ctx,
            width: WIDTH,
            height: HEIGHT,
        });
        chart.addCandlestickSeries().setData(makeBars(120));
        chart.addVolumePane();
        raf.tick();
    });

    it('makes the pane below taller when the divider is dragged up', () => {
        const before = chart.paneRect('volume').height;

        const y = dividerY();
        pointer('pointerdown', 400, y);
        pointer('pointermove', 400, y - 60);
        pointer('pointerup', 400, y - 60);
        raf.tick();

        expect(chart.paneRect('volume').height).toBeGreaterThan(before);
    });

    it('makes it shorter when the divider is dragged down', () => {
        const y = dividerY();
        pointer('pointerdown', 400, y);
        pointer('pointermove', 400, y - 80);
        pointer('pointerup', 400, y - 80);
        raf.tick();

        const taller = chart.paneRect('volume').height;

        const moved = dividerY();
        pointer('pointerdown', 400, moved);
        pointer('pointermove', 400, moved + 50);
        pointer('pointerup', 400, moved + 50);
        raf.tick();

        expect(chart.paneRect('volume').height).toBeLessThan(taller);
    });

    it('keeps the total height the panes share', () => {
        const total = () => chart.paneRect('main').height + chart.paneRect('volume').height;
        const before = total();

        const y = dividerY();
        pointer('pointerdown', 400, y);
        pointer('pointermove', 400, y - 60);
        pointer('pointerup', 400, y - 60);
        raf.tick();

        expect(total()).toBeCloseTo(before, 0);
    });

    it('refuses to drag a pane away to nothing', () => {
        const y = dividerY();
        pointer('pointerdown', 400, y);
        pointer('pointermove', 400, y + 10_000);
        pointer('pointerup', 400, y + 10_000);
        raf.tick();

        expect(chart.paneRect('volume').height).toBeGreaterThan(0);
    });

    it('refuses to squeeze the price pane away either', () => {
        const y = dividerY();
        pointer('pointerdown', 400, y);
        pointer('pointermove', 400, -10_000);
        pointer('pointerup', 400, -10_000);
        raf.tick();

        expect(chart.paneRect('main').height).toBeGreaterThan(0);
    });

    it('restores the default split on a double click', () => {
        const before = chart.paneRect('volume').height;

        const y = dividerY();
        pointer('pointerdown', 400, y);
        pointer('pointermove', 400, y - 70);
        pointer('pointerup', 400, y - 70);
        raf.tick();
        expect(chart.paneRect('volume').height).not.toBeCloseTo(before, 0);

        container.dispatchEvent(
            new window.MouseEvent('dblclick', { clientX: 400, clientY: dividerY(), bubbles: true }),
        );
        raf.tick();

        expect(chart.paneRect('volume').height).toBeCloseTo(before, 0);
    });

    it('leaves the chart alone when the drag starts nowhere near a divider', () => {
        const before = chart.paneRect('volume').height;

        pointer('pointerdown', 400, chart.paneRect('main').y + 20);
        pointer('pointermove', 400, chart.paneRect('main').y - 40);
        pointer('pointerup', 400, chart.paneRect('main').y - 40);
        raf.tick();

        expect(chart.paneRect('volume').height).toBeCloseTo(before, 0);
    });

    it('pans rather than resizes when the drag starts inside a pane', () => {
        const before = chart.timeScale().visibleLogicalRange();

        pointer('pointerdown', 400, chart.paneRect('main').y + 40);
        pointer('pointermove', 300, chart.paneRect('main').y + 40);
        pointer('pointerup', 300, chart.paneRect('main').y + 40);

        expect(chart.timeScale().visibleLogicalRange()).not.toEqual(before);
    });

    it('resizes the pane the divider belongs to when there are several', () => {
        chart.addPane('rsi', 0.2);
        raf.tick();

        const before = chart.paneRect('rsi').height;
        const rsi = chart.paneRect('rsi');
        const y = rsi.y;

        pointer('pointerdown', 400, y);
        pointer('pointermove', 400, y - 40);
        pointer('pointerup', 400, y - 40);
        raf.tick();

        expect(chart.paneRect('rsi').height).toBeGreaterThan(before);
    });
});

describe("a short chart's price-pane floor and the reader's own split (WP-17)", () => {
    it('leaves a divider the reader dragged where it was put, and smoothly', () => {
        const container = document.createElement('div');
        document.body.append(container);
        const raf = createFakeRaf();
        // A phone on its side: the price pane is floored at 60% of the plot.
        const chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => createRecordingContext().ctx,
            width: 700,
            height: 300,
        });
        chart.addCandlestickSeries().setData(makeBars(120));
        chart.addVolumePane();
        chart.addPane('rsi');
        chart.addPane('ema');
        raf.tick();
        const main = chart.paneRect('main').height;
        const plot =
            main + ['volume', 'rsi', 'ema'].reduce((s, id) => s + chart.paneRect(id).height, 0);
        expect(main).toBeCloseTo(Math.min(160, plot * 0.6), 0);

        const pointer = (type: string, y: number): void => {
            container.dispatchEvent(
                new window.PointerEvent(type, { clientX: 300, clientY: y, bubbles: true }),
            );
        };
        // The volume pane dragged 60px taller: the price pane gives the 60px.
        const divider = main;
        pointer('pointerdown', divider);
        pointer('pointermove', divider - 10);
        raf.tick();
        // The first step moves 10px, not a jump to where the ratios alone put it.
        expect(chart.paneRect('main').height).toBeCloseTo(main - 10, 0);
        pointer('pointermove', divider - 60);
        pointer('pointerup', divider - 60);
        raf.tick();
        expect(chart.paneRect('main').height).toBeCloseTo(main - 60, 0);
        chart.destroy();
    });

    it('moves only the dragged divider on a tall chart with four panes under the prices', () => {
        const container = document.createElement('div');
        document.body.append(container);
        const raf = createFakeRaf();
        const chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => createRecordingContext().ctx,
            width: 1000,
            height: 900,
        });
        chart.addCandlestickSeries().setData(makeBars(120));
        for (const id of ['a', 'b', 'c', 'd']) chart.addPane(id);
        raf.tick();
        const before = chart.paneRect('main').height;
        const b = chart.paneRect('b');
        const pointer = (type: string, y: number): void => {
            container.dispatchEvent(
                new window.PointerEvent(type, { clientX: 300, clientY: y, bubbles: true }),
            );
        };
        pointer('pointerdown', b.y);
        pointer('pointermove', b.y + 1);
        pointer('pointerup', b.y + 1);
        raf.tick();
        // No floor applies here, so no ratio is rewritten: the price pane moves by
        // about the 1px dragged (it yields to the others), not by a jump.
        expect(Math.abs(chart.paneRect('main').height - before)).toBeLessThanOrEqual(1.5);
        chart.destroy();
    });
});
