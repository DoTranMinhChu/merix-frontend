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

describe('drawing modes and bulk actions', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;

    function pointer(type: string, x: number, y: number): void {
        container.dispatchEvent(
            new window.PointerEvent(type, { clientX: x, clientY: y, bubbles: true }),
        );
    }

    function drawTrendline(
        from: [number, number] = [300, 250],
        to: [number, number] = [500, 350],
    ): void {
        chart.drawings().activate('trendline');
        pointer('pointerdown', from[0], from[1]);
        pointer('pointermove', to[0], to[1]);
        pointer('pointerup', to[0], to[1]);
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

    describe('stay in drawing mode', () => {
        it('is off by default, so one shape returns to the cursor', () => {
            expect(chart.drawings().stayInDrawingMode()).toBe(false);
            drawTrendline();
            expect(chart.drawings().active()).toBeNull();
        });

        it('keeps the tool armed when it is on', () => {
            chart.drawings().setStayInDrawingMode(true);
            drawTrendline();
            expect(chart.drawings().active()).toBe('trendline');
        });

        it('draws a second shape without reselecting the tool', () => {
            chart.drawings().setStayInDrawingMode(true);
            drawTrendline([300, 250], [400, 300]);
            pointer('pointerdown', 500, 250);
            pointer('pointermove', 600, 300);
            pointer('pointerup', 600, 300);

            expect(chart.drawings().all()).toHaveLength(2);
        });

        it('cancel still disarms the tool', () => {
            chart.drawings().setStayInDrawingMode(true);
            drawTrendline();
            chart.drawings().cancel();
            expect(chart.drawings().active()).toBeNull();
        });
    });

    describe('magnet', () => {
        /** Pixel position of one bar's high, so the assertion is not left to luck. */
        function highOf(index: number): { x: number; y: number; price: number } {
            const pane = chart.paneRect('main');
            const bar = chart.bars()[index]!;
            return {
                x: pane.x + chart.timeScale().indexToX(index),
                y: pane.y + chart.priceScale().priceToY(bar.high),
                price: bar.high,
            };
        }

        function placeHorizontalAt(x: number, y: number): number {
            chart.drawings().activate('horizontal');
            pointer('pointerdown', x, y);
            pointer('pointerup', x, y);
            return chart.drawings().all().at(-1)!.anchors[0]!.price;
        }

        it('is off by default', () => {
            expect(chart.drawings().magnet()).toBe(false);
        });

        it("snaps a near miss onto the bar's high", () => {
            const target = highOf(Math.floor(chart.bars().length / 2));
            chart.drawings().setMagnet(true);

            // Three pixels below the high: the kind of miss a hand actually makes.
            expect(placeHorizontalAt(target.x, target.y + 3)).toBeCloseTo(target.price, 9);
        });

        it('leaves the same click alone when the magnet is off', () => {
            const target = highOf(Math.floor(chart.bars().length / 2));
            chart.drawings().setMagnet(false);

            expect(placeHorizontalAt(target.x, target.y + 3)).not.toBeCloseTo(target.price, 9);
        });

        it('does not reach for a price the pointer is nowhere near', () => {
            const target = highOf(Math.floor(chart.bars().length / 2));
            chart.drawings().setMagnet(true);

            // Far above the bar: snapping from here would fight the user rather
            // than help them.
            const placed = placeHorizontalAt(target.x, target.y - 200);
            expect(placed).not.toBeCloseTo(target.price, 9);
        });

        it('snaps to the closest of open, high, low and close', () => {
            const index = Math.floor(chart.bars().length / 2);
            const bar = chart.bars()[index]!;
            const pane = chart.paneRect('main');
            chart.drawings().setMagnet(true);

            const placed = placeHorizontalAt(
                pane.x + chart.timeScale().indexToX(index),
                pane.y + chart.priceScale().priceToY(bar.low) - 2,
            );
            expect(placed).toBeCloseTo(bar.low, 9);
        });
    });

    describe('bulk actions', () => {
        beforeEach(() => {
            drawTrendline([300, 250], [400, 300]);
            drawTrendline([450, 250], [550, 300]);
            drawTrendline([600, 250], [700, 300]);
        });

        it('lockAll locks every drawing', () => {
            chart.drawings().lockAll();
            expect(
                chart
                    .drawings()
                    .all()
                    .every((drawing) => drawing.locked),
            ).toBe(true);
        });

        it('unlockAll releases them', () => {
            chart.drawings().lockAll();
            chart.drawings().unlockAll();
            expect(
                chart
                    .drawings()
                    .all()
                    .every((drawing) => !drawing.locked),
            ).toBe(true);
        });

        it('hideAll hides every drawing without deleting any', () => {
            chart.drawings().hideAll();
            expect(chart.drawings().all()).toHaveLength(3);
            expect(
                chart
                    .drawings()
                    .all()
                    .every((drawing) => !drawing.visible),
            ).toBe(true);
        });

        it('showAll brings them back', () => {
            chart.drawings().hideAll();
            chart.drawings().showAll();
            expect(
                chart
                    .drawings()
                    .all()
                    .every((drawing) => drawing.visible),
            ).toBe(true);
        });

        it('a bulk action is one undoable step, not three', () => {
            chart.drawings().hideAll();
            chart.drawings().undo();
            expect(
                chart
                    .drawings()
                    .all()
                    .every((drawing) => drawing.visible),
            ).toBe(true);
        });

        it('clear is undoable, because deleting an afternoon of work by accident is easy', () => {
            chart.drawings().clear();
            expect(chart.drawings().all()).toHaveLength(0);

            chart.drawings().undo();
            expect(chart.drawings().all()).toHaveLength(3);
        });

        it('hideAll skips drawings that are already hidden', () => {
            chart.drawings().hideAll();
            chart.drawings().hideAll();
            chart.drawings().undo();
            expect(
                chart
                    .drawings()
                    .all()
                    .every((drawing) => drawing.visible),
            ).toBe(true);
        });
    });

    describe('duplicate', () => {
        it('copies the selected drawing', () => {
            drawTrendline();
            chart.drawings().duplicate();
            expect(chart.drawings().all()).toHaveLength(2);
        });

        it('offsets the copy so it is not hidden under the original', () => {
            drawTrendline();
            const original = chart.drawings().all()[0]!;
            chart.drawings().duplicate();
            const copy = chart.drawings().all()[1]!;

            expect(copy.anchors[0]!.time).not.toBe(original.anchors[0]!.time);
        });

        it('selects the copy, so the next edit applies to it', () => {
            drawTrendline();
            chart.drawings().duplicate();
            expect(chart.drawings().selectedId()).toBe(chart.drawings().all()[1]!.id);
        });

        it('does nothing with no selection', () => {
            expect(() => chart.drawings().duplicate()).not.toThrow();
            expect(chart.drawings().all()).toHaveLength(0);
        });

        it('is undoable', () => {
            drawTrendline();
            chart.drawings().duplicate();
            chart.drawings().undo();
            expect(chart.drawings().all()).toHaveLength(1);
        });
    });
});
