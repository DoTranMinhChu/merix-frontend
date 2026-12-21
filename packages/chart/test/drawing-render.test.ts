import { beforeEach, describe, expect, it } from 'vitest';
import { DrawingStore } from '../src/drawings/store.js';
import { drawDrawings } from '../src/drawings/render.js';
import type { DrawingProjection } from '../src/drawings/projection.js';
import { FIB_LEVELS } from '../src/drawings/types.js';
import type { Rect } from '../src/types.js';
import { createRecordingContext, type RecordingContext } from './helpers/recording-context.js';

const RECT: Rect = { x: 0, y: 0, width: 800, height: 400 };

/** time -> x and price -> y one to one, so assertions read as coordinates. */
const projection: DrawingProjection = {
    timeToX: (time) => RECT.x + time,
    priceToY: (price) => RECT.y + price,
    xToTime: (x) => x - RECT.x,
    yToPrice: (y) => y - RECT.y,
    // These fixtures use linear time, so one bar is one step of it.
    timeToIndex: (time: number) => time / 1_000,
};

describe('drawDrawings', () => {
    let recording: RecordingContext;
    let store: DrawingStore;

    function draw(): void {
        drawDrawings(recording.ctx, {
            drawings: store.all(),
            selectedId: store.selectedId(),
            projection,
            rect: RECT,
            locale: 'en',
        });
    }

    function moves(): number[][] {
        return recording.callsTo('moveTo').map((call) => call.args as number[]);
    }

    function lines(): number[][] {
        return recording.callsTo('lineTo').map((call) => call.args as number[]);
    }

    beforeEach(() => {
        recording = createRecordingContext();
        store = new DrawingStore();
    });

    describe('geometry', () => {
        it('maps every anchor through the projection', () => {
            store.add({
                kind: 'trendline',
                anchors: [
                    { time: 100, price: 150 },
                    { time: 300, price: 250 },
                ],
            });
            draw();
            expect(moves()[0]).toEqual([100, 150]);
            expect(lines()[0]).toEqual([300, 250]);
        });

        it('spans a horizontal line the full pane width', () => {
            store.add({ kind: 'horizontal', anchors: [{ time: 100, price: 200 }] });
            draw();
            expect(moves()[0]![0]).toBe(RECT.x);
            expect(lines()[0]![0]).toBe(RECT.x + RECT.width);
        });

        it('spans a vertical line the full pane height', () => {
            store.add({ kind: 'vertical', anchors: [{ time: 250, price: 100 }] });
            draw();
            expect(moves()[0]![1]).toBe(RECT.y);
            expect(lines()[0]![1]).toBe(RECT.y + RECT.height);
        });

        it('stops a trendline at its second anchor', () => {
            store.add({
                kind: 'trendline',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 300, price: 300 },
                ],
            });
            draw();
            expect(lines()[0]).toEqual([300, 300]);
        });

        it('extends a ray past its second anchor to the pane edge', () => {
            store.add({
                kind: 'ray',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 300, price: 300 },
                ],
            });
            draw();
            // Slope 1 from (100,100): the pane floor at y=400 is reached at x=400.
            const end = lines()[0]!;
            expect(end[0]).toBeGreaterThan(300);
            expect(Math.max(end[0]!, end[1]!)).toBeGreaterThanOrEqual(400);
        });
    });

    describe('fibonacci', () => {
        beforeEach(() => {
            store.add({
                kind: 'fib',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 300, price: 300 },
                ],
            });
        });

        it('draws one level line per standard level', () => {
            draw();
            expect(recording.callsTo('moveTo')).toHaveLength(FIB_LEVELS.length);
        });

        it('labels every level', () => {
            draw();
            expect(recording.callsTo('fillText')).toHaveLength(FIB_LEVELS.length);
        });

        it('places the 0 and 1 levels on the anchors', () => {
            draw();
            const ys = moves().map((args) => args[1]!);
            expect(ys).toContain(100);
            expect(ys).toContain(300);
        });

        it('places the 0.5 level midway between the anchors', () => {
            draw();
            expect(moves().map((args) => args[1]!)).toContain(200);
        });
    });

    describe('text', () => {
        it("draws the annotation's text at its anchor", () => {
            store.add({ kind: 'text', anchors: [{ time: 200, price: 150 }], text: 'support' });
            draw();
            const call = recording.callsTo('fillText')[0]!;
            expect(call.args[0]).toBe('support');
            expect(call.args[1]).toBeCloseTo(200, 6);
        });

        it('draws nothing for an empty annotation', () => {
            store.add({ kind: 'text', anchors: [{ time: 200, price: 150 }], text: '' });
            draw();
            expect(recording.callsTo('fillText')).toHaveLength(0);
        });
    });

    describe('state', () => {
        it('draws nothing for a hidden drawing', () => {
            const drawing = store.add({ kind: 'horizontal', anchors: [{ time: 100, price: 200 }] });
            store.update(drawing.id, { visible: false });
            draw();
            expect(recording.callsTo('stroke')).toHaveLength(0);
        });

        it('draws handles only for the selected drawing', () => {
            store.add({
                kind: 'trendline',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 300, price: 300 },
                ],
            });
            const selected = store.add({
                kind: 'trendline',
                anchors: [
                    { time: 100, price: 200 },
                    { time: 300, price: 350 },
                ],
            });
            store.select(selected.id);
            draw();
            // One handle per anchor of the selected drawing, and none for the other.
            expect(recording.callsTo('arc')).toHaveLength(2);
        });

        it('draws no handles when nothing is selected', () => {
            store.add({
                kind: 'trendline',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 300, price: 300 },
                ],
            });
            draw();
            expect(recording.callsTo('arc')).toHaveLength(0);
        });

        it('draws no handles for a locked selected drawing', () => {
            const drawing = store.add({
                kind: 'trendline',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 300, price: 300 },
                ],
            });
            store.update(drawing.id, { locked: true });
            store.select(drawing.id);
            draw();
            expect(recording.callsTo('arc')).toHaveLength(0);
        });

        it("uses each drawing's own colour", () => {
            store.add({
                kind: 'horizontal',
                anchors: [{ time: 100, price: 200 }],
                style: { color: '#EF4444' },
            });
            draw();
            expect(recording.assignmentsTo('strokeStyle')).toContain('#EF4444');
        });

        it('renders in insertion order, so later drawings land on top', () => {
            store.add({
                kind: 'horizontal',
                anchors: [{ time: 100, price: 200 }],
                style: { color: '#111111' },
            });
            store.add({
                kind: 'horizontal',
                anchors: [{ time: 100, price: 200 }],
                style: { color: '#222222' },
            });
            draw();
            const colours = recording.assignmentsTo('strokeStyle');
            expect(colours.indexOf('#111111')).toBeLessThan(colours.indexOf('#222222'));
        });
    });

    describe('safety', () => {
        it('draws nothing into a zero-height rect', () => {
            store.add({ kind: 'horizontal', anchors: [{ time: 100, price: 200 }] });
            drawDrawings(recording.ctx, {
                drawings: store.all(),
                selectedId: null,
                projection,
                rect: { ...RECT, height: 0 },
                locale: 'en',
            });
            expect(recording.callsTo('stroke')).toHaveLength(0);
        });

        it('draws nothing for an empty set', () => {
            draw();
            expect(recording.calls).toHaveLength(0);
        });

        it('clips to the pane', () => {
            store.add({ kind: 'horizontal', anchors: [{ time: 100, price: 200 }] });
            draw();
            expect(recording.calls.map((call) => call.method)).toContain('clip');
        });

        it('restores the context state it changed', () => {
            store.add({ kind: 'horizontal', anchors: [{ time: 100, price: 200 }] });
            draw();
            expect(recording.callsTo('save')).toHaveLength(1);
            expect(recording.callsTo('restore')).toHaveLength(1);
        });
    });

    // Review I-1: zoomed in, an anchor can be thousands of pixels off the pane;
    // the extension must still run out of the pane from the end it extends.
    describe('extended with an anchor far off the pane', () => {
        const WIDE: Rect = { x: 0, y: 0, width: 1200, height: 600 };
        const far = { time: -20000, price: 3000 };
        const near = { time: 400, price: 250 };

        function drawWide(): void {
            drawDrawings(recording.ctx, {
                drawings: store.all(),
                selectedId: null,
                projection,
                rect: WIDE,
                locale: 'en',
            });
        }

        function xs(): number[] {
            return [moves()[0]![0]!, lines()[0]![0]!];
        }

        it('extended right, still reaches the right edge', () => {
            store.add({ kind: 'trendline', anchors: [far, near], style: { extendRight: true } });
            drawWide();
            expect(Math.max(...xs())).toBeGreaterThanOrEqual(WIDE.width);
        });

        it('extended left, still reaches the left edge', () => {
            store.add({
                kind: 'trendline',
                anchors: [near, { time: 20800, price: -2500 }],
                style: { extendLeft: true },
            });
            drawWide();
            expect(Math.min(...xs())).toBeLessThanOrEqual(WIDE.x);
        });

        it('extended both ways, crosses the whole pane', () => {
            store.add({
                kind: 'trendline',
                anchors: [far, { time: 20800, price: -2500 }],
                style: { extendLeft: true, extendRight: true },
            });
            drawWide();
            expect(Math.min(...xs())).toBeLessThanOrEqual(WIDE.x);
            expect(Math.max(...xs())).toBeGreaterThanOrEqual(WIDE.width);
        });
    });

    // WP-11 (K-84): a trend line's own options.
    describe('trend line options', () => {
        const anchors = [
            { time: 200, price: 200 },
            { time: 400, price: 100 },
        ];

        function texts(): string[] {
            return recording.callsTo('fillText').map((call) => String(call.args[0]));
        }

        it('stops at its anchors by default', () => {
            store.add({ kind: 'trendline', anchors });
            draw();
            expect(moves()[0]).toEqual([200, 200]);
            expect(lines()[0]).toEqual([400, 100]);
        });

        it("extended right, runs out of the pane's right edge on the same slope", () => {
            store.add({ kind: 'trendline', anchors, style: { extendRight: true } });
            draw();
            expect(moves()[0]).toEqual([200, 200]);
            const [x, y] = lines()[0]!;
            expect(x!).toBeGreaterThanOrEqual(RECT.x + RECT.width);
            expect((y! - 200) / (x! - 200)).toBeCloseTo(-0.5);
        });

        it('extended left, runs out of the left edge', () => {
            store.add({ kind: 'trendline', anchors, style: { extendLeft: true } });
            draw();
            expect(moves()[0]![0]).toBeLessThanOrEqual(RECT.x);
            expect(lines()[0]).toEqual([400, 100]);
        });

        it("left and right are the screen's, whichever anchor came first", () => {
            store.add({
                kind: 'trendline',
                anchors: [anchors[1]!, anchors[0]!],
                style: { extendRight: true },
            });
            draw();
            const ends = [moves()[0]!, lines()[0]!];
            expect(Math.max(...ends.map(([x]) => x!))).toBeGreaterThanOrEqual(RECT.width);
            expect(Math.min(...ends.map(([x]) => x!))).toBe(200);
        });

        it("shows both anchors' prices when asked", () => {
            store.add({ kind: 'trendline', anchors, style: { showPriceLabels: true } });
            draw();
            expect(texts()).toEqual(expect.arrayContaining(['200', '100']));
        });

        it("shows the move's stats when asked", () => {
            store.add({ kind: 'trendline', anchors, style: { showStats: true } });
            draw();
            expect(texts().some((text) => text.includes('%'))).toBe(true);
        });

        it('writes its text on the line at the chosen end', () => {
            store.add({
                kind: 'trendline',
                anchors,
                text: 'Breakout',
                style: { textAlign: 'end' },
            });
            draw();
            const call = recording.callsTo('fillText').find((each) => each.args[0] === 'Breakout')!;
            expect(call.args[1]).toBe(400);
        });

        it('draws no text, labels or stats unless asked', () => {
            store.add({ kind: 'trendline', anchors });
            draw();
            expect(texts()).toEqual([]);
        });
    });
});
