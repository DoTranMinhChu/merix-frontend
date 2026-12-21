// @vitest-environment happy-dom
// The drawing kinds WP-23 adds: geometry, hit-testing and how each is made.
import { beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart } from '../src/index.js';
import { DrawingStore, anchorCountFor, isVariableAnchorKind } from '../src/drawings/store.js';
import { CommandStack } from '../src/drawings/commands.js';
import { DrawingTools } from '../src/drawings/tools.js';
import { drawDrawings } from '../src/drawings/render.js';
import { hitTest, TOUCH_TOLERANCE, triangleApex } from '../src/drawings/hit-test.js';
import {
    DEFAULT_DRAWING_STYLE,
    KIND_STYLES,
    PATTERN_BARS_MAX,
    type Drawing,
} from '../src/drawings/types.js';
import type { DrawingProjection } from '../src/drawings/projection.js';
import type { Bar, Rect } from '../src/types.js';
import { cypherRatios, forecastOutcome, isForecast } from '../src/drawings/measure.js';
import { deserializeChartState } from '../src/serialization/schema.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
} from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

const RECT: Rect = { x: 0, y: 0, width: 800, height: 400 };

/** time -> x and price -> y one to one, so assertions read as coordinates. */
const projection: DrawingProjection = {
    timeToX: (time) => RECT.x + time,
    priceToY: (price) => RECT.y + price,
    xToTime: (x) => x - RECT.x,
    yToPrice: (y) => y - RECT.y,
    timeToIndex: (time: number) => time / 100,
};

function render(drawings: readonly Drawing[]) {
    const recording = createRecordingContext();
    drawDrawings(recording.ctx, {
        drawings,
        selectedId: null,
        projection,
        rect: RECT,
        locale: 'en',
    });
    return recording;
}

function hit(store: DrawingStore, x: number, y: number): string | null {
    return hitTest({ x, y }, store.all(), projection, RECT)?.drawingId ?? null;
}

/** A chart on a fake canvas, with pointer input dispatched to its container. */
function chartOnPage(): {
    chart: IChart;
    raf: FakeRaf;
    pointer: (t: string, x: number, y: number) => void;
} {
    const container = document.createElement('div');
    document.body.append(container);
    const raf = createFakeRaf();
    const chart = createChart(container, {
        requestFrame: raf.request,
        cancelFrame: raf.cancel,
        contextFactory: () => createRecordingContext().ctx,
        width: 1000,
        height: 600,
    });
    chart.addCandlestickSeries().setData(makeBars(300));
    raf.tick();
    const pointer = (type: string, x: number, y: number): void => {
        container.dispatchEvent(
            new window.PointerEvent(type, { clientX: x, clientY: y, bubbles: true }),
        );
    };
    return { chart, raf, pointer };
}

describe('highlighter', () => {
    let store: DrawingStore;

    beforeEach(() => {
        store = new DrawingStore();
    });

    it('is a stroke of however many points, at least two', () => {
        expect(anchorCountFor('highlighter')).toBe(2);
        expect(isVariableAnchorKind('highlighter')).toBe(true);
    });

    it('is drawn by a drag, sampled like the brush, and committed on release', () => {
        const tools = new DrawingTools({
            store,
            commands: new CommandStack(),
            projection: () => projection,
        });
        tools.activate('highlighter');
        tools.pointerDown({ x: 0, y: 100 });
        tools.pointerMove({ x: 20, y: 105 });
        tools.pointerMove({ x: 40, y: 98 });
        tools.pointerUp({ x: 60, y: 110 });
        const drawing = store.all()[0]!;
        expect(drawing.kind).toBe('highlighter');
        expect(drawing.anchors.length).toBeGreaterThan(2);
        expect(tools.active()).toBeNull();
    });

    it('is a wide, see-through stroke with round ends, as one path', () => {
        const drawing = store.add({
            kind: 'highlighter',
            anchors: [
                { time: 100, price: 100 },
                { time: 200, price: 120 },
                { time: 300, price: 100 },
            ],
            style: KIND_STYLES.highlighter!,
        });
        const recording = render([drawing]);
        expect(recording.assignmentsTo('lineCap')).toContain('round');
        expect(recording.assignmentsTo('lineJoin')).toContain('round');
        expect(recording.assignmentsTo('lineWidth')).toContain(KIND_STYLES.highlighter!.lineWidth);
        expect(recording.callsTo('stroke')).toHaveLength(1);
        expect(KIND_STYLES.highlighter!.lineWidth).toBeGreaterThanOrEqual(8);
        expect(KIND_STYLES.highlighter!.opacity).toBeLessThan(1);
    });

    it('is grabbed anywhere on its painted width, not only on its centre line', () => {
        store.add({
            kind: 'highlighter',
            anchors: [
                { time: 100, price: 100 },
                { time: 300, price: 100 },
            ],
            style: { lineWidth: 20 },
        });
        // Past a thin line's 6px reach, inside the 10px half-width plus that reach.
        expect(hit(store, 200, 112)).toBe('d1');
        expect(hit(store, 200, 115)).toBe('d1');
        expect(hit(store, 200, 140)).toBeNull();
    });

    it('has handles only at its two ends, so a press on its middle moves it whole', () => {
        const tools = new DrawingTools({
            store,
            commands: new CommandStack(),
            projection: () => projection,
        });
        // Samples 6px apart, closer than a handle's reach.
        const anchors = Array.from({ length: 30 }, (_v, i) => ({ time: 100 + i * 6, price: 200 }));
        store.add({ kind: 'highlighter', anchors });
        expect(hitTest({ x: 190, y: 200 }, store.all(), projection, RECT)?.handle).toBeNull();
        expect(hitTest({ x: 100, y: 200 }, store.all(), projection, RECT)?.handle).toBe(0);
        expect(hitTest({ x: 274, y: 200 }, store.all(), projection, RECT)?.handle).toBe(29);
        tools.pointerDown({ x: 190, y: 200 });
        tools.pointerMove({ x: 210, y: 230 });
        tools.pointerUp({ x: 210, y: 230 });
        expect(store.all()[0]!.anchors).toEqual(
            anchors.map((a) => ({ time: a.time + 20, price: 230 })),
        );
    });

    it('is moved whole by a finger when its end handles would cover all of it', () => {
        // 30px long: every sample is within a finger's 20px of one end or the other.
        const anchors = Array.from({ length: 6 }, (_v, i) => ({ time: 100 + i * 6, price: 200 }));
        store.add({ kind: 'highlighter', anchors });
        const finger = (x: number) =>
            hitTest({ x, y: 200 }, store.all(), projection, RECT, TOUCH_TOLERANCE);
        expect(finger(100)).toEqual({ drawingId: 'd1', handle: null });
        expect(finger(115)).toEqual({ drawingId: 'd1', handle: null });
        // A mouse's handles are small enough to leave its middle free: its ends still reshape it.
        expect(hitTest({ x: 100, y: 200 }, store.all(), projection, RECT)?.handle).toBe(0);
        // A long stroke keeps its end handles under a finger.
        store.add({
            kind: 'highlighter',
            anchors: Array.from({ length: 30 }, (_v, i) => ({ time: 400 + i * 6, price: 300 })),
        });
        expect(
            hitTest({ x: 400, y: 300 }, store.all(), projection, RECT, TOUCH_TOLERANCE)?.handle,
        ).toBe(0);
    });

    it('is made with its own look on a chart, and kept on reload', () => {
        const { chart, raf, pointer } = chartOnPage();
        chart.drawings().activate('highlighter');
        pointer('pointerdown', 300, 200);
        pointer('pointermove', 340, 210);
        pointer('pointermove', 380, 190);
        pointer('pointerup', 420, 200);
        raf.tick();
        const drawing = chart.drawings().all()[0]!;
        expect(drawing.kind).toBe('highlighter');
        expect(drawing.style.lineWidth).toBe(KIND_STYLES.highlighter!.lineWidth);
        expect(drawing.style.opacity).toBe(KIND_STYLES.highlighter!.opacity);
        expect(drawing.style.color).toBe(KIND_STYLES.highlighter!.color);

        const restored = deserializeChartState(chart.saveState()).drawings[0]!;
        expect(restored.kind).toBe('highlighter');
        expect(restored.anchors).toEqual(drawing.anchors);
        chart.drawings().undo();
        expect(chart.drawings().all()).toHaveLength(0);
    });
});

describe('circle', () => {
    let store: DrawingStore;

    beforeEach(() => {
        store = new DrawingStore();
    });

    /** Centre (300, 200), edge 30 right and 40 down: a radius of 50px. */
    function circle(): Drawing {
        return store.add({
            kind: 'circle',
            anchors: [
                { time: 300, price: 200 },
                { time: 330, price: 240 },
            ],
        });
    }

    it('is a centre and a point on its edge', () => {
        expect(anchorCountFor('circle')).toBe(2);
    });

    it('is drawn round in pixels, through its edge point, filled then stroked', () => {
        const recording = render([circle()]);
        const arcs = recording.callsTo('arc');
        expect(arcs.length).toBeGreaterThan(0);
        for (const arc of arcs) expect(arc.args.slice(0, 3)).toEqual([300, 200, 50]);
        expect(recording.callsTo('fill')).toHaveLength(1);
        expect(recording.callsTo('stroke')).toHaveLength(1);
    });

    it('is grabbed anywhere inside it, and not outside', () => {
        circle();
        expect(hit(store, 300, 200)).toBe('d1');
        expect(hit(store, 340, 220)).toBe('d1');
        expect(hit(store, 300, 254)).toBe('d1');
        expect(hit(store, 300, 270)).toBeNull();
        // Its box's corner is outside a circle.
        expect(hit(store, 345, 245)).toBeNull();
    });

    it('frames its whole round on the chart, not only its two anchors', () => {
        const { chart, raf, pointer } = chartOnPage();
        chart.drawings().activate('circle');
        pointer('pointerdown', 400, 300);
        pointer('pointermove', 430, 340);
        pointer('pointerup', 430, 340);
        raf.tick();
        const drawing = chart.drawings().all()[0]!;
        expect(drawing.kind).toBe('circle');
        const [centre, edge] = chart.drawings().points(drawing.id);
        const radius = Math.hypot(edge!.x - centre!.x, edge!.y - centre!.y);
        const bounds = chart.drawings().bounds(drawing.id)!;
        expect(bounds.x).toBeCloseTo(centre!.x - radius, 0);
        expect(bounds.width).toBeCloseTo(radius * 2, 0);
        expect(bounds.y).toBeCloseTo(centre!.y - radius, 0);
        expect(bounds.height).toBeCloseTo(radius * 2, 0);
    });
});

describe('forecast', () => {
    /** Bars at time 0, 100, 200, …: index = time / 100. Closes 100, 101, 102, …; highs a point over. */
    function rising(count: number, lastClosed = true): Bar[] {
        return Array.from({ length: count }, (_v, i) => ({
            time: i * 100,
            open: 100 + i,
            high: 101 + i,
            low: 99 + i,
            close: 100 + i,
            isClosed: i < count - 1 || lastClosed,
        }));
    }

    const at = (time: number, price: number) => ({ time, price });

    it('is a source and a target', () => {
        expect(anchorCountFor('forecast')).toBe(2);
    });

    it('succeeds once a bar after the source reaches the target, up or down', () => {
        const bars = rising(20);
        // Up to 106 from bar 2: bar 5's high is 106.
        expect(forecastOutcome(at(200, 102), at(1500, 106), bars, projection)).toBe('success');
        // Down to 99 from bar 10: never, the market only rose; the target's bar is past.
        expect(forecastOutcome(at(1000, 110), at(1500, 99), bars, projection)).toBe('failure');
        // Down to 104 from bar 10 on falling bars.
        const falling = rising(20).map((bar, i) => ({ ...bar, high: 121 - i, low: 119 - i }));
        expect(forecastOutcome(at(1000, 110), at(1500, 104), falling, projection)).toBe('success');
    });

    it("fails only once its target's bar has closed without reaching it", () => {
        // Target bar 25 is not there yet: still open.
        expect(forecastOutcome(at(200, 102), at(2500, 200), rising(20), projection)).toBe(
            'pending',
        );
        // Target on the forming bar: still open until it closes.
        expect(forecastOutcome(at(200, 102), at(1900, 200), rising(20, false), projection)).toBe(
            'pending',
        );
        expect(forecastOutcome(at(200, 102), at(1900, 200), rising(20, true), projection)).toBe(
            'failure',
        );
    });

    it("does not count the source bar itself, nor bars past the target's", () => {
        // Down to 109.5 from bar 10: only bar 10's own low (109) is that low.
        expect(forecastOutcome(at(1000, 110), at(1500, 109.5), rising(20), projection)).toBe(
            'failure',
        );
        // Up to 110 from bar 2: bar 9's high is 110, after the target at bar 5.
        expect(forecastOutcome(at(200, 102), at(500, 110), rising(20), projection)).toBe('failure');
        expect(forecastOutcome(at(200, 103.5), at(200, 103), rising(20), projection)).toBe(
            'pending',
        );
    });

    it('is drawn as a line to its target, with its move and a mark of how it went', () => {
        const store = new DrawingStore();
        const drawing = store.add({ kind: 'forecast', anchors: [at(200, 102), at(500, 106)] });
        const recording = createRecordingContext();
        drawDrawings(recording.ctx, {
            drawings: [drawing],
            selectedId: null,
            projection,
            rect: RECT,
            locale: 'en',
            series: rising(20),
        });
        const texts = recording.callsTo('fillText').map((call) => String(call.args[0]));
        expect(texts.some((text) => text.startsWith('✓') && text.includes('+4.00'))).toBe(true);
        expect(recording.callsTo('moveTo')[0]!.args).toEqual([200, 102]);
        expect(recording.callsTo('lineTo')[0]!.args).toEqual([500, 106]);
    });

    it('is grabbed on its line', () => {
        const store = new DrawingStore();
        store.add({ kind: 'forecast', anchors: [at(200, 100), at(400, 300)] });
        expect(hit(store, 300, 200)).toBe('d1');
        expect(hit(store, 300, 260)).toBeNull();
    });

    it('is a forecast only with a target after its source and at another price', () => {
        expect(isForecast(at(200, 102), at(500, 110), projection)).toBe(true);
        expect(isForecast(at(200, 102), at(500, 90), projection)).toBe(true);
        expect(isForecast(at(500, 102), at(200, 110), projection)).toBe(false);
        expect(isForecast(at(200, 102), at(240, 110), projection)).toBe(false); // the same bar
        expect(isForecast(at(200, 102), at(500, 102), projection)).toBe(false);
        // A saved one at its source's price never succeeds on the next bar.
        expect(forecastOutcome(at(200, 102), at(500, 102), rising(20), projection)).toBe('pending');
    });

    it('is refused drawn backwards, and a target dragged behind its source goes back', () => {
        const { chart, raf, pointer } = chartOnPage();
        chart.drawings().activate('forecast');
        pointer('pointerdown', 600, 300);
        pointer('pointermove', 400, 200);
        pointer('pointerup', 400, 200);
        raf.tick();
        expect(chart.drawings().all()).toHaveLength(0);
        // Still armed, to draw it the right way round.
        expect(chart.drawings().active()).toBe('forecast');
        pointer('pointerdown', 400, 300);
        pointer('pointermove', 600, 200);
        pointer('pointerup', 600, 200);
        raf.tick();
        const placed = chart.drawings().all()[0]!;
        const [, target] = chart.drawings().points(placed.id);
        pointer('pointerdown', target!.x, target!.y);
        pointer('pointermove', 300, 200);
        pointer('pointerup', 300, 200);
        raf.tick();
        expect(chart.drawings().all()[0]!.anchors).toEqual(placed.anchors);
    });

    it('starts from the close of the bar it is placed on', () => {
        const { chart, raf, pointer } = chartOnPage();
        chart.drawings().activate('forecast');
        pointer('pointerdown', 400, 300);
        pointer('pointermove', 600, 200);
        pointer('pointerup', 600, 200);
        raf.tick();
        const drawing = chart.drawings().all()[0]!;
        expect(drawing.kind).toBe('forecast');
        const bars = chart.bars();
        const source = bars.find((bar) => bar.time === drawing.anchors[0]!.time);
        expect(source).toBeDefined();
        expect(drawing.anchors[0]!.price).toBe(source!.close);
    });
});

describe('bars pattern', () => {
    const pattern = [
        { open: 10, high: 14, low: 9, close: 13 },
        { open: 13, high: 20, low: 12, close: 18 },
        { open: 18, high: 19, low: 10, close: 11 },
    ];

    it('is two corners and the bars it copied', () => {
        expect(anchorCountFor('barsPattern')).toBe(2);
        const store = new DrawingStore();
        const drawing = store.add({
            kind: 'barsPattern',
            anchors: [
                { time: 100, price: 100 },
                { time: 300, price: 300 },
            ],
            pattern,
        });
        expect(drawing.pattern).toEqual(pattern);
        // Pasted and cloned copies carry their bars.
        const [pasted] = store.paste([drawing]);
        expect(pasted!.pattern).toEqual(pattern);
    });

    it('draws each copied bar between its corners, its high and low on theirs', () => {
        const store = new DrawingStore();
        // Highest high (20) at y 100, lowest low (9) at y 320: 20px a dong.
        const drawing = store.add({
            kind: 'barsPattern',
            anchors: [
                { time: 100, price: 100 },
                { time: 300, price: 320 },
            ],
            pattern,
        });
        const recording = render([drawing]);
        const moves = recording.callsTo('moveTo').map((call) => call.args as number[]);
        const lines = recording.callsTo('lineTo').map((call) => call.args as number[]);
        // High to low of each bar, at x 100, 200, 300.
        expect(moves[0]).toEqual([100, 100 + (20 - 14) * 20]);
        expect(lines[0]).toEqual([100, 100 + (20 - 9) * 20]);
        expect(moves[3]).toEqual([200, 100]);
        expect(lines[3]).toEqual([200, 100 + (20 - 12) * 20]);
        expect(moves[6]![0]).toBe(300);
    });

    it('puts each copied price where the scale draws that price, on a log scale too', () => {
        const log: DrawingProjection = {
            ...projection,
            priceToY: (price) => 1000 - 300 * Math.log(price),
        };
        const store = new DrawingStore();
        // Corners on the pattern's own high and low: the copy lands on the originals.
        const drawing = store.add({
            kind: 'barsPattern',
            anchors: [
                { time: 100, price: 20 },
                { time: 300, price: 9 },
            ],
            pattern,
        });
        const recording = createRecordingContext();
        drawDrawings(recording.ctx, {
            drawings: [drawing],
            selectedId: null,
            projection: log,
            rect: RECT,
            locale: 'en',
        });
        const moves = recording.callsTo('moveTo').map((call) => call.args as number[]);
        expect(moves[0]![1]).toBeCloseTo(log.priceToY(14), 9);
        expect(moves[4]![1]).toBeCloseTo(log.priceToY(13), 9); // bar 1's open tick
        expect(moves[6]![1]).toBeCloseTo(log.priceToY(19), 9);
    });

    it('is refused where it would copy no bars, the tool kept armed', () => {
        const { chart, raf, pointer } = chartOnPage();
        // Fifty empty bars of room past the last one, and the pattern drawn in them.
        chart.setRightMargin(50);
        chart.scrollToRealtime();
        raf.tick();
        chart.drawings().activate('barsPattern');
        pointer('pointerdown', 880, 300);
        pointer('pointermove', 940, 200);
        pointer('pointerup', 940, 200);
        raf.tick();
        expect(chart.drawings().all()).toHaveLength(0);
        expect(chart.drawings().active()).toBe('barsPattern');
    });

    it('is grabbed anywhere in its box', () => {
        const store = new DrawingStore();
        store.add({
            kind: 'barsPattern',
            anchors: [
                { time: 100, price: 100 },
                { time: 300, price: 320 },
            ],
            pattern,
        });
        expect(hit(store, 200, 200)).toBe('d1');
        expect(hit(store, 350, 200)).toBeNull();
    });

    it('copies the bars it is drawn over, framed on their high and low, kept by a duplicate and a reload', () => {
        const { chart, raf, pointer } = chartOnPage();
        chart.drawings().activate('barsPattern');
        pointer('pointerdown', 400, 300);
        pointer('pointermove', 600, 200);
        pointer('pointerup', 600, 200);
        raf.tick();
        const drawing = chart.drawings().all()[0]!;
        expect(drawing.kind).toBe('barsPattern');
        const bars = chart.bars();
        const from = bars.findIndex((bar) => bar.time === drawing.anchors[0]!.time);
        const to = bars.findIndex((bar) => bar.time === drawing.anchors[1]!.time);
        expect(from).toBeGreaterThanOrEqual(0);
        expect(to).toBeGreaterThan(from);
        const copied = bars.slice(from, to + 1);
        expect(drawing.pattern).toEqual(
            copied.map(({ open, high, low, close }) => ({ open, high, low, close })),
        );
        expect(drawing.anchors[0]!.price).toBe(Math.max(...copied.map((bar) => bar.high)));
        expect(drawing.anchors[1]!.price).toBe(Math.min(...copied.map((bar) => bar.low)));

        // Duplicated, it keeps its bars rather than copying new ones.
        const id = drawing.id;
        chart.drawings().duplicate();
        const copy = chart.drawings().all().at(-1)!;
        expect(copy.id).not.toBe(id);
        expect(copy.pattern).toEqual(drawing.pattern);

        const restored = deserializeChartState(chart.saveState()).drawings[0]!;
        expect(restored.pattern).toEqual(drawing.pattern);
    });

    it('drops a saved pattern that is not bars, and keeps the drawing', () => {
        const state = JSON.parse(createChartState()) as { drawings: unknown[] };
        state.drawings = [
            {
                id: 'd1',
                kind: 'barsPattern',
                anchors: [
                    { time: 1, price: 2 },
                    { time: 3, price: 1 },
                ],
                style: {},
                pattern: [{ open: 1, high: 'x', low: 0, close: 1 }],
            },
        ];
        const read = deserializeChartState(JSON.stringify(state)).drawings[0]!;
        expect(read.kind).toBe('barsPattern');
        expect(read.pattern).toBeUndefined();
    });
});

function createChartState(): string {
    const { chart } = chartOnPage();
    return chart.saveState();
}

describe('triangle pattern', () => {
    // Each side narrowing by a quarter of a pixel a pixel: converging at x 525.
    const converging = [
        { time: 100, price: 100 },
        { time: 150, price: 300 },
        { time: 300, price: 150 },
        { time: 350, price: 250 },
    ];

    it('is four turning points, labelled A to D', () => {
        expect(anchorCountFor('trianglePattern')).toBe(4);
        const store = new DrawingStore();
        const recording = render([store.add({ kind: 'trianglePattern', anchors: converging })]);
        const labels = recording.callsTo('fillText').map((call) => String(call.args[0]));
        expect(labels).toEqual(['A', 'B', 'C', 'D']);
    });

    it('runs its two sides on to where they meet, when they meet ahead of it', () => {
        // A->C: y = 100 + (x - 100) / 4; B->D: y = 300 - (x - 150) / 4: apex x 525, y 206.25.
        expect(triangleApex(converging.map(({ time, price }) => ({ x: time, y: price })))).toEqual({
            x: 525,
            y: 206.25,
        });
        // Parallel or opening up: no apex.
        expect(
            triangleApex([
                { x: 100, y: 100 },
                { x: 150, y: 300 },
                { x: 300, y: 100 },
                { x: 350, y: 300 },
            ]),
        ).toBeNull();
        expect(
            triangleApex([
                { x: 100, y: 150 },
                { x: 150, y: 250 },
                { x: 300, y: 100 },
                { x: 350, y: 300 },
            ]),
        ).toBeNull();
    });

    it('is grabbed on its zigzag and on its sides out to the apex', () => {
        const store = new DrawingStore();
        store.add({ kind: 'trianglePattern', anchors: converging });
        expect(hit(store, 225, 225)).toBe('d1'); // B to C
        expect(hit(store, 450, 187.5)).toBe('d1'); // A's side, past C
        expect(hit(store, 450, 225)).toBe('d1'); // B's side, past D
        expect(hit(store, 600, 206)).toBeNull(); // past the apex
        expect(hit(store, 450, 206)).toBeNull(); // inside, between the sides
    });
});

describe('Cypher pattern', () => {
    // X 100, A 200 (XA 100), B 150 (AB/XA 0.5), C 230 (XC/XA 1.3), D 126 (CD/XC 0.8).
    const cypher = [
        { time: 100, price: 100 },
        { time: 150, price: 200 },
        { time: 200, price: 150 },
        { time: 250, price: 230 },
        { time: 300, price: 126 },
    ];

    it('is five turning points, X to D', () => {
        expect(anchorCountFor('cypherPattern')).toBe(5);
    });

    it("measures B against XA, C's reach past A against XA, and D against XC", () => {
        expect(cypherRatios(cypher)).toEqual({ ab: 0.5, xc: 1.3, cd: 0.8 });
        // A move of nothing has no ratio.
        const flat = cypher.map((anchor) => ({ ...anchor, price: 100 }));
        expect(cypherRatios(flat)).toEqual({ ab: null, xc: null, cd: null });
    });

    it('draws XAB and BCD as two tinted triangles, labelled, with its three ratios', () => {
        const store = new DrawingStore();
        const recording = render([store.add({ kind: 'cypherPattern', anchors: cypher })]);
        const texts = recording.callsTo('fillText').map((call) => String(call.args[0]));
        expect(texts).toEqual(
            expect.arrayContaining(['X', 'A', 'B', 'C', 'D', '0.5', '1.3', '0.8']),
        );
        expect(recording.callsTo('fill')).toHaveLength(2);
        // CD/XC on the C-D leg it measures: C (250, 230), D (300, 126).
        const cd = recording.callsTo('fillText').find((call) => call.args[0] === '0.8')!;
        expect(cd.args.slice(1)).toEqual([275, 178]);
    });

    it('is grabbed on its legs and inside its two triangles', () => {
        const store = new DrawingStore();
        store.add({ kind: 'cypherPattern', anchors: cypher });
        expect(hit(store, 125, 150)).toBe('d1'); // on X to A
        expect(hit(store, 150, 170)).toBe('d1'); // inside XAB
        expect(hit(store, 250, 180)).toBe('d1'); // inside BCD
        expect(hit(store, 120, 250)).toBeNull();
    });
});

describe('final review', () => {
    it("names new drawings with the host's ids when it gives them (M-2)", () => {
        const container = document.createElement('div');
        document.body.append(container);
        const raf = createFakeRaf();
        let next = 0;
        const chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => createRecordingContext().ctx,
            width: 1000,
            height: 600,
            drawingId: () => `x-${(next += 1)}`,
        });
        chart.drawings().paste([
            {
                id: '',
                kind: 'horizontal',
                anchors: [{ time: 1, price: 1 }],
                style: KIND_STYLES.highlighter!,
            } as unknown as Drawing,
        ]);
        expect(chart.drawings().all()[0]!.id).toBe('x-1');
    });

    it('keeps no saved pattern longer than a pattern can be copied (M-3)', () => {
        const state = JSON.parse(createChartState()) as { drawings: unknown[] };
        const bar = { open: 1, high: 2, low: 0, close: 1 };
        state.drawings = [PATTERN_BARS_MAX, PATTERN_BARS_MAX + 1].map((count, index) => ({
            id: `d${index + 1}`,
            kind: 'barsPattern',
            anchors: [
                { time: 1, price: 2 },
                { time: 3, price: 1 },
            ],
            style: {},
            pattern: Array.from({ length: count }, () => bar),
        }));
        const [kept, dropped] = deserializeChartState(JSON.stringify(state)).drawings;
        expect(kept!.pattern).toHaveLength(PATTERN_BARS_MAX);
        expect(dropped!.pattern).toBeUndefined();
    });

    it("judges a forecast from the chart's own bars, read in place rather than copied (M-4)", () => {
        const store = new DrawingStore();
        const drawing = store.add({
            kind: 'forecast',
            anchors: [
                { time: 200, price: 102 },
                { time: 500, price: 106 },
            ],
        });
        const bars = Array.from({ length: 20 }, (_v, i) => ({
            time: i * 100,
            open: 100 + i,
            high: 101 + i,
            low: 99 + i,
            close: 100 + i,
            isClosed: true,
        }));
        // A store-like source, not an array.
        const series = { length: bars.length, at: (index: number) => bars[index] };
        const recording = createRecordingContext();
        drawDrawings(recording.ctx, {
            drawings: [drawing],
            selectedId: null,
            projection,
            rect: RECT,
            locale: 'en',
            series,
        });
        const texts = recording.callsTo('fillText').map((call) => String(call.args[0]));
        expect(texts.some((text) => text.startsWith('✓'))).toBe(true);
    });
});

describe('on a derived series (Heikin Ashi, Renko…), drawings read the real bars (WP-25)', () => {
    const real = makeBars(300);
    /** Heikin Ashi-like: the same bars and times, other prices. */
    const shifted = (bar: Bar): Bar => ({
        ...bar,
        open: bar.open + 40,
        high: bar.high + 40,
        low: bar.low + 40,
        close: bar.close + 40,
    });

    function derivedChart(drawn: readonly Bar[]) {
        const container = document.createElement('div');
        document.body.append(container);
        const raf = createFakeRaf();
        const recordings: ReturnType<typeof createRecordingContext>[] = [];
        const chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => {
                const recording = createRecordingContext();
                recordings.push(recording);
                return recording.ctx;
            },
            width: 1000,
            height: 600,
        });
        chart.addCandlestickSeries().setData(drawn);
        chart.setSourceBars(real);
        raf.tick();
        const pointer = (type: string, x: number, y: number): void => {
            container.dispatchEvent(
                new window.PointerEvent(type, { clientX: x, clientY: y, bubbles: true }),
            );
        };
        const drag = (from: number, to: number): void => {
            pointer('pointerdown', from, 300);
            pointer('pointermove', to, 200);
            pointer('pointerup', to, 200);
            raf.tick();
        };
        const texts = (): string[] =>
            recordings.flatMap((each) =>
                each.callsTo('fillText').map((call) => String(call.args[0])),
            );
        return { chart, raf, drag, texts };
    }

    const realAt = (time: number): Bar => real.filter((bar) => bar.time <= time).at(-1)!;
    const ohlc = ({ open, high, low, close }: Bar) => ({ open, high, low, close });

    it('starts a forecast from the real close of the bar it is placed on', () => {
        const { chart, drag } = derivedChart(real.map(shifted));
        chart.drawings().activate('forecast');
        drag(400, 600);
        const source = chart.drawings().all()[0]!.anchors[0]!;
        expect(source.price).toBe(realAt(source.time).close);
    });

    it('judges a forecast on the real highs and lows, not the drawn ones', () => {
        const { chart, raf, texts } = derivedChart(real.map(shifted));
        const from = 250;
        const to = 255;
        // Over every real high in the window, under every drawn one.
        const target = Math.max(...real.slice(from + 1, to + 1).map((bar) => bar.high)) + 20;
        chart.drawings().paste([
            {
                id: '',
                kind: 'forecast',
                anchors: [
                    { time: real[from]!.time, price: real[from]!.close },
                    { time: real[to]!.time, price: target },
                ],
                style: DEFAULT_DRAWING_STYLE,
                locked: false,
                visible: true,
            },
        ]);
        raf.tick();
        expect(texts().some((text) => text.startsWith('✗'))).toBe(true);
        expect(texts().some((text) => text.startsWith('✓'))).toBe(false);
    });

    it('copies the real bars into a bars pattern, framed on their real high and low', () => {
        const { chart, drag } = derivedChart(real.map(shifted));
        chart.drawings().activate('barsPattern');
        drag(400, 600);
        const drawing = chart.drawings().all()[0]!;
        const from = real.findIndex((bar) => bar.time === drawing.anchors[0]!.time);
        const to = real.findIndex((bar) => bar.time === drawing.anchors[1]!.time);
        expect(to).toBeGreaterThan(from);
        const copied = real.slice(from, to + 1);
        expect(drawing.pattern).toEqual(copied.map(ohlc));
        expect(drawing.anchors[0]!.price).toBe(Math.max(...copied.map((bar) => bar.high)));
        expect(drawing.anchors[1]!.price).toBe(Math.min(...copied.map((bar) => bar.low)));
    });

    it('copies every real bar under the drawn ones when they are fewer (Renko)', () => {
        // A brick for every third real bar, at that bar's time.
        const bricks = real.filter((_bar, index) => index % 3 === 0).map(shifted);
        const { chart, drag } = derivedChart(bricks);
        chart.drawings().activate('barsPattern');
        drag(400, 600);
        const drawing = chart.drawings().all()[0]!;
        const from = real.findIndex((bar) => bar.time === drawing.anchors[0]!.time);
        const to = real.findIndex((bar) => bar.time === drawing.anchors[1]!.time);
        expect(from).toBeGreaterThanOrEqual(0);
        expect(to - from).toBeGreaterThan(3);
        expect(drawing.pattern).toEqual(real.slice(from, to + 1).map(ohlc));
    });

    it('reads the drawn bars again once the real ones are taken away', () => {
        const drawn = real.map(shifted);
        const { chart, drag } = derivedChart(drawn);
        chart.setSourceBars(null);
        chart.drawings().activate('forecast');
        drag(400, 600);
        const source = chart.drawings().all()[0]!.anchors[0]!;
        expect(source.price).toBe(drawn.find((bar) => bar.time === source.time)!.close);
    });
});
