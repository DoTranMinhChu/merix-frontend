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

const WIDTH = 1000;
const HEIGHT = 600;

describe('chart drawings', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let recordings: RecordingContext[];
    let chart: IChart;

    const series = (): RecordingContext => recordings[1]!;
    const drawingsLayer = (): RecordingContext => recordings[2]!;

    function pointer(type: string, x: number, y: number): void {
        container.dispatchEvent(
            new window.PointerEvent(type, { clientX: x, clientY: y, bubbles: true }),
        );
    }

    /** Press, drag, release — the gesture that draws a two-anchor shape. */
    function dragDraw(from: [number, number], to: [number, number]): void {
        pointer('pointerdown', from[0], from[1]);
        pointer('pointermove', to[0], to[1]);
        pointer('pointerup', to[0], to[1]);
    }

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        recordings = [];
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => {
                const recording = createRecordingContext();
                recordings.push(recording);
                return recording.ctx;
            },
            width: WIDTH,
            height: HEIGHT,
        });
        chart.addCandlestickSeries().setData(makeBars(200));
        raf.tick();
    });

    describe('layers', () => {
        it('gives drawings their own canvas between the series and the overlay', () => {
            const ids = [...container.querySelectorAll('canvas')].map((c) => c.dataset['layer']);
            expect(ids).toEqual(['grid', 'series', 'drawings', 'overlay']);
        });

        it('selecting a drawing does not repaint the bars', () => {
            chart.drawings().activate('trendline');
            dragDraw([200, 200], [400, 300]);
            raf.tick();

            series().reset();
            pointer('pointerdown', 300, 250);
            pointer('pointerup', 300, 250);
            raf.tick();

            expect(series().callsTo('fillRect')).toHaveLength(0);
        });
    });

    describe('drawing with a tool', () => {
        it('creates a drawing from a drag', () => {
            chart.drawings().activate('trendline');
            dragDraw([200, 200], [400, 300]);

            expect(chart.drawings().all()).toHaveLength(1);
            expect(chart.drawings().all()[0]!.kind).toBe('trendline');
        });

        it('paints it on the drawings layer', () => {
            drawingsLayer().reset();
            chart.drawings().activate('trendline');
            dragDraw([200, 200], [400, 300]);
            raf.tick();

            expect(drawingsLayer().callsTo('stroke').length).toBeGreaterThan(0);
        });

        it('does not pan the chart while a tool is active', () => {
            const before = chart.timeScale().visibleLogicalRange();
            chart.drawings().activate('trendline');
            dragDraw([200, 200], [400, 300]);

            expect(chart.timeScale().visibleLogicalRange()).toEqual(before);
        });

        it('still pans when no tool is active and nothing is under the pointer', () => {
            const before = chart.timeScale().visibleLogicalRange();
            pointer('pointerdown', 700, 500);
            pointer('pointermove', 600, 500);
            pointer('pointerup', 600, 500);

            expect(chart.timeScale().visibleLogicalRange().from).not.toBeCloseTo(before.from, 6);
        });

        it('Escape cancels a tool without creating anything', () => {
            chart.drawings().activate('trendline');
            pointer('pointerdown', 200, 200);
            container.dispatchEvent(
                new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }),
            );

            expect(chart.drawings().all()).toHaveLength(0);
            expect(chart.drawings().active()).toBeNull();
        });
    });

    describe('editing', () => {
        beforeEach(() => {
            chart.drawings().activate('trendline');
            dragDraw([200, 200], [400, 300]);
            raf.tick();
        });

        it('clicking a drawing selects it', () => {
            chart.drawings().select(null);
            pointer('pointerdown', 300, 250);
            pointer('pointerup', 300, 250);
            expect(chart.drawings().selectedId()).toBe(chart.drawings().all()[0]!.id);
        });

        it('Delete removes the selected drawing', () => {
            container.dispatchEvent(
                new window.KeyboardEvent('keydown', { key: 'Delete', bubbles: true }),
            );
            expect(chart.drawings().all()).toHaveLength(0);
        });

        it('undo brings it back', () => {
            container.dispatchEvent(
                new window.KeyboardEvent('keydown', { key: 'Delete', bubbles: true }),
            );
            chart.drawings().undo();
            expect(chart.drawings().all()).toHaveLength(1);
        });

        it('undo removes a drawing that was just created', () => {
            chart.drawings().undo();
            expect(chart.drawings().all()).toHaveLength(0);
        });

        it('redo restores it', () => {
            chart.drawings().undo();
            chart.drawings().redo();
            expect(chart.drawings().all()).toHaveLength(1);
        });

        it('reports whether undo and redo are available', () => {
            expect(chart.drawings().canUndo()).toBe(true);
            expect(chart.drawings().canRedo()).toBe(false);
            chart.drawings().undo();
            expect(chart.drawings().canRedo()).toBe(true);
        });

        it('clear removes everything', () => {
            chart.drawings().clear();
            expect(chart.drawings().all()).toHaveLength(0);
        });

        it('not interactive: a press neither grabs nor deletes a drawing, the chart pans', () => {
            const drawings = chart.drawings();
            const before = drawings.all()[0]!;
            const range = chart.timeScale().visibleLogicalRange();
            drawings.setInteractive(false);
            dragDraw([300, 250], [350, 300]);
            container.dispatchEvent(
                new window.KeyboardEvent('keydown', { key: 'Delete', bubbles: true }),
            );
            expect(drawings.all()).toEqual([before]);
            expect(chart.timeScale().visibleLogicalRange().from).not.toBeCloseTo(range.from, 6);

            drawings.setInteractive(true);
            container.dispatchEvent(
                new window.KeyboardEvent('keydown', { key: 'Delete', bubbles: true }),
            );
            expect(drawings.all()).toHaveLength(0);
        });

        it('turning interaction off drops a drag in flight and the armed tool', () => {
            const drawings = chart.drawings();
            const before = drawings.all()[0]!;
            pointer('pointerdown', 300, 250);
            pointer('pointermove', 340, 290);
            expect(drawings.all()[0]!.anchors).not.toEqual(before.anchors);
            drawings.setInteractive(false);
            expect(drawings.all()).toEqual([before]);
            pointer('pointermove', 380, 330);
            pointer('pointerup', 380, 330);
            expect(drawings.all()).toEqual([before]);
            // Bước hoàn tác duy nhất là lần vẽ: lần kéo dở không thành bước nào.
            drawings.undo();
            expect(drawings.all()).toHaveLength(0);

            drawings.setInteractive(true);
            drawings.activate('ray');
            drawings.setInteractive(false);
            expect(drawings.active()).toBeNull();
        });
    });

    describe('anchoring', () => {
        it('keeps a drawing on the same bars across a zoom', () => {
            chart.drawings().activate('trendline');
            dragDraw([200, 200], [400, 300]);
            const before = chart.drawings().all()[0]!.anchors;

            chart.timeScale().zoom(400, 0.5);
            raf.tick();

            expect(chart.drawings().all()[0]!.anchors).toEqual(before);
        });

        it('keeps a drawing on the same bars across a resize', () => {
            chart.drawings().activate('horizontal');
            pointer('pointerdown', 300, 250);
            pointer('pointerup', 300, 250);
            const before = chart.drawings().all()[0]!.anchors;

            chart.resize(700, 400);
            raf.tick();

            expect(chart.drawings().all()[0]!.anchors).toEqual(before);
        });
    });

    describe('save and load', () => {
        it('round-trips drawings through saved state', () => {
            chart.drawings().activate('trendline');
            dragDraw([200, 200], [400, 300]);
            const saved = chart.saveState();

            chart.drawings().clear();
            chart.loadState(saved);

            expect(chart.drawings().all()).toHaveLength(1);
            expect(chart.drawings().all()[0]!.kind).toBe('trendline');
        });

        it('restores the series type', () => {
            chart.setSeriesType('area');
            const saved = chart.saveState();

            chart.setSeriesType('candlestick');
            chart.loadState(saved);

            expect(chart.seriesType()).toBe('area');
        });

        it('restores the visible range', () => {
            chart.timeScale().setVisibleLogicalRange({ from: 20, to: 70 });
            const saved = chart.saveState();

            chart.timeScale().setVisibleLogicalRange({ from: 0, to: 199 });
            chart.loadState(saved);

            const range = chart.timeScale().visibleLogicalRange();
            expect(range.from).toBeCloseTo(20, 6);
            expect(range.to).toBeCloseTo(70, 6);
        });

        it('throws a readable error for malformed state', () => {
            expect(() => chart.loadState('{not json')).toThrow(/could not be read/i);
        });

        it('loading clears the undo history, because the old actions no longer apply', () => {
            chart.drawings().activate('trendline');
            dragDraw([200, 200], [400, 300]);
            const saved = chart.saveState();

            chart.loadState(saved);
            expect(chart.drawings().canUndo()).toBe(false);
        });
    });
});

describe('drawings follow the chart', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let recordings: RecordingContext[];
    let chart: IChart;

    const drawingsLayer = (): RecordingContext => recordings[2]!;

    function pointer(type: string, x: number, y: number): void {
        container.dispatchEvent(
            new window.PointerEvent(type, { clientX: x, clientY: y, bubbles: true }),
        );
    }

    /** The x of the first stroked point on the drawings layer. */
    function firstDrawnX(): number {
        const move = drawingsLayer().callsTo('moveTo')[0];
        if (move === undefined) throw new Error('nothing was drawn on the drawings layer');
        return move.args[0] as number;
    }

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        recordings = [];
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => {
                const recording = createRecordingContext();
                recordings.push(recording);
                return recording.ctx;
            },
            width: WIDTH,
            height: HEIGHT,
        });
        chart.addCandlestickSeries().setData(makeBars(400));
        chart.timeScale().setVisibleLogicalRange({ from: 200, to: 300 });
        raf.tick();

        chart.drawings().activate('trendline');
        pointer('pointerdown', 300, 250);
        pointer('pointermove', 500, 350);
        pointer('pointerup', 500, 350);
        raf.tick();
    });

    it('repaints the drawings layer when the chart is panned', () => {
        drawingsLayer().reset();
        chart.timeScale().pan(120);
        raf.tick();

        expect(drawingsLayer().callsTo('moveTo').length).toBeGreaterThan(0);
    });

    it('moves a drawing with the bars it is anchored to', () => {
        // Force a full repaint to take the baseline: nothing is pending by now.
        drawingsLayer().reset();
        chart.resize(WIDTH, HEIGHT);
        raf.tick();
        const before = firstDrawnX();

        drawingsLayer().reset();
        chart.timeScale().pan(120);
        raf.tick();

        // Panning the viewport forward slides the content left by the same amount.
        expect(firstDrawnX()).toBeCloseTo(before - 120, 0);
    });

    it('repaints the drawings layer when the chart is zoomed', () => {
        drawingsLayer().reset();
        chart.timeScale().zoom(400, 0.5);
        raf.tick();

        expect(drawingsLayer().callsTo('moveTo').length).toBeGreaterThan(0);
    });

    it('repaints the drawings layer on resize', () => {
        drawingsLayer().reset();
        chart.resize(800, 500);
        raf.tick();

        expect(drawingsLayer().callsTo('moveTo').length).toBeGreaterThan(0);
    });

    it('shows a preview while the shape is still being dragged', () => {
        chart.drawings().clear();
        raf.tick();

        chart.drawings().activate('trendline');
        pointer('pointerdown', 300, 250);
        pointer('pointermove', 450, 320);

        drawingsLayer().reset();
        raf.tick();

        // Nothing is committed yet, so anything drawn here is the preview.
        expect(chart.drawings().all()).toHaveLength(0);
        expect(drawingsLayer().callsTo('moveTo').length).toBeGreaterThan(0);
    });

    it('updates the preview as the pointer keeps moving', () => {
        chart.drawings().clear();
        chart.drawings().activate('trendline');
        pointer('pointerdown', 300, 250);

        pointer('pointermove', 450, 320);
        drawingsLayer().reset();
        raf.tick();
        const first = drawingsLayer().callsTo('lineTo')[0]!.args[0] as number;

        pointer('pointermove', 600, 320);
        drawingsLayer().reset();
        raf.tick();
        const second = drawingsLayer().callsTo('lineTo')[0]!.args[0] as number;

        expect(second).toBeGreaterThan(first);
    });

    it('clears the preview once the shape is committed', () => {
        chart.drawings().clear();
        chart.drawings().activate('trendline');
        pointer('pointerdown', 300, 250);
        pointer('pointermove', 450, 320);
        pointer('pointerup', 450, 320);

        drawingsLayer().reset();
        raf.tick();

        // One committed trendline, and no leftover preview drawn beside it.
        expect(chart.drawings().all()).toHaveLength(1);
        expect(drawingsLayer().callsTo('moveTo')).toHaveLength(1);
    });
});

// WP-11: drawings stay on their symbol, keys reach the tools, and a finger
// placing a point gets a crosshair and a readout.
describe('drawing input through the chart (WP-11)', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let recordings: RecordingContext[];
    let chart: IChart;

    const drawingsLayer = (): RecordingContext => recordings[2]!;

    function pointer(
        type: string,
        x: number,
        y: number,
        init: {
            pointerType?: string;
            shiftKey?: boolean;
            ctrlKey?: boolean;
            metaKey?: boolean;
        } = {},
    ): void {
        container.dispatchEvent(
            new window.PointerEvent(type, {
                clientX: x,
                clientY: y,
                pointerId: 1,
                bubbles: true,
                pointerType: 'mouse',
                ...init,
            }),
        );
    }

    function drawLine(): string {
        chart.drawings().activate('trendline');
        pointer('pointerdown', 300, 250);
        pointer('pointermove', 500, 350);
        pointer('pointerup', 500, 350);
        return chart.drawings().all().at(-1)!.id;
    }

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        recordings = [];
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => {
                const recording = createRecordingContext();
                recordings.push(recording);
                return recording.ctx;
            },
            width: WIDTH,
            height: HEIGHT,
        });
        chart.addCandlestickSeries().setData(makeBars(200));
        raf.tick();
    });

    describe('scope', () => {
        beforeEach(() => {
            chart.drawings().setContext({ symbol: 'VN30', timeframe: '1D' });
        });

        it('keeps a new drawing to the symbol it was drawn on', () => {
            const id = drawLine();
            expect(chart.drawings().get(id)!.symbols).toEqual(['VN30']);
            expect(chart.drawings().get(id)!.timeframes ?? []).toEqual([]);
        });

        it('lists, paints and hit-tests only what belongs on this chart', () => {
            const id = drawLine();
            chart.drawings().select(null);
            chart.drawings().setContext({ symbol: 'HPG', timeframe: '1D' });
            expect(chart.drawings().here()).toEqual([]);

            drawingsLayer().reset();
            raf.tick();
            expect(drawingsLayer().callsTo('stroke')).toHaveLength(0);

            // A press where the hidden line is pans rather than grabbing it.
            pointer('pointerdown', 400, 300);
            pointer('pointerup', 400, 300);
            expect(chart.drawings().selectedId()).toBeNull();

            chart.drawings().setContext({ symbol: 'VN30', timeframe: '1D' });
            expect(
                chart
                    .drawings()
                    .here()
                    .map((drawing) => drawing.id),
            ).toEqual([id]);
        });

        it("pastes onto this chart's symbol, wherever the copy came from", () => {
            drawLine();
            const copied = chart.drawings().copySelected();
            chart.drawings().setContext({ symbol: 'HPG', timeframe: '1D' });
            chart.drawings().paste(copied);
            expect(chart.drawings().here()).toHaveLength(1);
            expect(chart.drawings().here()[0]!.symbols).toEqual(['HPG']);
        });

        it("never hands a cleared drawing's id to a new one (review M-1)", () => {
            drawLine();
            chart.drawings().setContext({ symbol: 'HPG', timeframe: '1D' });
            const cleared = drawLine();
            chart.drawings().clear();
            const next = drawLine();
            expect(next).not.toBe(cleared);
        });

        it("clears only this chart's drawings", () => {
            const kept = drawLine();
            chart.drawings().setContext({ symbol: 'HPG', timeframe: '1D' });
            drawLine();
            chart.drawings().clear();
            expect(
                chart
                    .drawings()
                    .all()
                    .map((drawing) => drawing.id),
            ).toEqual([kept]);
            chart.drawings().undo();
            expect(chart.drawings().all()).toHaveLength(2);
        });

        it("finds the drawing under a point, by a finger's reach or a mouse's", () => {
            const id = drawLine();
            expect(chart.drawings().drawingAt({ x: 400, y: 300 })).toBe(id);
            expect(chart.drawings().drawingAt({ x: 400, y: 315 })).toBeNull();
            expect(chart.drawings().drawingAt({ x: 400, y: 315 }, 'touch')).toBe(id);
        });
    });

    it('Shift on the pointer constrains the line it draws', () => {
        chart.drawings().activate('trendline');
        pointer('pointerdown', 300, 300, { shiftKey: true });
        pointer('pointermove', 500, 140, { shiftKey: true });
        pointer('pointerup', 500, 140, { shiftKey: true });
        const bounds = chart.drawings().bounds(chart.drawings().all()[0]!.id)!;
        expect(Math.abs(bounds.width - bounds.height)).toBeLessThanOrEqual(1);
    });

    it('Ctrl or Cmd on the pointer clones the drawing it drags', () => {
        const id = drawLine();
        pointer('pointerdown', 400, 300, { ctrlKey: true });
        pointer('pointermove', 400, 200, { ctrlKey: true });
        pointer('pointerup', 400, 200, { ctrlKey: true });
        expect(chart.drawings().all()).toHaveLength(2);

        pointer('pointerdown', 400, 300, { metaKey: true });
        pointer('pointermove', 400, 380, { metaKey: true });
        pointer('pointerup', 400, 380, { metaKey: true });
        expect(chart.drawings().all()).toHaveLength(3);
        expect(chart.drawings().get(id)).toBeDefined();
    });

    it('a finger placing a point shows where, and the readout is gone on release', () => {
        chart.drawings().activate('trendline');
        const touch = { pointerType: 'touch' };
        pointer('pointerdown', 300, 250, touch);
        pointer('pointermove', 340, 270, touch);
        pointer('pointermove', 420, 300, touch);
        raf.tick();

        const placing = chart.drawings().placement();
        expect(placing).not.toBeNull();
        expect(placing!.x).toBeCloseTo(420, 6);
        expect(placing!.y).toBeCloseTo(300, 6);
        // Full-length lines through the point, and its price on the bubble.
        const strokes = drawingsLayer()
            .callsTo('lineTo')
            .map((call) => call.args as number[]);
        expect(
            strokes.some(
                ([x, y]) => Math.abs(x! - 420) < 1e-6 && y! >= chart.paneRect('main').height,
            ),
        ).toBe(true);
        const texts = drawingsLayer()
            .callsTo('fillText')
            .map((call) => String(call.args[0]));
        // The price as the axis reads it, not every digit of the raw number.
        expect(
            texts.some((text) => Math.abs(Number(text.replace(/,/g, '')) - placing!.price) < 0.01),
        ).toBe(true);

        pointer('pointerup', 420, 300, touch);
        expect(chart.drawings().placement()).toBeNull();
    });

    it('previews a path past its first two points', () => {
        chart.drawings().activate('path');
        for (const [x, y] of [
            [200, 200],
            [300, 260],
            [400, 220],
        ] as const) {
            pointer('pointerdown', x, y);
            pointer('pointerup', x, y);
        }
        drawingsLayer().reset();
        raf.tick();
        expect(drawingsLayer().callsTo('lineTo').length).toBeGreaterThanOrEqual(2);
    });

    it('a mouse placing a point gets no bubble', () => {
        chart.drawings().activate('trendline');
        pointer('pointerdown', 300, 250);
        pointer('pointermove', 420, 300);
        drawingsLayer().reset();
        raf.tick();
        expect(drawingsLayer().callsTo('fillText')).toHaveLength(0);
    });
});
