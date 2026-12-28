// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart } from '../src/core/chart.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
} from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

const WIDTH = 1000;
const HEIGHT = 600;

describe('context menu', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;

    function pointer(type: string, x: number, y: number): void {
        container.dispatchEvent(
            new window.PointerEvent(type, { clientX: x, clientY: y, bubbles: true }),
        );
    }

    function rightClick(x: number, y: number): MouseEvent {
        const event = new window.MouseEvent('contextmenu', {
            clientX: x,
            clientY: y,
            bubbles: true,
            cancelable: true,
        });
        container.dispatchEvent(event);
        return event;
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
            width: WIDTH,
            height: HEIGHT,
        });
        chart.addCandlestickSeries().setData(makeBars(300));
        raf.tick();
    });

    it('reports a right-click on empty chart with no drawing', () => {
        const seen = vi.fn();
        chart.subscribeContextMenu(seen);

        rightClick(700, 120);

        expect(seen).toHaveBeenCalledTimes(1);
        expect(seen.mock.calls[0]![0]).toMatchObject({ drawingId: null });
    });

    it('reports the drawing under the pointer', () => {
        drawTrendline();
        const seen = vi.fn();
        chart.subscribeContextMenu(seen);

        rightClick(400, 300);

        expect(seen.mock.calls[0]![0].drawingId).toBe(chart.drawings().all()[0]!.id);
    });

    it('selects the drawing it reports, so a menu acts on what was clicked', () => {
        drawTrendline();
        chart.drawings().select(null);

        rightClick(400, 300);

        expect(chart.drawings().selectedId()).toBe(chart.drawings().all()[0]!.id);
    });

    it('keeps a selection that already holds the drawing, so a menu can group it', () => {
        drawTrendline();
        const first = chart.drawings().all()[0]!.id;
        chart.drawings().activate('trendline');
        pointer('pointerdown', 300, 450);
        pointer('pointermove', 500, 500);
        pointer('pointerup', 500, 500);
        const second = chart.drawings().all()[1]!.id;
        chart.drawings().select(first);
        chart.drawings().addToSelection(second);
        const seen = vi.fn();
        chart.subscribeContextMenu(seen);

        rightClick(400, 300);

        expect(seen.mock.calls[0]![0].drawingId).toBe(first);
        expect(chart.drawings().selectedIds()).toEqual([first, second]);
    });

    it('not interactive: a right-click on a drawing neither selects it nor reports it', () => {
        drawTrendline();
        chart.drawings().select(null);
        chart.drawings().setInteractive(false);
        const seen = vi.fn();
        chart.subscribeContextMenu(seen);

        rightClick(400, 300);

        // Menu của vùng trống (đặt lại khung nhìn…), không phải menu của hình.
        expect(seen.mock.calls[0]![0]).toMatchObject({ drawingId: null, region: 'plot' });
        expect(chart.drawings().selectedId()).toBeNull();
    });

    it('clears the selection when the right-click misses every drawing', () => {
        drawTrendline();
        rightClick(800, 100);
        expect(chart.drawings().selectedId()).toBeNull();
    });

    it('carries the pointer position, so a menu can open where the click landed', () => {
        const seen = vi.fn();
        chart.subscribeContextMenu(seen);

        rightClick(640, 180);

        expect(seen.mock.calls[0]![0]).toMatchObject({ x: 640, y: 180 });
    });

    it('suppresses the browser menu, which would cover its own', () => {
        const event = rightClick(400, 300);
        expect(event.defaultPrevented).toBe(true);
    });

    it('stops notifying once unsubscribed', () => {
        const seen = vi.fn();
        chart.subscribeContextMenu(seen)();

        rightClick(400, 300);

        expect(seen).not.toHaveBeenCalled();
    });

    it('does not fire after the chart is destroyed', () => {
        const seen = vi.fn();
        chart.subscribeContextMenu(seen);
        chart.destroy();

        rightClick(400, 300);

        expect(seen).not.toHaveBeenCalled();
    });

    it('says the click was in the plot', () => {
        const seen = vi.fn();
        chart.subscribeContextMenu(seen);

        rightClick(400, 300);

        expect(seen.mock.calls[0]![0].region).toBe('plot');
    });

    it('says the click was on the price axis', () => {
        const seen = vi.fn();
        chart.subscribeContextMenu(seen);

        const main = chart.paneRect('main');
        rightClick(main.x + main.width + 10, 300);

        expect(seen.mock.calls[0]![0].region).toBe('priceAxis');
    });

    it('says the click was on the time axis', () => {
        const seen = vi.fn();
        chart.subscribeContextMenu(seen);

        rightClick(400, HEIGHT - 5);

        expect(seen.mock.calls[0]![0].region).toBe('timeAxis');
    });

    it.each(['left', 'right', 'both'] as const)(
        'context menu on a left price axis reports priceAxis (%s)',
        (placement) => {
            chart.setPriceAxisPlacement(placement);
            raf.tick();
            const seen = vi.fn();
            chart.subscribeContextMenu(seen);
            const main = chart.paneRect('main');
            const regionAt = (x: number) => {
                rightClick(x, 300);
                return seen.mock.calls.at(-1)![0].region;
            };

            if (placement !== 'right') expect(regionAt(main.x - 10)).toBe('priceAxis');
            if (placement !== 'left') expect(regionAt(main.x + main.width + 10)).toBe('priceAxis');
            expect(regionAt(main.x + main.width / 2)).toBe('plot');
        },
    );

    it('does not start a drawing or a pan', () => {
        const before = chart.timeScale().visibleLogicalRange();
        rightClick(400, 300);
        expect(chart.timeScale().visibleLogicalRange()).toEqual(before);
        expect(chart.drawings().all()).toHaveLength(0);
    });
});
