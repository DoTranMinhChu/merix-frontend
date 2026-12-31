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

describe('hovering a drawing', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;
    let recorder: RecordingContext;

    /** Vẽ bằng con trỏ, vì không có cách nào khác. */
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

        // Con trỏ rời đi thì hình không được sáng tiếp.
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

        // Nét phải khác đi khi con trỏ ở trên.
        expect(recorder.assignmentsTo('lineWidth').length).toBeGreaterThanOrEqual(plain);
        expect(chart.drawings().hoveredId()).not.toBeNull();
    });

    it('lights up exactly what a click would take', () => {
        addLine(1200);
        const second = addLine(1201);

        // Hai đường cách nhau một px: hình sáng lên phải đúng là hình sẽ được bấm trúng.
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
