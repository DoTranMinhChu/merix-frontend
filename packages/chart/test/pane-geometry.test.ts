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

describe('pane geometry', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;

    function pointer(type: string, x: number, y: number): void {
        container.dispatchEvent(
            new window.PointerEvent(type, { clientX: x, clientY: y, bubbles: true }),
        );
    }

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => createRecordingContext().ctx,
            width: 900,
            height: 600,
        });
        chart.addCandlestickSeries().setData(makeBars(120));
        chart.addPane('a', 0.2);
        chart.addPane('b', 0.2);
        raf.tick();
    });

    it('inserts a pane at an index', () => {
        chart.addPane('c', 0.2, 1);
        expect(chart.panes().map((p) => p.id)).toEqual(['main', 'c', 'a', 'b']);
        chart.addPane('d', 0.1, 0);
        expect(chart.panes().map((p) => p.id)).toEqual(['main', 'd', 'c', 'a', 'b']);
    });

    it('clamps an index beyond the end and never goes above main', () => {
        chart.addPane('far', 0.1, 99);
        expect(chart.panes().map((p) => p.id)).toEqual(['main', 'a', 'b', 'far']);
        chart.addPane('nan', 0.1, Number.NaN);
        chart.addPane('zero', 0.1, 0);
        const ids = chart.panes().map((p) => p.id);
        expect(ids[0]).toBe('main');
        expect(ids.indexOf('nan')).toBeGreaterThanOrEqual(1);
        expect(ids.indexOf('zero')).toBeGreaterThanOrEqual(1);
    });

    it('still notifies the other subscribers when one throws', () => {
        const seen: string[] = [];
        chart.subscribeLayoutChange(() => {
            throw new Error('boom');
        });
        chart.subscribeLayoutChange(() => seen.push('second'));
        const original = globalThis.queueMicrotask;
        globalThis.queueMicrotask = () => undefined;
        try {
            chart.addPane('x', 0.1);
        } finally {
            globalThis.queueMicrotask = original;
        }
        expect(seen).toEqual(['second']);
    });

    it('tells subscribers when a divider is dragged', () => {
        let calls = 0;
        const off = chart.subscribeLayoutChange(() => (calls += 1));
        const main = chart.paneRect('main');
        const y = main.y + main.height;
        pointer('pointerdown', 400, y);
        pointer('pointermove', 400, y - 40);
        pointer('pointerup', 400, y - 40);
        expect(calls).toBeGreaterThan(0);
        off();
        const seen = calls;
        chart.addPane('z', 0.1);
        expect(calls).toBe(seen);
    });

    it('tells subscribers about add, move, remove and resize', () => {
        let calls = 0;
        chart.subscribeLayoutChange(() => (calls += 1));
        chart.addPane('c', 0.1);
        expect(calls).toBe(1);
        chart.movePane('c', -1);
        expect(calls).toBe(2);
        chart.removePane('c');
        expect(calls).toBe(3);
        chart.resize(800, 500);
        expect(calls).toBe(4);
    });

    it('restores saved pane heights', () => {
        chart.setPaneHeights({ a: 0.35, b: 0.1, nope: 0.5 });
        const saved = chart.paneHeights();
        expect(saved['a']).toBe(0.35);
        expect(saved['b']).toBe(0.1);
        expect(saved['nope']).toBeUndefined();

        const rects = ['main', 'a', 'b'].map((id) => chart.paneRect(id));
        chart.setPaneHeights({ a: 0.2, b: 0.2 });
        chart.setPaneHeights(saved);
        expect(['main', 'a', 'b'].map((id) => chart.paneRect(id))).toEqual(rects);
    });

    it('does not loop when a listener re-applies the same heights', () => {
        let calls = 0;
        chart.subscribeLayoutChange(() => {
            calls += 1;
            chart.setPaneHeights(chart.paneHeights());
        });
        chart.setPaneHeights({ a: 0.3 });
        expect(calls).toBe(1);
    });

    describe('dropTargetAt', () => {
        function mid(id: string): { x: number; y: number } {
            const r = chart.paneRect(id);
            return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
        }

        it('joins the main pane at its centre', () => {
            const { x, y } = mid('main');
            expect(chart.dropTargetAt(x, y)).toEqual({ kind: 'join', paneId: 'main' });
        });

        it('joins the main pane at its top edge', () => {
            const r = chart.paneRect('main');
            expect(chart.dropTargetAt(r.x + 50, r.y + 2)).toEqual({ kind: 'join', paneId: 'main' });
        });

        it("inserts at 1 at the main pane's bottom edge", () => {
            const r = chart.paneRect('main');
            expect(chart.dropTargetAt(r.x + 50, r.y + r.height - 2)).toEqual({
                kind: 'insert',
                index: 1,
            });
        });

        it("inserts at 1 at the second pane's top edge", () => {
            const r = chart.paneRect('a');
            expect(chart.dropTargetAt(r.x + 50, r.y + 2)).toEqual({ kind: 'insert', index: 1 });
        });

        it('inserts after the last pane at its bottom edge', () => {
            const r = chart.paneRect('b');
            expect(chart.dropTargetAt(r.x + 50, r.y + r.height - 2)).toEqual({
                kind: 'insert',
                index: 3,
            });
        });

        it('joins a pane in its middle', () => {
            const { x, y } = mid('a');
            expect(chart.dropTargetAt(x, y)).toEqual({ kind: 'join', paneId: 'a' });
        });

        it('inserts on the divider between two panes', () => {
            const main = chart.paneRect('main');
            const a = chart.paneRect('a');
            const y = (main.y + main.height + a.y) / 2;
            expect(a.y).toBeGreaterThan(main.y + main.height);
            expect(chart.dropTargetAt(main.x + 50, y)).toEqual({ kind: 'insert', index: 1 });
        });

        it('uses a quarter of the height for the edge band of a short pane', () => {
            chart.resize(900, 140);
            const r = chart.paneRect('a');
            const band = 0.25 * r.height;
            expect(band).toBeLessThan(24);
            expect(chart.dropTargetAt(r.x + 5, r.y + band - 0.5)).toEqual({
                kind: 'insert',
                index: 1,
            });
            expect(chart.dropTargetAt(r.x + 5, r.y + band + 0.5)).toEqual({
                kind: 'join',
                paneId: 'a',
            });
        });

        it('is null over the price axis', () => {
            const r = chart.paneRect('main');
            expect(chart.dropTargetAt(r.x + r.width + 20, r.y + r.height / 2)).toBeNull();
        });
    });
});
