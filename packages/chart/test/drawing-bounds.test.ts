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

const WIDTH = 1000;
const HEIGHT = 600;

describe('where a drawing sits on screen', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;

    function pointer(type: string, x: number, y: number): void {
        container.dispatchEvent(
            new window.PointerEvent(type, { clientX: x, clientY: y, bubbles: true }),
        );
    }

    function drawTrendline(from: [number, number], to: [number, number]): string {
        chart.drawings().activate('trendline');
        pointer('pointerdown', from[0], from[1]);
        pointer('pointermove', to[0], to[1]);
        pointer('pointerup', to[0], to[1]);
        return chart.drawings().all().at(-1)!.id;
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

    it('reports the box its anchors span', () => {
        const id = drawTrendline([300, 250], [500, 350]);
        const bounds = chart.drawings().bounds(id);

        expect(bounds).not.toBeNull();
        expect(bounds!.x).toBeCloseTo(300, 0);
        expect(bounds!.y).toBeCloseTo(250, 0);
        expect(bounds!.width).toBeCloseTo(200, 0);
        expect(bounds!.height).toBeCloseTo(100, 0);
    });

    it("covers a note's text above its anchor, so nothing placed above the box hides it", () => {
        for (const kind of ['note', 'signpost', 'flag'] as const) {
            chart.drawings().activate(kind);
            pointer('pointerdown', 400, 300);
            pointer('pointerup', 400, 300);
            const id = chart.drawings().all().at(-1)!.id;
            const bounds = chart.drawings().bounds(id)!;

            // The stem rises 18px and the text sits on top of it.
            expect(bounds.y, kind).toBeLessThan(300 - 23);
            expect(bounds.y + bounds.height, kind).toBeCloseTo(300, 0);
        }
    });

    it('reports the same box whichever corner it was drawn from', () => {
        const forwards = chart.drawings().bounds(drawTrendline([300, 250], [500, 350]))!;
        const backwards = chart.drawings().bounds(drawTrendline([500, 350], [300, 250]))!;

        expect(backwards.x).toBeCloseTo(forwards.x, 0);
        expect(backwards.width).toBeCloseTo(forwards.width, 0);
    });

    it('has nothing to report for a drawing that does not exist', () => {
        expect(chart.drawings().bounds('no-such-drawing')).toBeNull();
    });

    it('moves with the chart, because the box is pixels and the anchors are not', () => {
        const id = drawTrendline([300, 250], [500, 350]);
        const before = chart.drawings().bounds(id)!;

        chart.timeScale().pan(60);
        raf.tick();

        expect(chart.drawings().bounds(id)!.x).not.toBeCloseTo(before.x, 0);
    });

    it('gives a single-anchor drawing a box at its anchor, not a box of nothing', () => {
        chart.drawings().activate('horizontal');
        pointer('pointerdown', 400, 300);
        pointer('pointerup', 400, 300);
        const id = chart.drawings().all().at(-1)!.id;

        const bounds = chart.drawings().bounds(id)!;
        expect(bounds.y).toBeCloseTo(300, 0);
        expect(bounds.height).toBe(0);
    });

    it('keeps the box inside the pane, so a toolbar placed from it stays reachable', () => {
        const id = drawTrendline([300, 250], [500, 350]);
        chart.timeScale().pan(-5000);
        raf.tick();

        const bounds = chart.drawings().bounds(id);
        if (bounds === null) return;
        const pane = chart.paneRect('main');
        expect(bounds.x).toBeGreaterThanOrEqual(pane.x);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(pane.x + pane.width);
    });
});
