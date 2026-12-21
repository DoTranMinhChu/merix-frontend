// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart } from '../src/core/chart.js';
import { LONG_PRESS_MS } from '../src/interaction/gestures.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
} from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

const WIDTH = 1000;
const HEIGHT = 600;

/**
 * The chart under a finger, through real DOM pointer events: the wiring
 * between the gesture layer, the drawing tools and the chart's own events.
 * The gestures themselves are covered in pointer.test.ts.
 */
describe('a chart under a finger', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;

    function finger(type: string, x: number, y: number, id = 1): void {
        container.dispatchEvent(
            new window.PointerEvent(type, {
                clientX: x,
                clientY: y,
                pointerId: id,
                pointerType: 'touch',
                bubbles: true,
            }),
        );
    }

    function mouse(type: string, x: number, y: number): void {
        container.dispatchEvent(
            new window.PointerEvent(type, {
                clientX: x,
                clientY: y,
                pointerId: 1,
                pointerType: 'mouse',
                bubbles: true,
            }),
        );
    }

    /** A trendline from (300,250) to (500,350), drawn with the mouse. */
    function drawTrendline(): string {
        chart.drawings().activate('trendline');
        mouse('pointerdown', 300, 250);
        mouse('pointermove', 500, 350);
        mouse('pointerup', 500, 350);
        chart.drawings().select(null);
        return chart.drawings().all()[0]!.id;
    }

    beforeEach(() => {
        vi.useFakeTimers();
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

    afterEach(() => {
        chart.destroy();
        vi.useRealTimers();
    });

    it("keeps the browser's own touch gestures off the chart", () => {
        expect(container.style.touchAction).toBe('none');
    });

    it("opens the drawing's menu when a finger is held on it", () => {
        const id = drawTrendline();
        const menus = vi.fn();
        chart.subscribeContextMenu(menus);

        finger('pointerdown', 400, 300);
        vi.advanceTimersByTime(LONG_PRESS_MS);

        expect(menus).toHaveBeenCalledWith(
            expect.objectContaining({ drawingId: id, region: 'plot' }),
        );
        expect(chart.drawings().selectedId()).toBe(id);
    });

    it('leaves a drawing where it was when a held finger opened its menu', () => {
        drawTrendline();
        const before = chart.drawings().all()[0]!.anchors;

        finger('pointerdown', 400, 300);
        finger('pointermove', 403, 302);
        vi.advanceTimersByTime(LONG_PRESS_MS);
        finger('pointermove', 450, 330);
        finger('pointerup', 450, 330);

        expect(chart.drawings().all()[0]!.anchors).toEqual(before);
    });

    it('a finger already down when interaction turns off cannot grab the drawing', () => {
        drawTrendline();
        const before = chart.drawings().all()[0]!;

        // Ấn khi ô còn sửa được; ô bị khoá trước khi ngón tay đi quá ngưỡng.
        finger('pointerdown', 400, 300);
        chart.drawings().setInteractive(false);
        finger('pointermove', 450, 330);
        finger('pointermove', 480, 360);
        finger('pointerup', 480, 360);

        expect(chart.drawings().all()).toEqual([before]);
    });

    it('holds on empty chart for a crosshair, and pins it on release', () => {
        const pins = vi.fn();
        chart.subscribeCrosshairPin(pins);

        finger('pointerdown', 400, 200);
        vi.advanceTimersByTime(LONG_PRESS_MS);
        finger('pointerup', 400, 200);

        expect(pins).toHaveBeenLastCalledWith(expect.objectContaining({ x: 400, y: 200 }));
    });

    it('reaches a line from a fingertip away, where a mouse would miss', () => {
        const id = drawTrendline();
        // 18px below the line, measured straight down: ~16px from it.
        mouse('pointerdown', 400, 318);
        mouse('pointerup', 400, 318);
        expect(chart.drawings().selectedId()).toBeNull();

        finger('pointerdown', 400, 318);
        finger('pointerup', 400, 318);
        expect(chart.drawings().selectedId()).toBe(id);
    });

    it('drags an end handle from 15px off it with a finger', () => {
        const id = drawTrendline();
        chart.drawings().select(id);
        const before = chart.drawings().get(id)!.anchors;

        finger('pointerdown', 515, 350);
        finger('pointermove', 560, 380);
        finger('pointerup', 560, 380);

        const after = chart.drawings().get(id)!.anchors;
        expect(after[0]).toEqual(before[0]);
        expect(after[1]).not.toEqual(before[1]);
    });

    describe('pane dividers', () => {
        beforeEach(() => {
            chart.addVolumePane();
            raf.tick();
        });

        const dividerY = (): number => chart.paneRect('volume').y;

        it('are grabbed from 10px away with a finger', () => {
            const before = chart.paneRect('volume').height;
            const y = dividerY() + 10;
            finger('pointerdown', 400, y);
            finger('pointermove', 400, y - 60);
            finger('pointerup', 400, y - 60);
            expect(chart.paneRect('volume').height).toBeCloseTo(before + 60, 0);
        });

        it('are not grabbed from 10px away with a mouse', () => {
            const before = chart.paneRect('volume').height;
            const y = dividerY() + 10;
            mouse('pointerdown', 400, y);
            mouse('pointermove', 400, y - 60);
            mouse('pointerup', 400, y - 60);
            expect(chart.paneRect('volume').height).toBe(before);
        });

        it('get a grip once a finger has touched the chart', () => {
            const recording = createRecordingContext();
            const touched = createChart(container, {
                requestFrame: raf.request,
                cancelFrame: raf.cancel,
                contextFactory: () => recording.ctx,
                width: WIDTH,
                height: HEIGHT,
                coarsePointer: true,
            });
            touched.addCandlestickSeries().setData(makeBars(50));
            touched.addVolumePane();
            raf.tick();
            expect(recording.callsTo('fillRect').some((call) => call.args[2] === 28)).toBe(true);
            touched.destroy();
        });
    });
});
