// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart } from '../src/index.js';
import { stackLabels } from '../src/renderer/axis-labels.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
} from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

/** Two boxes on one axis share no pixel. */
function apart(a: { top: number; height: number }, b: { top: number; height: number }): boolean {
    return a.top + a.height <= b.top + 1e-6 || b.top + b.height <= a.top + 1e-6;
}

describe('stacking price labels (K-40)', () => {
    it('leaves a label alone when nothing is in its way', () => {
        expect(stackLabels([{ id: 'a', top: 100, height: 20, priority: 1 }], 0, 500)).toEqual([
            { id: 'a', top: 100, height: 20 },
        ]);
    });

    it("keeps the more important label's place and moves the other next to it", () => {
        const placed = stackLabels(
            [
                { id: 'previous', top: 104, height: 20, priority: 3 },
                { id: 'last', top: 100, height: 20, priority: 4 },
            ],
            0,
            500,
        );
        const last = placed.find((label) => label.id === 'last')!;
        const previous = placed.find((label) => label.id === 'previous')!;
        expect(last.top).toBe(100);
        // Below it, the nearer free spot to where it asked for.
        expect(previous.top).toBe(120);
        expect(apart(last, previous)).toBe(true);
    });

    it('goes the other way at the bottom of the axis', () => {
        const placed = stackLabels(
            [
                { id: 'last', top: 480, height: 20, priority: 4 },
                { id: 'previous', top: 478, height: 20, priority: 3 },
            ],
            0,
            500,
        );
        expect(placed.find((label) => label.id === 'previous')!.top).toBe(460);
    });

    it('stacks three into a column without overlaps', () => {
        const placed = stackLabels(
            [
                { id: 'a', top: 200, height: 20, priority: 3 },
                { id: 'b', top: 202, height: 20, priority: 2 },
                { id: 'c', top: 204, height: 20, priority: 1 },
            ],
            0,
            500,
        );
        for (const one of placed) {
            for (const other of placed) if (one !== other) expect(apart(one, other)).toBe(true);
        }
    });
});

describe('the price axis at first load', () => {
    let raf: FakeRaf;
    let chart: IChart;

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
        const bars = makeBars(200);
        chart.addCandlestickSeries().setData(bars);
        // A previous close a hair from the last price: the case that hid one
        // label half under the other (CHART-20).
        chart.setPreviousClose(bars.at(-1)!.close + 0.4);
        raf.tick();
    });

    afterEach(() => chart.destroy());

    it('draws the previous-close and last-price labels without overlap', () => {
        const labels = chart.axisLabels();
        const last = labels.find((label) => label.kind === 'lastPrice');
        const previous = labels.find((label) => label.kind === 'previousClose');
        expect(last).toBeDefined();
        expect(previous).toBeDefined();
        expect(apart(last!, previous!)).toBe(true);
    });

    it('hides the tick labels the boxes cover', () => {
        const boxes = chart.axisLabels();
        for (const tick of chart.axisTicks('main')) {
            for (const box of boxes) {
                const covered = tick.y > box.top - 7 && tick.y < box.top + box.height + 7;
                expect(covered).toBe(false);
            }
        }
    });

    it('keeps three readable tick labels on a short pane, boxes and all (K-41)', () => {
        chart.resize(1000, 215);
        raf.tick();
        expect(chart.paneRect('main').height).toBeLessThanOrEqual(195);
        expect(chart.axisTicks('main').length).toBeGreaterThanOrEqual(3);
    });

    it('never prints two tick labels on top of each other on a short pane (WP-17)', () => {
        chart.addVolumePane();
        for (const id of ['a', 'b', 'c']) {
            chart.addPane(id);
            chart
                .addLineSeries({ paneId: id })
                .setPoints(
                    chart.bars().map((bar, index) => ({ index, value: bar.close * (1 + index) })),
                );
        }
        // A phone on its side.
        chart.resize(700, 300);
        raf.tick();
        for (const pane of ['volume', 'a', 'b', 'c']) {
            const ys = chart.axisTicks(pane).map((tick) => tick.y);
            // Nor one cut in half by its pane's edge: the volume pane's "0" was.
            const rect = chart.paneRect(pane);
            for (const y of ys) {
                expect(y - 7, `${pane}: ${y} under its top`).toBeGreaterThanOrEqual(rect.y - 0.5);
                expect(y + 7, `${pane}: ${y} over its bottom`).toBeLessThanOrEqual(
                    rect.y + rect.height + 0.5,
                );
            }
            for (let i = 1; i < ys.length; i += 1) {
                expect(
                    Math.abs(ys[i]! - ys[i - 1]!),
                    `${pane}: ${ys.join(', ')}`,
                ).toBeGreaterThanOrEqual(14);
            }
        }
    });

    it("shows a pane's levels all or none: one left alone reads as the value (WP-17 review)", () => {
        chart.addVolumePane();
        for (const id of ['a', 'b', 'c']) chart.addPane(id);
        for (const level of [70, 50, 30]) {
            const line = chart.addLineSeries({ paneId: 'a' });
            line.setPoints(chart.bars().map((_bar, index) => ({ index, value: level })));
            line.setAxisLabel('level');
        }
        chart
            .addLineSeries({ paneId: 'a' })
            .setPoints(chart.bars().map((_bar, index) => ({ index, value: 30 + (index % 40) })));
        // A phone on its side: the pane is about two labels tall.
        chart.resize(700, 300);
        raf.tick();
        const levels = () =>
            chart.axisLabels().filter((label) => label.paneId === 'a' && label.kind === 'level');
        expect(chart.paneRect('a').height).toBeLessThan(60);
        expect(levels()).toHaveLength(0);
        // Its ticks read the axis instead.
        expect(chart.axisTicks('a').length).toBeGreaterThan(0);

        chart.resize(1000, 900);
        raf.tick();
        expect(levels().map((label) => label.text)).toEqual(['70.00', '50.00', '30.00']);
    });

    it("labels an indicator's level in its own colour on its pane's axis", () => {
        chart.addPane('rsi');
        const level = chart.addLineSeries({ paneId: 'rsi', style: { color: '#64748B' } });
        level.setPoints(chart.bars().map((_bar, index) => ({ index, value: 70 })));
        level.setAxisLabel('level');
        const value = chart.addLineSeries({ paneId: 'rsi' });
        value.setPoints(chart.bars().map((_bar, index) => ({ index, value: 30 + (index % 40) })));
        raf.tick();

        const rsi = chart.axisLabels().filter((label) => label.paneId === 'rsi');
        expect(rsi.map((label) => label.kind)).toEqual(['level']);
        expect(rsi[0]!.text).toBe('70.00');

        // An indicator's own value joins it once the reader asks for values.
        chart.setIndicatorValueLabels(true);
        raf.tick();
        expect(
            chart
                .axisLabels()
                .filter((label) => label.paneId === 'rsi')
                .map((label) => label.kind)
                .sort(),
        ).toEqual(['level', 'value']);
    });

    it('prints the last price and the crosshair in per cent on a percentage axis (K-39)', () => {
        chart.setPriceScaleMode('percentage');
        raf.tick();
        expect(chart.lastPriceLabel()).toMatch(/%$/);

        globalThis.document.body.lastElementChild!.dispatchEvent(
            new window.PointerEvent('pointermove', { clientX: 400, clientY: 200, bubbles: true }),
        );
        raf.tick();
        expect(chart.crosshairLabel()).toMatch(/%$/);
    });
});

describe('a level label with no room left (WP-17)', () => {
    it('is left off rather than drawn under another', () => {
        // RSI's 70, 50 and 30 on a pane two labels tall.
        const placed = stackLabels(
            [
                { id: '70', top: 0, height: 20, priority: 2 },
                { id: '50', top: 12, height: 20, priority: 2 },
                { id: '30', top: 24, height: 20, priority: 2 },
            ],
            0,
            44,
        );
        for (const one of placed) {
            for (const other of placed) if (one !== other) expect(apart(one, other)).toBe(true);
        }
        // Two fit; the third has nowhere to go and is not drawn at all.
        expect(placed).toHaveLength(2);
    });
});
