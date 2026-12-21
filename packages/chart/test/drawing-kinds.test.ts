import { beforeEach, describe, expect, it } from 'vitest';
import { DrawingStore, anchorCountFor } from '../src/drawings/store.js';
import { drawDrawings } from '../src/drawings/render.js';
import { hitTest } from '../src/drawings/hit-test.js';
import {
    LINE_STYLES,
    dashPattern,
    GANN_DEFAULT_RATIOS,
    GANN_RATIOS,
    type Drawing,
    type DrawingKind,
} from '../src/drawings/types.js';
import type { DrawingProjection } from '../src/drawings/projection.js';
import type { Bar, Rect } from '../src/types.js';
import type { DrawingAnchor } from '../src/drawings/types.js';
import { createRecordingContext, type RecordingContext } from './helpers/recording-context.js';
import { hasLevels, levelsFor } from '../src/drawings/levels.js';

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

const ALL_KINDS: DrawingKind[] = [
    'horizontal',
    'horizontalRay',
    'vertical',
    'trendline',
    'ray',
    'extended',
    'arrow',
    'rectangle',
    'ellipse',
    'circle',
    'parallelChannel',
    'fib',
    'fibExtension',
    'text',
    'callout',
    'freehand',
    'highlighter',
    'trendAngle',
    'stamp',
    'disjointChannel',
    'fibChannel',
    'fibTimeZone',
    'fibSpeedFan',
    'pitchfork',
    'pitchforkSchiff',
    'pitchforkModifiedSchiff',
    'pitchforkInside',
    'triangle',
    'rotatedRectangle',
    'arc',
    'curve',
    'doubleCurve',
    'projection',
    'regressionTrend',
    'fixedRangeVolumeProfile',
    'barsPattern',
    'forecast',
    'gannFan',
    'gannBox',
    'gannSquare',
    'gannAngles',
    'elliottImpulse',
    'elliottCorrection',
    'elliottTriangle',
    'elliottCombination',
    'harmonicABCD',
    'trianglePattern',
    'harmonicXABCD',
    'cypherPattern',
    'harmonicThreeDrives',
    'harmonicHeadShoulders',
];

/** The anchors every kind above draws with; "regressionTrend" wants real bars too. */
function barsFor(count: number): Bar[] {
    return Array.from({ length: count }, (_value, i) => ({
        time: 100 + i * 100,
        open: 100 + i,
        high: 101 + i,
        low: 99 + i,
        close: 100 + i * 2,
        isClosed: true,
    }));
}

function anchors(count: number): { time: number; price: number }[] {
    return Array.from({ length: count }, (_v, i) => ({ time: 100 + i * 100, price: 100 + i * 60 }));
}

describe('drawing kinds', () => {
    let store: DrawingStore;
    let recording: RecordingContext;

    function draw(): void {
        drawDrawings(recording.ctx, {
            drawings: store.all(),
            selectedId: store.selectedId(),
            projection,
            rect: RECT,
            locale: 'en',
        });
    }

    function textsDrawn(): string[] {
        return recording.callsTo('fillText').map((call) => String(call.args[0]));
    }

    beforeEach(() => {
        store = new DrawingStore();
        recording = createRecordingContext();
    });

    it('every kind declares an anchor count', () => {
        for (const kind of ALL_KINDS) {
            expect(anchorCountFor(kind), kind).toBeGreaterThan(0);
        }
    });

    it('every kind can be created and drawn without throwing', () => {
        for (const kind of ALL_KINDS) {
            const own = new DrawingStore();
            // A regression trend needs its two anchors to land on different bar
            // indices under this projection's time-to-index scale, which the
            // shared, closely-spaced fixture does not give it.
            const kindAnchors =
                kind === 'regressionTrend'
                    ? [
                          { time: 1_000, price: 100 },
                          { time: 3_000, price: 160 },
                      ]
                    : anchors(anchorCountFor(kind));
            own.add({ kind, anchors: kindAnchors, text: 'note' });
            const ownRecording = createRecordingContext();
            expect(
                () =>
                    drawDrawings(ownRecording.ctx, {
                        drawings: own.all(),
                        selectedId: null,
                        projection,
                        rect: RECT,
                        locale: 'en',
                        // Harmless for every other kind; "regressionTrend" is the one
                        // that needs it to draw anything at all.
                        bars: barsFor(10),
                    }),
                kind,
            ).not.toThrow();
            expect(ownRecording.calls.length, kind).toBeGreaterThan(0);
        }
    });

    it('every kind is hit-testable at its own anchor', () => {
        for (const kind of ALL_KINDS) {
            const own = new DrawingStore();
            const drawing = own.add({ kind, anchors: anchors(anchorCountFor(kind)), text: 'note' });
            const first = drawing.anchors[0]!;
            const hit = hitTest(
                { x: projection.timeToX(first.time), y: projection.priceToY(first.price) },
                own.all(),
                projection,
                RECT,
            );
            expect(hit?.drawingId, kind).toBe(drawing.id);
        }
    });

    describe('line variants', () => {
        it('a horizontal ray starts at its anchor and runs right', () => {
            store.add({ kind: 'horizontalRay', anchors: [{ time: 300, price: 200 }] });
            draw();
            expect(recording.callsTo('moveTo')[0]!.args[0]).toBeCloseTo(300, 6);
            expect(recording.callsTo('lineTo')[0]!.args[0]).toBeCloseTo(RECT.x + RECT.width, 6);
        });

        it('a horizontal ray is not hit to the left of its anchor', () => {
            store.add({ kind: 'horizontalRay', anchors: [{ time: 300, price: 200 }] });
            expect(hitTest({ x: 100, y: 200 }, store.all(), projection, RECT)).toBeNull();
        });

        it('an extended line crosses the whole pane in both directions', () => {
            store.add({
                kind: 'extended',
                anchors: [
                    { time: 300, price: 200 },
                    { time: 400, price: 250 },
                ],
            });
            draw();
            const [startX] = recording.callsTo('moveTo')[0]!.args as number[];
            const [endX] = recording.callsTo('lineTo')[0]!.args as number[];
            expect(startX!).toBeLessThan(300);
            expect(endX!).toBeGreaterThan(400);
        });

        it('an arrow draws a head as well as a shaft', () => {
            store.add({
                kind: 'arrow',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 300, price: 300 },
                ],
            });
            draw();
            // Shaft plus two head strokes.
            expect(recording.callsTo('moveTo').length).toBeGreaterThanOrEqual(2);
            expect(
                recording.callsTo('fill').length + recording.callsTo('stroke').length,
            ).toBeGreaterThan(1);
        });
    });

    describe('shapes', () => {
        it('a rectangle spans its two anchors', () => {
            store.add({
                kind: 'rectangle',
                anchors: [
                    { time: 100, price: 120 },
                    { time: 300, price: 260 },
                ],
            });
            draw();
            const rect = recording.callsTo('rect').at(-1)!.args as number[];
            expect(rect[2]).toBeCloseTo(200, 6);
            expect(rect[3]).toBeCloseTo(140, 6);
        });

        it('a rectangle is hit inside its body', () => {
            store.add({
                kind: 'rectangle',
                anchors: [
                    { time: 100, price: 120 },
                    { time: 300, price: 260 },
                ],
            });
            expect(hitTest({ x: 200, y: 200 }, store.all(), projection, RECT)).not.toBeNull();
        });

        it('an ellipse is drawn with an elliptical path', () => {
            store.add({
                kind: 'ellipse',
                anchors: [
                    { time: 100, price: 120 },
                    { time: 300, price: 260 },
                ],
            });
            draw();
            expect(recording.callsTo('ellipse').length).toBeGreaterThan(0);
        });

        it('a filled shape fills as well as strokes', () => {
            store.add({
                kind: 'rectangle',
                anchors: [
                    { time: 100, price: 120 },
                    { time: 300, price: 260 },
                ],
                style: { fill: true },
            });
            draw();
            expect(recording.callsTo('fill').length).toBeGreaterThan(0);
        });

        it('an unfilled shape only strokes', () => {
            store.add({
                kind: 'rectangle',
                anchors: [
                    { time: 100, price: 120 },
                    { time: 300, price: 260 },
                ],
                style: { fill: false },
            });
            draw();
            expect(recording.callsTo('fill')).toHaveLength(0);
        });
    });

    describe('three-anchor tools', () => {
        it('a parallel channel draws two parallel lines and a connector', () => {
            store.add({ kind: 'parallelChannel', anchors: anchors(3) });
            draw();
            expect(recording.callsTo('moveTo').length).toBeGreaterThanOrEqual(2);
        });

        it('a fib extension labels more levels than it has anchors', () => {
            store.add({ kind: 'fibExtension', anchors: anchors(3) });
            draw();
            expect(recording.callsTo('fillText').length).toBeGreaterThan(3);
        });
    });

    // Two lines with independent slopes, defined by all four anchors.
    describe('the disjoint channel', () => {
        function disjoint(): {
            a: DrawingAnchor;
            b: DrawingAnchor;
            c: DrawingAnchor;
            d: DrawingAnchor;
        } {
            return {
                a: { time: 100, price: 100 },
                b: { time: 300, price: 150 },
                c: { time: 100, price: 250 },
                d: { time: 300, price: 400 },
            };
        }

        it('draws two lines that are not parallel', () => {
            const { a, b, c, d } = disjoint();
            store.add({ kind: 'disjointChannel', anchors: [a, b, c, d] });
            draw();

            // A parallel channel's two lines share one dx/dy; these do not, and
            // the test would pass by accident for a parallel channel otherwise.
            const slope1 = (b.price - a.price) / (b.time - a.time);
            const slope2 = (d.price - c.price) / (d.time - c.time);
            expect(slope1).not.toBeCloseTo(slope2, 6);
            expect(recording.callsTo('moveTo').length).toBeGreaterThanOrEqual(2);
            expect(recording.callsTo('lineTo').length).toBeGreaterThanOrEqual(2);
        });

        it('is hit on either line, not only the first', () => {
            const { a, b, c, d } = disjoint();
            const drawing = store.add({ kind: 'disjointChannel', anchors: [a, b, c, d] });

            expect(hitTest({ x: a.time, y: a.price }, [drawing], projection, RECT)?.drawingId).toBe(
                drawing.id,
            );
            expect(hitTest({ x: c.time, y: c.price }, [drawing], projection, RECT)?.drawingId).toBe(
                drawing.id,
            );
        });

        it('is not hit between the two lines where neither passes', () => {
            const { a, b, c, d } = disjoint();
            const drawing = store.add({ kind: 'disjointChannel', anchors: [a, b, c, d] });
            // Well inside the quadrilateral the two lines bound, but on neither
            // line itself.
            expect(hitTest({ x: 200, y: 500 }, [drawing], projection, RECT)).toBeNull();
        });

        it('fills the quadrilateral the two lines bound, when asked to', () => {
            const { a, b, c, d } = disjoint();
            store.add({ kind: 'disjointChannel', anchors: [a, b, c, d], style: { fill: true } });
            draw();
            expect(recording.callsTo('fill').length).toBeGreaterThan(0);
        });

        it('does not fill when asked not to', () => {
            const { a, b, c, d } = disjoint();
            store.add({ kind: 'disjointChannel', anchors: [a, b, c, d], style: { fill: false } });
            draw();
            expect(recording.callsTo('fill')).toHaveLength(0);
        });
    });

    // A parallel channel with the fib ratios drawn as lines between its sides.
    describe('the fib channel', () => {
        function channel(): [DrawingAnchor, DrawingAnchor, DrawingAnchor] {
            return [
                { time: 100, price: 100 },
                { time: 300, price: 100 },
                { time: 100, price: 300 },
            ];
        }

        it('draws the two boundary lines and the fib levels between them', () => {
            store.add({ kind: 'fibChannel', anchors: channel() });
            draw();

            // Two boundaries plus at least one intermediate level — more strokes
            // than a plain two-line parallel channel draws for the same anchors.
            expect(recording.callsTo('moveTo').length).toBeGreaterThan(2);
            expect(recording.callsTo('fillText').length).toBeGreaterThan(0);
        });

        it('has editable levels, the same as a plain fib', () => {
            const drawing = store.add({ kind: 'fibChannel', anchors: channel() });
            expect(hasLevels(drawing.kind)).toBe(true);
            expect(levelsFor(drawing).length).toBeGreaterThan(2);
        });

        it('is hit anywhere in the band between its two sides', () => {
            const drawing = store.add({ kind: 'fibChannel', anchors: channel() });
            // Between the two boundary lines, not on either of the seven hairlines
            // a reader would have to land on by chance.
            expect(hitTest({ x: 200, y: 200 }, [drawing], projection, RECT)).not.toBeNull();
        });
    });

    // The first two anchors set a base interval; verticals follow at
    // Fibonacci multiples of it rather than evenly spaced.
    describe('fib time zones', () => {
        it('draws more than two verticals from a two-anchor base', () => {
            store.add({
                kind: 'fibTimeZone',
                anchors: [
                    { time: 1_000, price: 100 },
                    { time: 2_000, price: 100 },
                ],
            });
            draw();

            const verticals = recording.callsTo('moveTo').length;
            expect(verticals).toBeGreaterThan(2);
        });

        it('spaces the zones by the Fibonacci sequence, not evenly', () => {
            store.add({
                kind: 'fibTimeZone',
                anchors: [
                    { time: 0, price: 100 },
                    { time: 1_000, price: 100 },
                ],
            });
            draw();

            const xs = recording
                .callsTo('moveTo')
                .map((call) => call.args[0] as number)
                .sort((a2, b2) => a2 - b2);

            // Evenly spaced zones would have one constant gap; Fibonacci spacing
            // does not, and the gap itself grows.
            const gaps = xs.slice(1).map((x, i) => x - xs[i]!);
            expect(new Set(gaps.map((g) => Math.round(g))).size).toBeGreaterThan(1);
            expect(gaps.at(-1)!).toBeGreaterThan(gaps[0]!);
        });

        it('is hit near any of its verticals', () => {
            const drawing = store.add({
                kind: 'fibTimeZone',
                anchors: [
                    { time: 0, price: 100 },
                    { time: 100, price: 100 },
                ],
            });
            // The second zone (2 units out), not the first anchor itself.
            expect(hitTest({ x: 200, y: 50 }, [drawing], projection, RECT)).not.toBeNull();
        });
    });

    // Both the arcs and the fan are scaled off the same two anchors and ratios.
    describe('fib speed resistance arcs and fan', () => {
        function anchors2(): [DrawingAnchor, DrawingAnchor] {
            return [
                { time: 100, price: 100 },
                { time: 400, price: 400 },
            ];
        }

        it('draws both the fan lines and the arcs', () => {
            store.add({ kind: 'fibSpeedFan', anchors: anchors2() });
            draw();

            expect(recording.callsTo('moveTo').length).toBeGreaterThan(1);
            expect(recording.callsTo('arc').length).toBeGreaterThan(1);
        });

        it('scales the arcs by the distance between the anchors', () => {
            const near = new DrawingStore();
            near.add({
                kind: 'fibSpeedFan',
                anchors: [
                    { time: 0, price: 0 },
                    { time: 50, price: 50 },
                ],
            });
            const nearRecording = createRecordingContext();
            drawDrawings(nearRecording.ctx, {
                drawings: near.all(),
                selectedId: null,
                projection,
                rect: RECT,
                locale: 'en',
            });

            const far = new DrawingStore();
            far.add({ kind: 'fibSpeedFan', anchors: anchors2() });
            const farRecording = createRecordingContext();
            drawDrawings(farRecording.ctx, {
                drawings: far.all(),
                selectedId: null,
                projection,
                rect: RECT,
                locale: 'en',
            });

            const nearRadius = nearRecording.callsTo('arc')[0]!.args[2] as number;
            const farRadius = farRecording.callsTo('arc')[0]!.args[2] as number;
            expect(farRadius).toBeGreaterThan(nearRadius);
        });

        it('is hit within the bounding box the two anchors span', () => {
            const drawing = store.add({ kind: 'fibSpeedFan', anchors: anchors2() });
            expect(hitTest({ x: 250, y: 250 }, [drawing], projection, RECT)).not.toBeNull();
        });
    });

    // A median line through the midpoint of the second and third anchors,
    // plus two teeth through those anchors parallel to it.
    describe('the pitchfork', () => {
        function fork(): [DrawingAnchor, DrawingAnchor, DrawingAnchor] {
            return [
                { time: 100, price: 100 },
                { time: 300, price: 150 },
                { time: 300, price: 250 },
            ];
        }

        it('draws three lines, not one', () => {
            store.add({ kind: 'pitchfork', anchors: fork() });
            draw();
            expect(recording.callsTo('moveTo').length).toBeGreaterThanOrEqual(3);
        });

        it('draws the two teeth parallel to the median', () => {
            store.add({ kind: 'pitchfork', anchors: fork() });
            draw();

            function slopeOf(index: number): number {
                const [fromX, fromY] = recording.callsTo('moveTo')[index]!.args as [number, number];
                const [toX, toY] = recording.callsTo('lineTo')[index]!.args as [number, number];
                return (toY - fromY) / (toX - fromX);
            }

            const slopes = [0, 1, 2].map(slopeOf);
            // All three the same slope: a pitchfork whose teeth were not parallel
            // to its own median would not be a pitchfork.
            expect(slopes[1]).toBeCloseTo(slopes[0]!, 3);
            expect(slopes[2]).toBeCloseTo(slopes[0]!, 3);
        });

        it('is hit on the median or on either tooth', () => {
            const [p0, p1, p2] = fork();
            const drawing = store.add({ kind: 'pitchfork', anchors: [p0, p1, p2] });

            // A point further along each tooth's own direction — (200, 100) from
            // p0 to the midpoint of p1 and p2 — not merely past the anchor on a
            // flat line, which a bug that ignored the slope would also pass.
            expect(
                hitTest({ x: p1.time + 20, y: p1.price + 10 }, [drawing], projection, RECT),
            ).not.toBeNull();
            expect(
                hitTest({ x: p2.time + 20, y: p2.price + 10 }, [drawing], projection, RECT),
            ).not.toBeNull();
        });

        it('is not hit far from all three lines', () => {
            const drawing = store.add({ kind: 'pitchfork', anchors: fork() });
            expect(hitTest({ x: 700, y: 50 }, [drawing], projection, RECT)).toBeNull();
        });
    });

    describe('the triangle', () => {
        function tri(): [DrawingAnchor, DrawingAnchor, DrawingAnchor] {
            return [
                { time: 100, price: 100 },
                { time: 300, price: 100 },
                { time: 200, price: 300 },
            ];
        }

        it('closes the path back to its first anchor', () => {
            store.add({ kind: 'triangle', anchors: tri() });
            draw();
            expect(recording.callsTo('closePath').length).toBeGreaterThan(0);
            expect(recording.callsTo('lineTo').length).toBeGreaterThanOrEqual(2);
        });

        it('is hit inside its body, not only on an edge', () => {
            const drawing = store.add({ kind: 'triangle', anchors: tri() });
            // The centroid: well inside, on none of the three edges.
            expect(hitTest({ x: 200, y: 167 }, [drawing], projection, RECT)).not.toBeNull();
        });

        it('is not hit outside its body', () => {
            const drawing = store.add({ kind: 'triangle', anchors: tri() });
            expect(hitTest({ x: 200, y: 50 }, [drawing], projection, RECT)).toBeNull();
        });

        it('fills when asked to', () => {
            store.add({ kind: 'triangle', anchors: tri(), style: { fill: true } });
            draw();
            expect(recording.callsTo('fill').length).toBeGreaterThan(0);
        });

        it('does not fill when asked not to', () => {
            store.add({ kind: 'triangle', anchors: tri(), style: { fill: false } });
            draw();
            expect(recording.callsTo('fill')).toHaveLength(0);
        });
    });

    // One edge's length and angle come from the first two anchors, then a
    // perpendicular width from the third.
    describe('the rotated rectangle', () => {
        function rotated(): [DrawingAnchor, DrawingAnchor, DrawingAnchor] {
            return [
                { time: 100, price: 100 },
                { time: 300, price: 100 },
                { time: 300, price: 150 },
            ];
        }

        it('draws a closed four-sided shape', () => {
            store.add({ kind: 'rotatedRectangle', anchors: rotated() });
            draw();
            expect(recording.callsTo('closePath').length).toBeGreaterThan(0);
            expect(recording.callsTo('lineTo').length).toBeGreaterThanOrEqual(3);
        });

        it('is hit inside the body the three anchors describe', () => {
            const drawing = store.add({ kind: 'rotatedRectangle', anchors: rotated() });
            // Halfway along the first edge, halfway into the width.
            expect(hitTest({ x: 200, y: 125 }, [drawing], projection, RECT)).not.toBeNull();
        });

        it('is not hit outside that body', () => {
            const drawing = store.add({ kind: 'rotatedRectangle', anchors: rotated() });
            expect(hitTest({ x: 200, y: 400 }, [drawing], projection, RECT)).toBeNull();
        });

        it('is a true rectangle: opposite sides equal and angles square', () => {
            // Flat in this fixture (the first edge runs along one axis), so a
            // correct rotated rectangle's third and fourth corners read straight
            // off the width — this would fail for an implementation that drew a
            // skewed quadrilateral instead of an actual perpendicular offset.
            store.add({ kind: 'rotatedRectangle', anchors: rotated() });
            draw();

            const corners = recording
                .callsTo('lineTo')
                .slice(-2)
                .map((call) => call.args as [number, number]);
            // The far corners sit directly above the first two anchors, since the
            // base edge is horizontal and the width is vertical in this fixture.
            expect(corners[0]![1]).toBeCloseTo(150, 6);
            expect(corners[1]![1]).toBeCloseTo(150, 6);
        });
    });

    // The move between the first two anchors, replayed from the third anchor.
    describe('the projection', () => {
        function move(): [DrawingAnchor, DrawingAnchor, DrawingAnchor] {
            return [
                { time: 100, price: 100 },
                { time: 200, price: 180 },
                { time: 400, price: 50 },
            ];
        }

        it('draws the original move and a copy of it', () => {
            store.add({ kind: 'projection', anchors: move() });
            draw();
            // One stroke for the original segment, one for the projected copy.
            expect(recording.callsTo('moveTo').length).toBeGreaterThanOrEqual(2);
        });

        it('projects the same distance and direction from the third anchor', () => {
            const [a, b, c] = move();
            store.add({ kind: 'projection', anchors: [a, b, c] });
            draw();

            const second = recording.callsTo('lineTo')[1]!.args as [number, number];
            // c + (b - a): the same move, replayed from a different start.
            expect(second[0]).toBeCloseTo(c.time + (b.time - a.time), 6);
            expect(second[1]).toBeCloseTo(c.price + (b.price - a.price), 6);
        });

        it('is hit on either segment', () => {
            const [a, b, c] = move();
            const drawing = store.add({ kind: 'projection', anchors: [a, b, c] });

            expect(
                hitTest(
                    { x: (a.time + b.time) / 2, y: (a.price + b.price) / 2 },
                    [drawing],
                    projection,
                    RECT,
                ),
            ).not.toBeNull();

            const projectedMid = {
                x: c.time + (b.time - a.time) / 2,
                y: c.price + (b.price - a.price) / 2,
            };
            expect(hitTest(projectedMid, [drawing], projection, RECT)).not.toBeNull();
        });

        it('is not hit between the two segments where neither passes', () => {
            const [a, b, c] = move();
            const drawing = store.add({ kind: 'projection', anchors: [a, b, c] });
            expect(hitTest({ x: 300, y: 400 }, [drawing], projection, RECT)).toBeNull();
        });
    });

    // A least-squares fit over the closes between two anchors, with a
    // one-standard-deviation channel. The only drawing kind that needs bars
    // it was not given directly.
    describe('the regression trend', () => {
        // A projection of its own: one bar per unit of time, spread out enough
        // in pixels to stay readable, over a pane wide enough to hold a run of
        // several bars — independent of the shared fixtures' tighter scale,
        // which this tool's bar-indexed math does not share.
        const wideRect: Rect = { x: 0, y: 0, width: 2_000, height: 1_000 };
        const wideProjection: DrawingProjection = {
            timeToX: (time) => time * 50,
            priceToY: (price) => 500 - price,
            xToTime: (x) => x / 50,
            yToPrice: (y) => 500 - y,
            timeToIndex: (time) => time,
        };

        function range(): [DrawingAnchor, DrawingAnchor] {
            return [
                { time: 0, price: 0 },
                { time: 4, price: 0 },
            ];
        }

        function barsOf(closes: readonly number[]): Bar[] {
            return closes.map((close, i) => ({
                time: i,
                open: close,
                high: close,
                low: close,
                close,
                isClosed: true,
            }));
        }

        function drawRegression(
            drawing: Drawing,
            bars: readonly Bar[] | undefined,
        ): RecordingContext {
            const own = createRecordingContext();
            drawDrawings(own.ctx, {
                drawings: [drawing],
                selectedId: null,
                projection: wideProjection,
                rect: wideRect,
                locale: 'en',
                ...(bars === undefined ? {} : { bars }),
            });
            return own;
        }

        it('draws nothing when it was given no bars at all', () => {
            const drawing = store.add({ kind: 'regressionTrend', anchors: range() });
            // Not a check on the total call count: the frame still clips to its
            // rect and sets up the stroke style regardless of what any one
            // drawing does. What must not happen is an actual line.
            expect(drawRegression(drawing, undefined).callsTo('moveTo')).toHaveLength(0);
        });

        it('draws the fit once bars are supplied', () => {
            const drawing = store.add({ kind: 'regressionTrend', anchors: range() });
            expect(
                drawRegression(drawing, barsOf([10, 20, 30, 40, 50])).callsTo('moveTo').length,
            ).toBe(1);
        });

        it('draws a deviation channel around a noisy fit', () => {
            const drawing = store.add({
                kind: 'regressionTrend',
                anchors: [
                    { time: 0, price: 0 },
                    { time: 6, price: 0 },
                ],
            });
            const noisy = barsOf([100, 140, 90, 160, 80, 150, 70]);

            // The fit plus the two band lines: three strokes, not one.
            expect(drawRegression(drawing, noisy).callsTo('moveTo').length).toBeGreaterThanOrEqual(
                3,
            );
        });

        it('draws no channel around a perfectly straight run', () => {
            const drawing = store.add({ kind: 'regressionTrend', anchors: range() });
            const straight = barsOf([10, 20, 30, 40, 50]);

            // Zero spread, zero channel: a line with no scatter has nothing for a
            // deviation band to show.
            expect(drawRegression(drawing, straight).callsTo('moveTo').length).toBe(1);
        });

        it('is hit near the straight line between its own two anchors', () => {
            const [a, b] = range();
            const drawing = store.add({ kind: 'regressionTrend', anchors: [a, b] });
            const midpoint = wideProjection.timeToX((a.time + b.time) / 2);
            expect(
                hitTest(
                    { x: midpoint, y: wideProjection.priceToY(0) },
                    [drawing],
                    wideProjection,
                    wideRect,
                ),
            ).not.toBeNull();
        });
    });

    // A fan of angled lines from one anchor, each scaled against the 1x1
    // line the second anchor sets.
    describe('the Gann fan', () => {
        function fan(): [DrawingAnchor, DrawingAnchor] {
            return [
                { time: 100, price: 100 },
                { time: 300, price: 300 },
            ];
        }

        it('draws the 1x1 and the two angles either side of it by default (WP-11)', () => {
            store.add({ kind: 'gannFan', anchors: fan() });
            draw();
            expect(recording.callsTo('moveTo').length).toBe(GANN_DEFAULT_RATIOS.length);
            expect([...GANN_DEFAULT_RATIOS]).toEqual([2, 1, 1 / 2]);
        });

        it('draws one line per ratio with the full set on', () => {
            store.add({ kind: 'gannFan', anchors: fan(), style: { allAngles: true } });
            draw();
            expect(recording.callsTo('moveTo').length).toBe(GANN_RATIOS.length);
        });

        it('is hit only on the rays it draws', () => {
            const [a, b] = fan();
            const fanDefault = store.add({ kind: 'gannFan', anchors: [a, b] });
            const full = store.add({
                kind: 'gannFan',
                anchors: [a, b],
                style: { allAngles: true },
            });
            // On the 8x1 ray.
            expect(hitTest({ x: 110, y: 180 }, [fanDefault], projection, RECT)).toBeNull();
            expect(hitTest({ x: 110, y: 180 }, [full], projection, RECT)).not.toBeNull();
        });

        it('draws the 1x1 line through the second anchor itself', () => {
            const [a, b] = fan();
            store.add({ kind: 'gannFan', anchors: [a, b] });
            draw();

            // The 1x1 ratio is exactly 1, so that ray passes through b on its way
            // out of the pane — the one line a reader can check by eye.
            const oneToOne = recording
                .callsTo('lineTo')
                .map((call) => call.args as [number, number])
                .find((args) => Math.abs((args[1]! - a.price) / (args[0]! - a.time) - 1) < 1e-6);
            expect(oneToOne).toBeDefined();
        });

        it('gives each ratio its own slope', () => {
            store.add({ kind: 'gannFan', anchors: fan(), style: { allAngles: true } });
            draw();

            const slopes = recording.callsTo('lineTo').map((call) => {
                const [x, y] = call.args as [number, number];
                return (y - 100) / (x - 100);
            });
            // Nine ratios, nine different slopes — a fan that drew the same line
            // nine times would pass a count check and fail this one.
            expect(new Set(slopes.map((s) => s.toFixed(4))).size).toBe(GANN_RATIOS.length);
        });

        it('is hit on any one of its rays', () => {
            const [a, b] = fan();
            const drawing = store.add({ kind: 'gannFan', anchors: [a, b] });
            // On the 1x1 ray, past b but still inside the pane.
            expect(hitTest({ x: 350, y: 350 }, [drawing], projection, RECT)).not.toBeNull();
        });

        it('is not hit off every ray', () => {
            const [a, b] = fan();
            const drawing = store.add({ kind: 'gannFan', anchors: [a, b] });
            expect(hitTest({ x: 150, y: 390 }, [drawing], projection, RECT)).toBeNull();
        });
    });

    // A labelled path through the wave's turning points: impulse counts 0
    // through 5, correction names 0, A, B, C.
    describe('Elliott wave tools', () => {
        it('labels an impulse wave 0 through 5', () => {
            store.add({ kind: 'elliottImpulse', anchors: anchors(6) });
            draw();

            const labels = textsDrawn();
            for (const label of ['0', '1', '2', '3', '4', '5']) {
                expect(labels, label).toContain(label);
            }
        });

        it('joins every anchor of an impulse wave, not only the ends', () => {
            store.add({ kind: 'elliottImpulse', anchors: anchors(6) });
            draw();
            // Five segments joining six points.
            expect(recording.callsTo('lineTo').length).toBe(5);
        });

        it('is hit on any segment of an impulse wave', () => {
            const points = anchors(6);
            const drawing = store.add({ kind: 'elliottImpulse', anchors: points });
            // On the third segment, which a tool that only tested the ends would
            // miss.
            const mid = points[3]!;
            expect(
                hitTest({ x: mid.time, y: mid.price }, [drawing], projection, RECT),
            ).not.toBeNull();
        });

        it('labels a correction wave 0, A, B, C', () => {
            store.add({ kind: 'elliottCorrection', anchors: anchors(4) });
            draw();

            const labels = textsDrawn();
            for (const label of ['0', 'A', 'B', 'C']) {
                expect(labels, label).toContain(label);
            }
        });

        it('joins every anchor of a correction wave', () => {
            store.add({ kind: 'elliottCorrection', anchors: anchors(4) });
            draw();
            expect(recording.callsTo('lineTo').length).toBe(3);
        });
    });

    // The same labelled-path shape as an Elliott wave, with harmonic names.
    // XABCD covers Gartley, Bat, Butterfly, Crab and Cypher, which all share
    // this five-point shape and differ only in the ratios between legs.
    describe('harmonic patterns', () => {
        it('labels an ABCD pattern A, B, C, D', () => {
            store.add({ kind: 'harmonicABCD', anchors: anchors(4) });
            draw();

            const labels = textsDrawn();
            for (const label of ['A', 'B', 'C', 'D']) {
                expect(labels, label).toContain(label);
            }
        });

        it('joins every anchor of an ABCD pattern', () => {
            store.add({ kind: 'harmonicABCD', anchors: anchors(4) });
            draw();
            expect(recording.callsTo('lineTo').length).toBe(3);
        });

        it('labels an XABCD pattern X, A, B, C, D', () => {
            store.add({ kind: 'harmonicXABCD', anchors: anchors(5) });
            draw();

            const labels = textsDrawn();
            for (const label of ['X', 'A', 'B', 'C', 'D']) {
                expect(labels, label).toContain(label);
            }
        });

        it('joins every anchor of an XABCD pattern', () => {
            store.add({ kind: 'harmonicXABCD', anchors: anchors(5) });
            draw();
            expect(recording.callsTo('lineTo').length).toBe(4);
        });

        it('is hit on any segment, not only the ends', () => {
            const points = anchors(5);
            const drawing = store.add({ kind: 'harmonicXABCD', anchors: points });
            const mid = points[2]!;
            expect(
                hitTest({ x: mid.time, y: mid.price }, [drawing], projection, RECT),
            ).not.toBeNull();
        });
    });

    describe('text and callout', () => {
        it('a callout draws a box behind its text', () => {
            store.add({ kind: 'callout', anchors: anchors(2), text: 'support' });
            draw();
            expect(recording.callsTo('fillText').length).toBeGreaterThan(0);
            expect(
                recording.callsTo('rect').length + recording.callsTo('roundRect').length,
            ).toBeGreaterThan(0);
        });

        it('a callout with no text still draws its pointer, unlike a bare note', () => {
            store.add({ kind: 'callout', anchors: anchors(2), text: '' });
            draw();
            expect(recording.callsTo('stroke').length).toBeGreaterThan(0);
        });
    });
    describe('the Schiff pitchfork family', () => {
        function fork(): [DrawingAnchor, DrawingAnchor, DrawingAnchor] {
            return [
                { time: 100, price: 100 },
                { time: 300, price: 150 },
                { time: 300, price: 250 },
            ];
        }

        it("a Schiff pitchfork's median starts at the midpoint of the first two anchors", () => {
            store.add({ kind: 'pitchforkSchiff', anchors: fork() });
            draw();
            const [startX, startY] = recording.callsTo('moveTo')[0]!.args as [number, number];
            expect(startX).toBeCloseTo(200, 6);
            expect(startY).toBeCloseTo(125, 6);
        });

        it("a modified Schiff pitchfork's median aims at the third anchor directly", () => {
            store.add({ kind: 'pitchforkModifiedSchiff', anchors: fork() });
            draw();
            const [fromX, fromY] = recording.callsTo('moveTo')[0]!.args as [number, number];
            const [toX, toY] = recording.callsTo('lineTo')[0]!.args as [number, number];
            const slope = (toY - fromY) / (toX - fromX);
            // From (200, 125) toward (300, 250): rise 125 over run 100.
            expect(fromX).toBeCloseTo(200, 6);
            expect(fromY).toBeCloseTo(125, 6);
            expect(slope).toBeCloseTo(1.25, 6);
        });

        it("an inside pitchfork's median starts at the third anchor", () => {
            store.add({ kind: 'pitchforkInside', anchors: fork() });
            draw();
            const [startX, startY] = recording.callsTo('moveTo')[0]!.args as [number, number];
            expect(startX).toBeCloseTo(300, 6);
            expect(startY).toBeCloseTo(250, 6);
        });

        it('every Schiff-family member is hit near its own median', () => {
            for (const kind of [
                'pitchforkSchiff',
                'pitchforkModifiedSchiff',
                'pitchforkInside',
            ] as const) {
                const own = new DrawingStore();
                const drawing = own.add({ kind, anchors: fork() });
                const ownRecording = createRecordingContext();
                drawDrawings(ownRecording.ctx, {
                    drawings: own.all(),
                    selectedId: null,
                    projection,
                    rect: RECT,
                    locale: 'en',
                });
                const [fromX, fromY] = ownRecording.callsTo('moveTo')[0]!.args as [number, number];
                expect(
                    hitTest({ x: fromX + 5, y: fromY + 1 }, [drawing], projection, RECT),
                    kind,
                ).not.toBeNull();
            }
        });
    });

    // All three read off Canvas's quadratic and cubic curve primitives.
    describe('arc, curve and double curve', () => {
        it('an arc bulges through the midpoint its own chord implies', () => {
            // A flat 200-wide chord; a quarter of that is the bulge this engine
            // chose, so the curve's own midpoint sits 50px off the chord.
            store.add({
                kind: 'arc',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 300, price: 100 },
                ],
            });
            draw();
            const [controlX, controlY] = recording.callsTo('quadraticCurveTo')[0]!.args as number[];
            // The control point that makes a quadratic pass through (200, 150) at
            // its own midpoint, given endpoints (100, 100) and (300, 100).
            expect(controlX).toBeCloseTo(200, 6);
            expect(controlY).toBeCloseTo(200, 6);
        });

        it('an arc is hit near the bulge, not only on the straight chord', () => {
            const drawing = store.add({
                kind: 'arc',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 300, price: 100 },
                ],
            });
            // The chord's own midpoint in y (100) is nowhere near the curve once
            // it has bulged 50px away from it.
            expect(hitTest({ x: 200, y: 150 }, [drawing], projection, RECT)).not.toBeNull();
            expect(hitTest({ x: 200, y: 100 }, [drawing], projection, RECT)).toBeNull();
        });

        it('a curve passes its middle anchor to Canvas as the control point, not a point it is drawn through', () => {
            store.add({
                kind: 'curve',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 200, price: 50 },
                    { time: 300, price: 100 },
                ],
            });
            draw();
            expect(recording.callsTo('quadraticCurveTo')[0]!.args).toEqual([200, 50, 300, 100]);
        });

        it('a curve is hit along its own bow, not the straight line between its ends', () => {
            const drawing = store.add({
                kind: 'curve',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 200, price: 50 },
                    { time: 300, price: 100 },
                ],
            });
            // B(0.5) for this control point is (200, 75) — on the bow, well off
            // the straight line between the two ends.
            expect(hitTest({ x: 200, y: 75 }, [drawing], projection, RECT)).not.toBeNull();
        });

        it('a double curve passes both middle anchors to Canvas as its two cubic control points', () => {
            store.add({
                kind: 'doubleCurve',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 150, price: 50 },
                    { time: 250, price: 150 },
                    { time: 300, price: 100 },
                ],
            });
            draw();
            expect(recording.callsTo('bezierCurveTo')[0]!.args).toEqual([
                150, 50, 250, 150, 300, 100,
            ]);
        });

        it('a double curve is hit along its own path', () => {
            const drawing = store.add({
                kind: 'doubleCurve',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 150, price: 50 },
                    { time: 250, price: 150 },
                    { time: 300, price: 100 },
                ],
            });
            // B(0.5) for a cubic with these four points is exactly (200, 100).
            expect(hitTest({ x: 200, y: 100 }, [drawing], projection, RECT)).not.toBeNull();
            expect(hitTest({ x: 600, y: 600 }, [drawing], projection, RECT)).toBeNull();
        });
    });

    // A box grids its rectangle at eighths; a square grids it at equal cells;
    // angles are rays at the arctangent of each Gann ratio from one anchor.
    describe('Gann box, square and angles', () => {
        function corners(): [DrawingAnchor, DrawingAnchor] {
            return [
                { time: 100, price: 100 },
                { time: 500, price: 300 },
            ];
        }

        it('a Gann box grids both axes at eighths, plus both diagonals', () => {
            store.add({ kind: 'gannBox', anchors: corners() });
            draw();
            // Nine vertical lines, nine horizontal lines, two diagonals.
            expect(recording.callsTo('moveTo').length).toBe(20);
        });

        it("a Gann box's midline sits exactly halfway across its rectangle", () => {
            store.add({ kind: 'gannBox', anchors: corners() });
            draw();
            const halfway = recording
                .callsTo('lineTo')
                .map((call) => call.args as [number, number])
                .find((args) => Math.abs(args[0]! - 300) < 1e-6);
            expect(halfway).toBeDefined();
        });

        it('a Gann box is hit inside its own rectangle', () => {
            const drawing = store.add({ kind: 'gannBox', anchors: corners() });
            expect(hitTest({ x: 300, y: 200 }, [drawing], projection, RECT)).not.toBeNull();
        });

        it('a Gann square divides its shorter side into equal cells, both ways', () => {
            store.add({ kind: 'gannSquare', anchors: corners() });
            draw();
            // Shorter side is the 200-tall price span; four equal divisions make
            // 50px cells, which land on nine vertical and five horizontal lines
            // across this particular rectangle.
            expect(recording.callsTo('moveTo').length).toBe(14);
        });

        it("a Gann square's cells are the same size on both axes", () => {
            store.add({ kind: 'gannSquare', anchors: corners() });
            draw();
            const moves = recording.callsTo('moveTo').map((call) => call.args as [number, number]);
            const lines = recording.callsTo('lineTo').map((call) => call.args as [number, number]);

            // A vertical line's moveTo and lineTo share an x; a horizontal line's
            // share a y. Sorted, each kind's own coordinate should step by the
            // same 50px cell.
            const verticalXs = moves
                .filter((move, i) => move[0] === lines[i]![0])
                .map((move) => move[0])
                .sort((a, b) => a - b);
            const horizontalYs = moves
                .filter((move, i) => move[1] === lines[i]![1])
                .map((move) => move[1])
                .sort((a, b) => a - b);

            const gaps = (values: number[]): Set<number> =>
                new Set(values.slice(1).map((value, i) => Math.round(value - values[i]!)));

            expect(gaps(verticalXs)).toEqual(new Set([50]));
            expect(gaps(horizontalYs)).toEqual(new Set([50]));
        });

        it('Gann angles draws the 1x1 and its two neighbours by default, mirrored (WP-11)', () => {
            store.add({ kind: 'gannAngles', anchors: [{ time: 200, price: 200 }] });
            draw();
            expect(recording.callsTo('moveTo').length).toBe(GANN_DEFAULT_RATIOS.length * 2);
        });

        it('Gann angles draws two rays per ratio with the full set on', () => {
            store.add({
                kind: 'gannAngles',
                anchors: [{ time: 200, price: 200 }],
                style: { allAngles: true },
            });
            draw();
            expect(recording.callsTo('moveTo').length).toBe(GANN_RATIOS.length * 2);
        });

        it('each Gann angle ray carries its own ratio as a slope, positive and negative', () => {
            store.add({
                kind: 'gannAngles',
                anchors: [{ time: 200, price: 200 }],
                style: { allAngles: true },
            });
            draw();
            const slopes = recording
                .callsTo('lineTo')
                .map((call) => call.args as [number, number])
                .map(([x, y]) => (y - 200) / (x - 200));
            for (const ratio of GANN_RATIOS) {
                expect(
                    slopes.some((slope) => Math.abs(slope - ratio) < 1e-6),
                    `+${ratio}`,
                ).toBe(true);
                expect(
                    slopes.some((slope) => Math.abs(slope + ratio) < 1e-6),
                    `-${ratio}`,
                ).toBe(true);
            }
        });

        it('is hit on one of the Gann angle rays', () => {
            const drawing = store.add({ kind: 'gannAngles', anchors: [{ time: 200, price: 200 }] });
            // The 1x1 ray: slope exactly 1 from the anchor.
            expect(hitTest({ x: 250, y: 250 }, [drawing], projection, RECT)).not.toBeNull();
        });
    });

    // The same labelled-path machinery as impulse and correction waves: the
    // triangle uses A-through-E, the combination uses 0-W-X-Y.
    describe('Elliott triangle and combination', () => {
        it('labels a triangle wave A through E', () => {
            store.add({ kind: 'elliottTriangle', anchors: anchors(5) });
            draw();
            const labels = textsDrawn();
            for (const label of ['A', 'B', 'C', 'D', 'E']) {
                expect(labels, label).toContain(label);
            }
        });

        it('joins every anchor of a triangle wave', () => {
            store.add({ kind: 'elliottTriangle', anchors: anchors(5) });
            draw();
            expect(recording.callsTo('lineTo').length).toBe(4);
        });

        it('labels a combination wave 0, W, X, Y', () => {
            store.add({ kind: 'elliottCombination', anchors: anchors(4) });
            draw();
            const labels = textsDrawn();
            for (const label of ['0', 'W', 'X', 'Y']) {
                expect(labels, label).toContain(label);
            }
        });

        it('is hit on any segment of a combination wave', () => {
            const points = anchors(4);
            const drawing = store.add({ kind: 'elliottCombination', anchors: points });
            const mid = points[2]!;
            expect(
                hitTest({ x: mid.time, y: mid.price }, [drawing], projection, RECT),
            ).not.toBeNull();
        });
    });

    // Three Drives is the same labelled path as every other harmonic tool;
    // Head & Shoulders adds a neckline between its two troughs.
    describe('Three Drives and Head & Shoulders', () => {
        it('labels a Three Drives pattern 0, 1, A, 2, B, 3', () => {
            store.add({ kind: 'harmonicThreeDrives', anchors: anchors(6) });
            draw();
            const labels = textsDrawn();
            for (const label of ['0', '1', 'A', '2', 'B', '3']) {
                expect(labels, label).toContain(label);
            }
        });

        it('joins every anchor of a Three Drives pattern', () => {
            store.add({ kind: 'harmonicThreeDrives', anchors: anchors(6) });
            draw();
            expect(recording.callsTo('lineTo').length).toBe(5);
        });

        it("numbers a Head & Shoulders pattern's seven points", () => {
            store.add({ kind: 'harmonicHeadShoulders', anchors: anchors(7) });
            draw();
            const labels = textsDrawn();
            for (const label of ['1', '2', '3', '4', '5', '6', '7']) {
                expect(labels, label).toContain(label);
            }
        });

        it('draws a neckline between the two troughs, not only the shoulder path', () => {
            const points = anchors(7);
            store.add({ kind: 'harmonicHeadShoulders', anchors: points });
            draw();
            // The path alone joins seven points with six segments; the neckline
            // between points 2 and 6 is the seventh, and it is that pair
            // specifically — not merely a seventh segment to anywhere.
            const lineTos = recording
                .callsTo('lineTo')
                .map((call) => call.args as [number, number]);
            expect(lineTos.length).toBe(7);
            const second = points[1]!;
            const sixth = points[5]!;
            const neckStart = recording.callsTo('moveTo').at(-1)!.args as [number, number];
            expect(neckStart[0]).toBeCloseTo(second.time, 6);
            expect(neckStart[1]).toBeCloseTo(second.price, 6);
            const neckEnd = lineTos.at(-1)!;
            expect(neckEnd[0]).toBeCloseTo(sixth.time, 6);
            expect(neckEnd[1]).toBeCloseTo(sixth.price, 6);
        });

        it('is hit on the neckline, not only on the shoulder path', () => {
            const points = anchors(7);
            const drawing = store.add({ kind: 'harmonicHeadShoulders', anchors: points });
            const neckMidpoint = {
                time: (points[1]!.time + points[5]!.time) / 2,
                price: (points[1]!.price + points[5]!.price) / 2,
            };
            expect(
                hitTest(
                    { x: neckMidpoint.time, y: neckMidpoint.price },
                    [drawing],
                    projection,
                    RECT,
                ),
            ).not.toBeNull();
        });
    });
});

describe('line styles', () => {
    it('names a solid, a dashed and a dotted style', () => {
        expect(LINE_STYLES).toEqual(['solid', 'dashed', 'dotted']);
    });

    it('solid has an empty dash pattern', () => {
        expect(dashPattern('solid', 1)).toEqual([]);
    });

    it('dashed and dotted differ', () => {
        expect(dashPattern('dashed', 1)).not.toEqual(dashPattern('dotted', 1));
    });

    it('scales the pattern with the line width, so a thick dash stays readable', () => {
        const thin = dashPattern('dashed', 1);
        const thick = dashPattern('dashed', 3);
        expect(thick[0]!).toBeGreaterThan(thin[0]!);
    });
});

describe('style depth', () => {
    let store: DrawingStore;
    let recording: RecordingContext;

    beforeEach(() => {
        store = new DrawingStore();
        recording = createRecordingContext();
    });

    function draw(): void {
        drawDrawings(recording.ctx, {
            drawings: store.all(),
            selectedId: null,
            projection,
            rect: RECT,
            locale: 'en',
        });
    }

    it('applies the dash pattern of the chosen line style', () => {
        store.add({
            kind: 'trendline',
            anchors: anchors(2),
            style: { lineStyle: 'dashed' },
        });
        draw();
        const dashes = recording.callsTo('setLineDash').map((call) => call.args[0]);
        expect(dashes.some((pattern) => Array.isArray(pattern) && pattern.length > 0)).toBe(true);
    });

    it('applies opacity through the global alpha', () => {
        store.add({ kind: 'trendline', anchors: anchors(2), style: { opacity: 0.4 } });
        draw();
        expect(recording.assignmentsTo('globalAlpha')).toContain(0.4);
    });

    it('restores full opacity afterwards, so the next drawing is unaffected', () => {
        store.add({ kind: 'trendline', anchors: anchors(2), style: { opacity: 0.4 } });
        store.add({ kind: 'trendline', anchors: anchors(2) });
        draw();
        expect(recording.assignmentsTo('globalAlpha').at(-1)).toBe(1);
    });

    it('uses the configured font size for text', () => {
        store.add({ kind: 'text', anchors: anchors(1), text: 'x', style: { fontSize: 18 } });
        draw();
        expect(recording.assignmentsTo('font').some((font) => String(font).includes('18px'))).toBe(
            true,
        );
    });

    it('defaults every optional style field rather than leaving it undefined', () => {
        const drawing = store.add({ kind: 'trendline', anchors: anchors(2) });
        expect(drawing.style.lineStyle).toBe('solid');
        expect(drawing.style.opacity).toBe(1);
        expect(drawing.style.fill).toBe(true);
    });
});
