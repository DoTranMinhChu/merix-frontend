import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DrawingStore } from '../src/drawings/store.js';
import { CommandStack } from '../src/drawings/commands.js';
import { DrawingTools } from '../src/drawings/tools.js';
import { TOUCH_TOLERANCE } from '../src/drawings/hit-test.js';
import type { DrawingProjection } from '../src/drawings/projection.js';
import type { Rect } from '../src/types.js';

const RECT: Rect = { x: 0, y: 0, width: 800, height: 400 };

const projection: DrawingProjection = {
    timeToX: (time) => RECT.x + time,
    priceToY: (price) => RECT.y + price,
    xToTime: (x) => x - RECT.x,
    yToPrice: (y) => y - RECT.y,
    // These fixtures use linear time, so one bar is one step of it.
    timeToIndex: (time: number) => time / 1_000,
};

describe('CommandStack', () => {
    let stack: CommandStack;
    let log: string[];

    function command(label: string) {
        return {
            label,
            do: () => log.push(`do:${label}`),
            undo: () => log.push(`undo:${label}`),
        };
    }

    beforeEach(() => {
        stack = new CommandStack();
        log = [];
    });

    it('runs a command when it is executed', () => {
        stack.execute(command('a'));
        expect(log).toEqual(['do:a']);
    });

    it('undo runs the inverse', () => {
        stack.execute(command('a'));
        expect(stack.undo()).toBe(true);
        expect(log).toEqual(['do:a', 'undo:a']);
    });

    it('redo runs it again', () => {
        stack.execute(command('a'));
        stack.undo();
        expect(stack.redo()).toBe(true);
        expect(log).toEqual(['do:a', 'undo:a', 'do:a']);
    });

    it('undo with nothing to undo reports false', () => {
        expect(stack.undo()).toBe(false);
        expect(stack.canUndo()).toBe(false);
    });

    it('redo with nothing to redo reports false', () => {
        expect(stack.redo()).toBe(false);
        expect(stack.canRedo()).toBe(false);
    });

    it('a new action after undo discards the redo branch', () => {
        stack.execute(command('a'));
        stack.undo();
        stack.execute(command('b'));
        expect(stack.canRedo()).toBe(false);
        expect(stack.redo()).toBe(false);
    });

    it('undoes several actions in reverse order', () => {
        stack.execute(command('a'));
        stack.execute(command('b'));
        stack.undo();
        stack.undo();
        expect(log).toEqual(['do:a', 'do:b', 'undo:b', 'undo:a']);
    });

    it('is bounded, dropping the oldest entries', () => {
        const small = new CommandStack(2);
        small.execute(command('a'));
        small.execute(command('b'));
        small.execute(command('c'));

        expect(small.undo()).toBe(true); // c
        expect(small.undo()).toBe(true); // b
        expect(small.undo()).toBe(false); // a was dropped
    });

    it('clear forgets both directions', () => {
        stack.execute(command('a'));
        stack.undo();
        stack.clear();
        expect(stack.canUndo()).toBe(false);
        expect(stack.canRedo()).toBe(false);
    });

    it('notifies subscribers when the stack changes', () => {
        const listener = vi.fn();
        stack.onChange(listener);
        stack.execute(command('a'));
        stack.undo();
        stack.redo();
        expect(listener).toHaveBeenCalledTimes(3);
    });
});

describe('DrawingTools', () => {
    let store: DrawingStore;
    let stack: CommandStack;
    let tools: DrawingTools;

    beforeEach(() => {
        store = new DrawingStore();
        stack = new CommandStack();
        tools = new DrawingTools({ store, commands: stack, projection: () => projection });
    });

    describe('creating with a one-anchor tool', () => {
        it('creates on a single click', () => {
            tools.activate('horizontal');
            tools.pointerDown({ x: 100, y: 200 });
            tools.pointerUp({ x: 100, y: 200 });

            expect(store.all()).toHaveLength(1);
            expect(store.all()[0]!.kind).toBe('horizontal');
        });

        it('anchors it in data coordinates', () => {
            tools.activate('horizontal');
            tools.pointerDown({ x: 100, y: 200 });
            tools.pointerUp({ x: 100, y: 200 });

            expect(store.all()[0]!.anchors[0]).toEqual({ time: 100, price: 200 });
        });

        it('returns to the cursor once the drawing is made', () => {
            tools.activate('horizontal');
            tools.pointerDown({ x: 100, y: 200 });
            tools.pointerUp({ x: 100, y: 200 });
            expect(tools.active()).toBeNull();
        });

        it('selects what it just created', () => {
            tools.activate('horizontal');
            tools.pointerDown({ x: 100, y: 200 });
            tools.pointerUp({ x: 100, y: 200 });
            expect(store.selectedId()).toBe(store.all()[0]!.id);
        });
    });

    describe('creating with a two-anchor tool', () => {
        it('creates by press, drag and release', () => {
            tools.activate('trendline');
            tools.pointerDown({ x: 100, y: 100 });
            tools.pointerMove({ x: 300, y: 250 });
            tools.pointerUp({ x: 300, y: 250 });

            const drawing = store.all()[0]!;
            expect(drawing.kind).toBe('trendline');
            expect(drawing.anchors).toEqual([
                { time: 100, price: 100 },
                { time: 300, price: 250 },
            ]);
        });

        it('creates by two separate clicks', () => {
            tools.activate('trendline');
            tools.pointerDown({ x: 100, y: 100 });
            tools.pointerUp({ x: 100, y: 100 }); // no drag: waits for a second point
            expect(store.all()).toHaveLength(0);

            tools.pointerDown({ x: 300, y: 250 });
            tools.pointerUp({ x: 300, y: 250 });
            expect(store.all()).toHaveLength(1);
        });

        it('offers a preview while the second point is being chosen', () => {
            tools.activate('trendline');
            tools.pointerDown({ x: 100, y: 100 });
            tools.pointerMove({ x: 200, y: 180 });

            expect(tools.preview()).toEqual({
                kind: 'trendline',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 200, price: 180 },
                ],
            });
        });

        it('has no preview before the first point', () => {
            tools.activate('trendline');
            expect(tools.preview()).toBeNull();
        });
    });

    describe('cancelling', () => {
        it('cancel abandons an in-progress drawing without creating one', () => {
            tools.activate('trendline');
            tools.pointerDown({ x: 100, y: 100 });
            tools.pointerMove({ x: 200, y: 180 });
            tools.cancel();

            expect(store.all()).toHaveLength(0);
            expect(tools.preview()).toBeNull();
            expect(tools.active()).toBeNull();
        });

        it('cancel with no tool active is harmless', () => {
            expect(() => tools.cancel()).not.toThrow();
        });

        it('cancel mid-drag puts the drawing back where it was', () => {
            const line = store.add({
                kind: 'trendline',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 300, price: 300 },
                ],
            });
            tools.pointerDown({ x: 200, y: 200 });
            tools.pointerMove({ x: 260, y: 240 });
            tools.cancel();

            expect(store.get(line.id)?.anchors).toEqual(line.anchors);
        });

        it('abortGesture drops a half-made shape but keeps the tool armed', () => {
            // A second finger landing mid-draw is a pinch, not the end of drawing.
            tools.activate('trendline');
            tools.pointerDown({ x: 100, y: 100 });
            tools.pointerUp({ x: 100, y: 100 });
            tools.pointerMove({ x: 200, y: 180 });
            tools.abortGesture();

            expect(store.all()).toHaveLength(0);
            expect(tools.preview()).toBeNull();
            expect(tools.active()).toBe('trendline');
            // And the next tap starts a fresh shape rather than finishing the old one.
            tools.pointerDown({ x: 300, y: 300 });
            tools.pointerUp({ x: 300, y: 300 });
            expect(store.all()).toHaveLength(0);
        });

        it('abortGesture mid-drag puts the drawing back', () => {
            const line = store.add({
                kind: 'horizontal',
                anchors: [{ time: 100, price: 100 }],
            });
            tools.pointerDown({ x: 400, y: 100 });
            tools.pointerMove({ x: 400, y: 160 });
            tools.abortGesture();

            expect(store.get(line.id)?.anchors).toEqual(line.anchors);
            expect(stack.canUndo()).toBe(false);
        });
    });

    describe('the click slop', () => {
        const fingerTools = (): DrawingTools =>
            new DrawingTools({
                store,
                commands: stack,
                projection: () => projection,
                tolerance: () => TOUCH_TOLERANCE,
            });

        it('a press on a drawing that wobbles less than the slop selects without moving it', () => {
            const line = store.add({ kind: 'horizontal', anchors: [{ time: 100, price: 100 }] });
            tools.pointerDown({ x: 400, y: 100 });
            tools.pointerMove({ x: 401, y: 101 });
            tools.pointerUp({ x: 402, y: 101 });

            expect(store.get(line.id)?.anchors).toEqual(line.anchors);
            expect(store.selectedId()).toBe(line.id);
            expect(stack.canUndo()).toBe(false);
        });

        it('gives a finger a wider slop: a 5px wobbly tap moves nothing', () => {
            const line = store.add({ kind: 'horizontal', anchors: [{ time: 100, price: 100 }] });
            const finger = fingerTools();
            finger.pointerDown({ x: 400, y: 100 });
            finger.pointerMove({ x: 402, y: 102 });
            finger.pointerMove({ x: 404, y: 103 });
            finger.pointerUp({ x: 404, y: 103 });

            expect(store.get(line.id)?.anchors).toEqual(line.anchors);
            expect(stack.canUndo()).toBe(false);
        });

        it('moves the drawing once the press travels past the slop', () => {
            const line = store.add({ kind: 'horizontal', anchors: [{ time: 100, price: 100 }] });
            const finger = fingerTools();
            finger.pointerDown({ x: 400, y: 100 });
            finger.pointerMove({ x: 400, y: 140 });
            finger.pointerUp({ x: 400, y: 140 });

            expect(store.get(line.id)?.anchors[0]?.price).toBe(140);
            expect(stack.canUndo()).toBe(true);
        });

        it("with a tool armed, a finger's 5px wobble is a tap that places a point", () => {
            const finger = fingerTools();
            finger.activate('trendline');
            finger.pointerDown({ x: 100, y: 100 });
            finger.pointerMove({ x: 103, y: 102 });
            finger.pointerUp({ x: 104, y: 102 });

            expect(store.all()).toHaveLength(0);
            // The second tap is what finishes it.
            finger.pointerDown({ x: 300, y: 200 });
            finger.pointerUp({ x: 300, y: 200 });
            expect(store.all()).toHaveLength(1);
        });
    });

    describe('switching tools', () => {
        it('activating another tool abandons the one in progress', () => {
            tools.activate('trendline');
            tools.pointerDown({ x: 100, y: 100 });
            tools.activate('horizontal');
            expect(tools.preview()).toBeNull();
            expect(store.all()).toHaveLength(0);
        });
    });

    describe('editing with the cursor', () => {
        beforeEach(() => {
            tools.activate('trendline');
            tools.pointerDown({ x: 100, y: 100 });
            tools.pointerUp({ x: 300, y: 300 });
            store.select(store.all()[0]!.id);
        });

        it('clicking a drawing selects it', () => {
            store.select(null);
            tools.pointerDown({ x: 200, y: 200 });
            tools.pointerUp({ x: 200, y: 200 });
            expect(store.selectedId()).toBe(store.all()[0]!.id);
        });

        it('clicking empty space clears the selection', () => {
            tools.pointerDown({ x: 700, y: 50 });
            tools.pointerUp({ x: 700, y: 50 });
            expect(store.selectedId()).toBeNull();
        });

        it('dragging a handle moves one anchor, not the whole drawing', () => {
            tools.pointerDown({ x: 100, y: 100 }); // on the first handle
            tools.pointerMove({ x: 150, y: 120 });
            tools.pointerUp({ x: 150, y: 120 });

            expect(store.all()[0]!.anchors).toEqual([
                { time: 150, price: 120 },
                { time: 300, price: 300 },
            ]);
        });

        it('dragging the body moves every anchor by the same delta', () => {
            tools.pointerDown({ x: 200, y: 200 }); // on the segment, away from handles
            tools.pointerMove({ x: 220, y: 230 });
            tools.pointerUp({ x: 220, y: 230 });

            expect(store.all()[0]!.anchors).toEqual([
                { time: 120, price: 130 },
                { time: 320, price: 330 },
            ]);
        });

        it('does not move a locked drawing', () => {
            const drawing = store.all()[0]!;
            store.update(drawing.id, { locked: true });

            tools.pointerDown({ x: 200, y: 200 });
            tools.pointerMove({ x: 300, y: 300 });
            tools.pointerUp({ x: 300, y: 300 });

            expect(store.get(drawing.id)!.anchors).toEqual(drawing.anchors);
        });

        it('records a whole drag as one undoable action', () => {
            tools.pointerDown({ x: 200, y: 200 });
            tools.pointerMove({ x: 210, y: 210 });
            tools.pointerMove({ x: 220, y: 230 });
            tools.pointerUp({ x: 220, y: 230 });

            stack.undo();
            expect(store.all()[0]!.anchors).toEqual([
                { time: 100, price: 100 },
                { time: 300, price: 300 },
            ]);
        });

        it('a drag that moved nothing records no action', () => {
            const before = stack.canUndo();
            tools.pointerDown({ x: 200, y: 200 });
            tools.pointerUp({ x: 200, y: 200 });
            expect(stack.canUndo()).toBe(before);
        });
    });

    describe('undo and redo', () => {
        it('undo removes a created drawing', () => {
            tools.activate('horizontal');
            tools.pointerDown({ x: 100, y: 200 });
            tools.pointerUp({ x: 100, y: 200 });

            stack.undo();
            expect(store.all()).toHaveLength(0);
        });

        it('redo restores it with the same id', () => {
            tools.activate('horizontal');
            tools.pointerDown({ x: 100, y: 200 });
            tools.pointerUp({ x: 100, y: 200 });
            const id = store.all()[0]!.id;

            stack.undo();
            stack.redo();
            expect(store.all()[0]!.id).toBe(id);
        });

        it('undo restores the selection that a delete cleared', () => {
            tools.activate('horizontal');
            tools.pointerDown({ x: 100, y: 200 });
            tools.pointerUp({ x: 100, y: 200 });
            const id = store.selectedId()!;

            tools.deleteSelected();
            expect(store.selectedId()).toBeNull();

            stack.undo();
            expect(store.all()).toHaveLength(1);
            expect(store.selectedId()).toBe(id);
        });

        it('deleteSelected with nothing selected is harmless', () => {
            store.select(null);
            expect(() => tools.deleteSelected()).not.toThrow();
            expect(stack.canUndo()).toBe(false);
        });

        it('deleteSelected refuses a locked drawing', () => {
            tools.activate('horizontal');
            tools.pointerDown({ x: 100, y: 200 });
            tools.pointerUp({ x: 100, y: 200 });
            store.update(store.selectedId()!, { locked: true });

            tools.deleteSelected();
            expect(store.all()).toHaveLength(1);
        });
    });

    // A path takes however many points the analyst drew; it does not commit
    // as soon as the minimum anchor count is reached.
    describe('creating with a variable-anchor tool (path)', () => {
        it('keeps accepting points past the floor', () => {
            tools.activate('path');
            tools.pointerDown({ x: 0, y: 0 });
            tools.pointerUp({ x: 0, y: 0 });
            tools.pointerDown({ x: 100, y: 50 });
            tools.pointerUp({ x: 100, y: 50 });
            // A third point is where a fixed two-anchor tool would already have
            // committed and have nothing left to add to.
            tools.pointerDown({ x: 200, y: 20 });
            tools.pointerUp({ x: 200, y: 20 });

            expect(store.all()).toHaveLength(0);
            // Three committed, plus the trailing live point every click-by-click
            // preview carries until the next move repositions it — the same shape
            // the three-anchor tools' own preview test already relies on.
            expect(tools.preview()?.anchors).toHaveLength(4);
        });

        it('finishes on Enter, with everything placed so far', () => {
            tools.activate('path');
            tools.pointerDown({ x: 0, y: 0 });
            tools.pointerUp({ x: 0, y: 0 });
            tools.pointerDown({ x: 100, y: 50 });
            tools.pointerUp({ x: 100, y: 50 });
            tools.pointerDown({ x: 200, y: 20 });
            tools.pointerUp({ x: 200, y: 20 });

            expect(tools.finishCreate()).toBe(true);

            expect(store.all()).toHaveLength(1);
            expect(store.all()[0]!.anchors).toHaveLength(3);
            expect(tools.active()).toBeNull();
        });

        it('refuses to finish before the floor is reached', () => {
            tools.activate('path');
            tools.pointerDown({ x: 0, y: 0 });
            tools.pointerUp({ x: 0, y: 0 });

            // Says so, for a Done button to answer (review M-3).
            expect(tools.finishCreate()).toBe(false);

            // One point is not a path; nothing should have committed, and the
            // tool should still be waiting for the second.
            expect(store.all()).toHaveLength(0);
            expect(tools.active()).toBe('path');
        });

        it('does nothing when nothing is being drawn', () => {
            expect(() => tools.finishCreate()).not.toThrow();
            expect(store.all()).toHaveLength(0);
        });

        it('stays unaffected for a fixed-anchor tool', () => {
            // finishCreate is a path-only idea; a trendline mid-drag has nothing
            // for it to do.
            tools.activate('trendline');
            tools.pointerDown({ x: 0, y: 0 });
            tools.pointerUp({ x: 0, y: 0 });

            tools.finishCreate();
            expect(store.all()).toHaveLength(0);
            expect(tools.active()).toBe('trendline');
        });
    });

    // Press, drag, release: the stroke is the gesture, not a sequence of
    // clicks, but it stores as the same connected-polyline shape as a path.
    describe('creating with the freehand tool', () => {
        it('samples points as the pointer moves, not only at the ends', () => {
            tools.activate('freehand');
            tools.pointerDown({ x: 0, y: 0 });
            tools.pointerMove({ x: 20, y: 5 });
            tools.pointerMove({ x: 40, y: -3 });
            tools.pointerUp({ x: 60, y: 10 });

            const drawing = store.all()[0]!;
            expect(drawing.kind).toBe('freehand');
            expect(drawing.anchors.length).toBeGreaterThan(2);
        });

        it('commits on release, with no Enter needed', () => {
            tools.activate('freehand');
            tools.pointerDown({ x: 0, y: 0 });
            tools.pointerMove({ x: 50, y: 50 });
            tools.pointerUp({ x: 50, y: 50 });

            expect(store.all()).toHaveLength(1);
            expect(tools.active()).toBeNull();
        });

        it('ignores a tap with no movement, rather than storing a one-point stroke', () => {
            tools.activate('freehand');
            tools.pointerDown({ x: 10, y: 10 });
            tools.pointerUp({ x: 10, y: 10 });

            expect(store.all()).toHaveLength(0);
            // Armed still: an accidental tap is not a reason to send the reader
            // back to the rail to reselect the tool.
            expect(tools.active()).toBe('freehand');
        });

        it('does not resample a point on top of the last one', () => {
            // A pointermove that has not actually travelled is not a new point on
            // the brush stroke; storing one anyway bloats every stroke with
            // duplicates and teaches hit-testing nothing new.
            tools.activate('freehand');
            tools.pointerDown({ x: 0, y: 0 });
            tools.pointerMove({ x: 0, y: 0 });
            tools.pointerMove({ x: 0, y: 0 });
            tools.pointerUp({ x: 80, y: 0 });

            const drawing = store.all()[0]!;
            expect(drawing.anchors).toEqual([
                { time: 0, price: 0 },
                { time: 80, price: 0 },
            ]);
        });
    });
});

describe('tools needing three anchors', () => {
    let store: DrawingStore;
    let stack: CommandStack;
    let tools: DrawingTools;

    beforeEach(() => {
        store = new DrawingStore();
        stack = new CommandStack();
        tools = new DrawingTools({ store, commands: stack, projection: () => projection });
    });

    it('does not commit after only two anchors', () => {
        tools.activate('parallelChannel');
        tools.pointerDown({ x: 100, y: 100 });
        tools.pointerMove({ x: 300, y: 200 });
        tools.pointerUp({ x: 300, y: 200 });

        expect(store.all()).toHaveLength(0);
        expect(tools.active()).toBe('parallelChannel');
    });

    it('completes on the third click after a drag', () => {
        tools.activate('parallelChannel');
        tools.pointerDown({ x: 100, y: 100 });
        tools.pointerMove({ x: 300, y: 200 });
        tools.pointerUp({ x: 300, y: 200 });

        tools.pointerDown({ x: 300, y: 300 });
        tools.pointerUp({ x: 300, y: 300 });

        expect(store.all()).toHaveLength(1);
        expect(store.all()[0]!.anchors).toHaveLength(3);
    });

    it('completes from three separate clicks', () => {
        tools.activate('fibExtension');
        for (const point of [
            { x: 100, y: 100 },
            { x: 200, y: 160 },
            { x: 300, y: 120 },
        ]) {
            tools.pointerDown(point);
            tools.pointerUp(point);
        }

        expect(store.all()).toHaveLength(1);
        expect(store.all()[0]!.anchors).toHaveLength(3);
    });

    it('previews the partial shape while the third anchor is being chosen', () => {
        tools.activate('parallelChannel');
        tools.pointerDown({ x: 100, y: 100 });
        tools.pointerUp({ x: 100, y: 100 });
        tools.pointerDown({ x: 300, y: 200 });
        tools.pointerUp({ x: 300, y: 200 });
        tools.pointerMove({ x: 300, y: 260 });

        expect(tools.preview()?.anchors).toHaveLength(3);
    });

    it('cancel abandons a part-built shape', () => {
        tools.activate('parallelChannel');
        tools.pointerDown({ x: 100, y: 100 });
        tools.pointerUp({ x: 100, y: 100 });
        tools.pointerDown({ x: 300, y: 200 });
        tools.pointerUp({ x: 300, y: 200 });
        tools.cancel();

        expect(store.all()).toHaveLength(0);
        expect(tools.preview()).toBeNull();
    });
});

// WP-11: finishing a path by touch, Shift constraint, Ctrl-drag clone, the
// scope a new drawing is made with, and where a finger is placing a point.
describe('drawing input (WP-11)', () => {
    let store: DrawingStore;
    let stack: CommandStack;
    let tools: DrawingTools;

    beforeEach(() => {
        store = new DrawingStore();
        stack = new CommandStack();
        tools = new DrawingTools({ store, commands: stack, projection: () => projection });
    });

    function tap(x: number, y: number): void {
        tools.pointerDown({ x, y });
        tools.pointerUp({ x, y });
    }

    describe('finishing a path', () => {
        it('a press on the last point finishes it, as a double-click or double-tap does', () => {
            tools.activate('path');
            tap(0, 0);
            tap(100, 50);
            tap(200, 20);
            // The second click of a double-click lands on the point the first placed.
            tap(200, 20);

            expect(store.all()).toHaveLength(1);
            expect(store.all()[0]!.anchors).toEqual([
                { time: 0, price: 0 },
                { time: 100, price: 50 },
                { time: 200, price: 20 },
            ]);
            expect(tools.active()).toBeNull();
        });

        it('a finger a little off the last point still finishes it', () => {
            const finger = new DrawingTools({
                store,
                commands: stack,
                projection: () => projection,
                tolerance: () => TOUCH_TOLERANCE,
            });
            finger.activate('path');
            for (const [x, y] of [
                [0, 0],
                [100, 50],
                [200, 20],
                [212, 28],
            ] as const) {
                finger.pointerDown({ x, y });
                finger.pointerUp({ x, y });
            }

            expect(store.all()).toHaveLength(1);
            expect(store.all()[0]!.anchors).toHaveLength(3);
        });

        it('a second press on the only point neither finishes nor doubles it', () => {
            tools.activate('path');
            tap(50, 50);
            tap(50, 50);

            expect(store.all()).toHaveLength(0);
            tap(150, 80);
            tools.finishCreate();
            expect(store.all()[0]!.anchors).toEqual([
                { time: 50, price: 50 },
                { time: 150, price: 80 },
            ]);
        });

        it('a fixed-count tool is not finished early by a press on its last point', () => {
            tools.activate('parallelChannel');
            tap(100, 100);
            tap(300, 200);
            tap(300, 200);
            // The press was the third point, as it always was.
            expect(store.all()).toHaveLength(1);
            expect(store.all()[0]!.anchors).toHaveLength(3);
        });
    });

    describe('Shift constrains the angle', () => {
        it('snaps a drag at about 40 degrees to exactly 45', () => {
            tools.activate('trendline');
            tools.pointerDown({ x: 100, y: 300, shift: true });
            tools.pointerMove({ x: 300, y: 135, shift: true });
            tools.pointerUp({ x: 300, y: 135, shift: true });

            const [a, b] = store.all()[0]!.anchors;
            expect(Math.abs(b!.time - a!.time)).toBe(200);
            expect(Math.abs(b!.price - a!.price)).toBe(200);
            expect(b!.price).toBeLessThan(a!.price);
        });

        it('snaps a shallow drag flat and a steep one upright', () => {
            tools.activate('trendline');
            tools.pointerDown({ x: 100, y: 200, shift: true });
            tools.pointerUp({ x: 300, y: 230, shift: true });
            expect(store.all()[0]!.anchors[1]).toEqual({ time: 300, price: 200 });

            tools.activate('trendline');
            tools.pointerDown({ x: 100, y: 100, shift: true });
            tools.pointerUp({ x: 120, y: 300, shift: true });
            expect(store.all()[1]!.anchors[1]).toEqual({ time: 100, price: 300 });
        });

        it('constrains the preview while the shape is dragged out', () => {
            tools.activate('trendline');
            tools.pointerDown({ x: 100, y: 300, shift: true });
            tools.pointerMove({ x: 300, y: 135, shift: true });
            expect(tools.preview()?.anchors[1]).toEqual({ time: 300, price: 100 });
        });

        it('constrains a handle against the other end when it is dragged', () => {
            store.add({
                kind: 'trendline',
                anchors: [
                    { time: 100, price: 300 },
                    { time: 300, price: 300 },
                ],
            });
            tools.pointerDown({ x: 300, y: 300 });
            tools.pointerMove({ x: 110, y: 120, shift: true });
            tools.pointerUp({ x: 110, y: 120, shift: true });

            expect(store.all()[0]!.anchors[1]).toEqual({ time: 100, price: 120 });
        });

        it('without Shift the point lands where the pointer is', () => {
            tools.activate('trendline');
            tools.pointerDown({ x: 100, y: 300 });
            tools.pointerUp({ x: 300, y: 135 });
            expect(store.all()[0]!.anchors[1]).toEqual({ time: 300, price: 135 });
        });
    });

    describe('Ctrl-drag clones', () => {
        beforeEach(() => {
            store.add({
                kind: 'trendline',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 300, price: 300 },
                ],
                style: { color: '#EF4444' },
            });
        });

        it('leaves the original where it was and drops a copy where the drag ends', () => {
            const original = store.all()[0]!;
            tools.pointerDown({ x: 200, y: 200, ctrl: true });
            tools.pointerMove({ x: 250, y: 220, ctrl: true });
            tools.pointerUp({ x: 250, y: 220, ctrl: true });

            expect(store.all()).toHaveLength(2);
            expect(store.get(original.id)!.anchors).toEqual(original.anchors);
            const copy = store.all()[1]!;
            expect(copy.id).not.toBe(original.id);
            expect(copy.anchors).toEqual([
                { time: 150, price: 120 },
                { time: 350, price: 320 },
            ]);
            expect(copy.style.color).toBe('#EF4444');
            expect(store.selectedId()).toBe(copy.id);
        });

        it('is one undoable step that removes only the copy', () => {
            const original = store.all()[0]!;
            tools.pointerDown({ x: 200, y: 200, ctrl: true });
            tools.pointerMove({ x: 220, y: 210, ctrl: true });
            tools.pointerMove({ x: 250, y: 220, ctrl: true });
            tools.pointerUp({ x: 250, y: 220, ctrl: true });
            const copy = store.all()[1]!;

            stack.undo();
            expect(store.all().map((d) => d.id)).toEqual([original.id]);
            expect(stack.canUndo()).toBe(false);

            stack.redo();
            expect(store.all()).toHaveLength(2);
            expect(store.get(copy.id)!.anchors).toEqual(copy.anchors);
        });

        it('a ctrl-click that does not travel makes no copy', () => {
            tools.pointerDown({ x: 200, y: 200, ctrl: true });
            tools.pointerUp({ x: 200, y: 200, ctrl: true });
            expect(store.all()).toHaveLength(1);
            expect(stack.canUndo()).toBe(false);
        });

        it('an aborted clone leaves nothing behind', () => {
            tools.pointerDown({ x: 200, y: 200, ctrl: true });
            tools.pointerMove({ x: 250, y: 220, ctrl: true });
            tools.abortGesture();
            expect(store.all()).toHaveLength(1);
            expect(stack.canUndo()).toBe(false);
        });

        it('keeps the scope of what it copies', () => {
            const original = store.all()[0]!;
            store.update(original.id, { symbols: ['VN30'], timeframes: ['1D'] });
            tools.pointerDown({ x: 200, y: 200, ctrl: true });
            tools.pointerUp({ x: 260, y: 200, ctrl: true });
            expect(store.all()[1]!.symbols).toEqual(['VN30']);
            expect(store.all()[1]!.timeframes).toEqual(['1D']);
        });
    });

    describe('scope', () => {
        it('makes a new drawing with the scope the chart asks for', () => {
            const scoped = new DrawingTools({
                store,
                commands: stack,
                projection: () => projection,
                scope: () => ({ symbols: ['VN30'] }),
            });
            scoped.activate('horizontal');
            scoped.pointerDown({ x: 100, y: 100 });
            scoped.pointerUp({ x: 100, y: 100 });
            expect(store.all()[0]!.symbols).toEqual(['VN30']);
        });

        it('hit-tests only the drawings the chart says are on it', () => {
            const hidden = store.add({ kind: 'horizontal', anchors: [{ time: 0, price: 100 }] });
            const scoped = new DrawingTools({
                store,
                commands: stack,
                projection: () => projection,
                drawings: () => store.all().filter((drawing) => drawing.id !== hidden.id),
            });
            scoped.pointerDown({ x: 300, y: 100 });
            scoped.pointerMove({ x: 300, y: 150 });
            scoped.pointerUp({ x: 300, y: 150 });
            expect(store.get(hidden.id)!.anchors[0]!.price).toBe(100);
            expect(store.selectedId()).toBeNull();
        });
    });

    describe('where a point is being placed', () => {
        it('follows the point a drag is creating, and is gone on release', () => {
            tools.activate('trendline');
            expect(tools.placement()).toBeNull();
            tools.pointerDown({ x: 100, y: 100 });
            tools.pointerMove({ x: 220, y: 140 });
            expect(tools.placement()).toEqual({ x: 220, y: 140, time: 220, price: 140 });
            tools.pointerUp({ x: 220, y: 140 });
            expect(tools.placement()).toBeNull();
        });

        it('follows a handle being dragged', () => {
            store.add({
                kind: 'trendline',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 300, price: 300 },
                ],
            });
            tools.pointerDown({ x: 300, y: 300 });
            tools.pointerMove({ x: 320, y: 280 });
            expect(tools.placement()).toEqual({ x: 320, y: 280, time: 320, price: 280 });
            tools.pointerUp({ x: 320, y: 280 });
            expect(tools.placement()).toBeNull();
        });

        it('is null while a whole drawing is moved', () => {
            store.add({
                kind: 'trendline',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 300, price: 300 },
                ],
            });
            tools.pointerDown({ x: 200, y: 200 });
            tools.pointerMove({ x: 230, y: 220 });
            expect(tools.placement()).toBeNull();
        });
    });
});
