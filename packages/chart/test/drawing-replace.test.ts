// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { createChart, DRAWING_KINDS } from '../src/index.js';
import type { ChartOptions, IChart, IDrawings } from '../src/core/chart.js';
import { isDrawingKind } from '../src/drawings/store.js';
import type { Drawing, DrawingKind } from '../src/drawings/types.js';
import { createFakeRaf, createRecordingContext } from './helpers/recording-context.js';
import { FIRST_BAR_TIME, ONE_DAY_MS, makeBars } from './helpers/fixtures.js';

function shape(id: string, extra: Partial<Drawing> = {}): Drawing {
    return {
        id,
        kind: 'trendline',
        anchors: [
            { time: FIRST_BAR_TIME + 10 * ONE_DAY_MS, price: 100 },
            { time: FIRST_BAR_TIME + 30 * ONE_DAY_MS, price: 105 },
        ],
        style: {
            color: '#60A5FA',
            lineWidth: 1.5,
            lineStyle: 'solid',
            opacity: 1,
            fill: true,
            fontSize: 12,
        },
        locked: false,
        visible: true,
        ...extra,
    };
}

describe('replaceAll and group ids', () => {
    let container: HTMLElement;
    let chart: IChart;
    let drawings: IDrawings;

    function make(options: Partial<ChartOptions> = {}): void {
        container = document.createElement('div');
        document.body.append(container);
        const raf = createFakeRaf();
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => createRecordingContext().ctx,
            width: 1000,
            height: 600,
            ...options,
        });
        chart.addCandlestickSeries().setData(makeBars(200));
        raf.tick();
        drawings = chart.drawings();
    }

    function pointer(type: string, x: number, y: number, ctrlKey = false): void {
        container.dispatchEvent(
            new window.PointerEvent(type, { clientX: x, clientY: y, bubbles: true, ctrlKey }),
        );
    }

    /** Vẽ một đường xu hướng đi qua điểm (300, 250) và trả về nó. */
    function drawLine(): Drawing {
        drawings.activate('trendline');
        pointer('pointerdown', 200, 200);
        pointer('pointermove', 400, 300);
        pointer('pointerup', 400, 300);
        expect(drawings.all()).toHaveLength(1);
        return drawings.all()[0]!;
    }

    beforeEach(() => make());

    it('replaceAll swaps drawings and clears history', () => {
        drawings.paste([shape('x')]);
        expect(drawings.canUndo()).toBe(true);

        const a = shape('a');
        const b = shape('b');
        drawings.replaceAll([a, b]);

        expect(drawings.all()).toEqual([a, b]);
        expect(drawings.canUndo()).toBe(false);
        expect(drawings.canRedo()).toBe(false);
    });

    it('keeps the selection that still exists', () => {
        drawings.replaceAll([shape('a'), shape('b')]);
        drawings.select('a');
        drawings.addToSelection('b');

        drawings.replaceAll([shape('b'), shape('c')]);

        expect(drawings.selectedIds()).toEqual(['b']);
        expect(drawings.selectedId()).toBe('b');
    });

    it('a ctrl-drag on a drawing that went away before the copy is dropped', () => {
        drawLine();
        pointer('pointerdown', 300, 250, true);
        drawings.replaceAll([]);
        expect(() => {
            pointer('pointermove', 360, 290, true);
            pointer('pointerup', 360, 290, true);
        }).not.toThrow();
        expect(drawings.all()).toEqual([]);
        expect(drawings.canUndo()).toBe(false);
    });

    it('undoing a ctrl-drag copy whose source went away does not throw', () => {
        const source = drawLine();
        pointer('pointerdown', 300, 250, true);
        pointer('pointermove', 330, 270, true);
        expect(drawings.all()).toHaveLength(2);
        drawings.replaceAll(drawings.all().filter((drawing) => drawing.id !== source.id));
        pointer('pointerup', 360, 290, true);
        expect(drawings.canUndo()).toBe(true);

        expect(() => drawings.undo()).not.toThrow();
        expect(drawings.all()).toEqual([]);
        expect(drawings.selectedId()).toBeNull();
        expect(drawings.canRedo()).toBe(true);
    });

    it('a drag on a drawing that became locked is dropped', () => {
        const line = drawLine();
        pointer('pointerdown', 300, 250);
        pointer('pointermove', 330, 270);
        const locked = { ...line, locked: true };
        drawings.replaceAll([locked]);
        expect(() => {
            pointer('pointermove', 360, 290);
            pointer('pointerup', 360, 290);
        }).not.toThrow();
        expect(drawings.all()).toEqual([locked]);
        expect(drawings.canUndo()).toBe(false);
    });

    it('a drag on a drawing that went away is dropped', () => {
        drawLine();
        pointer('pointerdown', 300, 250);
        pointer('pointermove', 330, 270);
        drawings.replaceAll([]);
        expect(() => {
            pointer('pointermove', 360, 290);
            pointer('pointerup', 360, 290);
        }).not.toThrow();
        expect(drawings.all()).toEqual([]);
        expect(drawings.canUndo()).toBe(false);
    });

    it('group ids never collide after restore', () => {
        drawings.replaceAll([
            shape('a', { groupId: 'g1' }),
            shape('b', { groupId: 'g1' }),
            shape('c'),
            shape('d'),
        ]);
        drawings.group(['c', 'd']);

        const id = drawings.get('c')!.groupId;
        expect(id).toBeDefined();
        expect(id).not.toBe('g1');
        expect(drawings.get('d')!.groupId).toBe(id);
    });

    it('uses the host group id when given', () => {
        make({ drawingId: () => 'd-xyz', groupId: () => 'g-abc' });
        drawings.replaceAll([shape('a'), shape('b')]);
        drawings.group(['a', 'b']);

        expect(drawings.get('a')!.groupId).toBe('g-abc');
        expect(drawings.get('b')!.groupId).toBe('g-abc');
    });

    it('DRAWING_KINDS lists every kind once', () => {
        expect(DRAWING_KINDS).toHaveLength(64);
        expect(new Set(DRAWING_KINDS).size).toBe(DRAWING_KINDS.length);
        // Host không sửa được danh sách của engine.
        expect(Object.isFrozen(DRAWING_KINDS)).toBe(true);
        expect(() => (DRAWING_KINDS as DrawingKind[]).push('nope' as DrawingKind)).toThrow();
        expect(isDrawingKind('nope')).toBe(false);
    });
});
