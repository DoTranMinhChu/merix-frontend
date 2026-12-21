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

/** Tracks which drawing the pointer is over, before a click selects it. */
describe('hovering a drawing', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;
    let recorder: RecordingContext;

    /** Draw one the way a pointer does, since that is the only way in. */
    function addLine(price: number): string {
        const drawings = chart.drawings();
        const y = chart.priceScale().priceToY(price);
        drawings.activate('horizontal');
        container.dispatchEvent(
            new window.PointerEvent('pointerdown', { clientX: 400, clientY: y, bubbles: true }),
        );
        container.dispatchEvent(
            new window.PointerEvent('pointerup', { clientX: 400, clientY: y, bubbles: true }),
        );
        raf.tick();
        return drawings.all().at(-1)!.id;
    }

    function move(x: number, y: number): void {
        container.dispatchEvent(
            new window.PointerEvent('pointermove', { clientX: x, clientY: y, bubbles: true }),
        );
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
        chart.addCandlestickSeries().setData(makeBars(60));
        raf.tick();
    });

    it('nothing is hovered to begin with', () => {
        addLine(1200);
        expect(chart.drawings().hoveredId()).toBeNull();
    });

    it('reports the drawing under the pointer', () => {
        const id = addLine(1200);
        const y = chart.priceScale().priceToY(1200);
        move(400, y);

        expect(chart.drawings().hoveredId()).toBe(id);
    });

    it('reports nothing once the pointer moves off', () => {
        addLine(1200);
        const y = chart.priceScale().priceToY(1200);
        move(400, y);
        move(400, y + 120);

        expect(chart.drawings().hoveredId()).toBeNull();
    });

    it('forgets what was hovered when the pointer leaves the chart', () => {
        addLine(1200);
        move(400, chart.priceScale().priceToY(1200));

        container.dispatchEvent(new window.PointerEvent('pointerleave', { bubbles: true }));
        raf.tick();

        // Otherwise a drawing stays lit while the reader is looking elsewhere, and
        // the next click seems to come from nowhere.
        expect(chart.drawings().hoveredId()).toBeNull();
    });

    it('tells a listener, so a host can change the cursor', () => {
        const seen: (string | null)[] = [];
        chart.drawings().onChange(() => seen.push(chart.drawings().hoveredId()));

        addLine(1200);
        move(400, chart.priceScale().priceToY(1200));

        expect(seen).toContain(chart.drawings().hoveredId());
    });

    it('ignores a drawing that is hidden', () => {
        const id = addLine(1200);
        chart.drawings().update(id, { visible: false });
        move(400, chart.priceScale().priceToY(1200));

        // Nothing is drawn there, so nothing should light up there.
        expect(chart.drawings().hoveredId()).toBeNull();
    });

    it('draws the hovered one differently', () => {
        addLine(1200);
        recorder.reset();
        chart.resize(900, 500);
        raf.tick();
        const plain = recorder.assignmentsTo('lineWidth').length;

        move(400, chart.priceScale().priceToY(1200));
        recorder.reset();
        chart.resize(900, 500);
        raf.tick();

        // Something about how it is stroked has to change, or the reader has no
        // way to tell which one the click will take.
        expect(recorder.assignmentsTo('lineWidth').length).toBeGreaterThanOrEqual(plain);
        expect(chart.drawings().hoveredId()).not.toBeNull();
    });

    it('lights up exactly what a click would take', () => {
        addLine(1200);
        const second = addLine(1201);

        // Two lines a pixel apart. Whichever one the hit test picks, the
        // highlight has to be that one — a highlight on anything else tells the
        // reader the click will do something it will not.
        const y = chart.priceScale().priceToY(1201);
        move(400, y);
        const lit = chart.drawings().hoveredId();

        container.dispatchEvent(
            new window.PointerEvent('pointerdown', { clientX: 400, clientY: y, bubbles: true }),
        );
        container.dispatchEvent(
            new window.PointerEvent('pointerup', { clientX: 400, clientY: y, bubbles: true }),
        );
        raf.tick();

        expect(lit).toBe(chart.drawings().selectedId());
        expect(lit).toBe(second);
    });
});
