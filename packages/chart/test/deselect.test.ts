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

/** A click on empty chart clears the selection; a drag there still pans and leaves it alone. */
describe('ending a selection', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;

    function pointer(type: string, x: number, y: number): void {
        container.dispatchEvent(
            new window.PointerEvent(type, { clientX: x, clientY: y, bubbles: true }),
        );
    }

    function drawTrendline(): void {
        chart.drawings().activate('trendline');
        pointer('pointerdown', 300, 250);
        pointer('pointermove', 500, 350);
        pointer('pointerup', 500, 350);
    }

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => createRecordingContext().ctx,
            width: 1000,
            height: 600,
        });
        chart.addCandlestickSeries().setData(makeBars(300));
        raf.tick();
        drawTrendline();
    });

    it('leaves the new drawing selected', () => {
        expect(chart.drawings().selectedId()).not.toBeNull();
    });

    it('clears on a click with nothing under it', () => {
        pointer('pointerdown', 800, 120);
        pointer('pointerup', 800, 120);

        expect(chart.drawings().selectedId()).toBeNull();
    });

    it('clears on a click that wandered a pixel, as a real click does', () => {
        pointer('pointerdown', 800, 120);
        pointer('pointermove', 801, 121);
        pointer('pointerup', 801, 121);

        expect(chart.drawings().selectedId()).toBeNull();
    });

    it('keeps the selection through a drag that pans', () => {
        const before = chart.timeScale().visibleLogicalRange();

        pointer('pointerdown', 800, 120);
        pointer('pointermove', 700, 120);
        pointer('pointerup', 700, 120);

        expect(chart.drawings().selectedId()).not.toBeNull();
        expect(chart.timeScale().visibleLogicalRange()).not.toEqual(before);
    });

    it('keeps the selection when the click lands on the drawing itself', () => {
        const id = chart.drawings().selectedId();

        pointer('pointerdown', 400, 300);
        pointer('pointerup', 400, 300);

        expect(chart.drawings().selectedId()).toBe(id);
    });

    it('selects the other drawing when the click lands on one', () => {
        const first = chart.drawings().selectedId();
        chart.drawings().activate('horizontal');
        pointer('pointerdown', 600, 180);
        pointer('pointerup', 600, 180);
        const second = chart.drawings().selectedId();
        expect(second).not.toBe(first);

        pointer('pointerdown', 400, 300);
        pointer('pointerup', 400, 300);

        expect(chart.drawings().selectedId()).toBe(first);
    });

    it('does not clear when the pointer left the chart mid-gesture', () => {
        pointer('pointerdown', 800, 120);
        container.dispatchEvent(new window.PointerEvent('pointerleave', { bubbles: true }));
        pointer('pointerup', 800, 120);

        expect(chart.drawings().selectedId()).not.toBeNull();
    });
});
