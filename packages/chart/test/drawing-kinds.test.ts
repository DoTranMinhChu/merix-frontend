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

/** Thời gian là x, giá là y, để đọc phép thử như toạ độ. */
const projection: DrawingProjection = {
    timeToX: (time) => RECT.x + time,
    priceToY: (price) => RECT.y + price,
    xToTime: (x) => x - RECT.x,
    yToPrice: (y) => y - RECT.y,
    // Thời gian tuyến tính: một nến là một bước.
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

/** Chỉ `regressionTrend` cần nến. */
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
            // Hai neo phải rơi vào hai nến khác nhau, mà bộ neo chung thì quá sát.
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
                        // Chỉ `regressionTrend` cần.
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
            // Thân và hai nét đầu mũi tên.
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

            // Hai đường của kênh song song có cùng độ dốc; ở đây phải khác.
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
            // Giữa hai đường, không nằm trên đường nào.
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

            // Hai biên và ít nhất một mức ở giữa.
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
            // Giữa hai biên, không trúng đường mảnh nào.
            expect(hitTest({ x: 200, y: 200 }, [drawing], projection, RECT)).not.toBeNull();
        });
    });

    // Hai neo đầu cho khoảng gốc; các đường sau ở bội Fibonacci của nó.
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

            // Khoảng cách phải tăng dần, không đều.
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
            // Vùng thứ hai (cách 2 đơn vị), không phải neo đầu.
            expect(hitTest({ x: 200, y: 50 }, [drawing], projection, RECT)).not.toBeNull();
        });
    });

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

    // Đường giữa qua trung điểm của neo 2 và 3, và hai đường song song qua hai neo ấy.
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
            // Ba đường cùng độ dốc.
            expect(slopes[1]).toBeCloseTo(slopes[0]!, 3);
            expect(slopes[2]).toBeCloseTo(slopes[0]!, 3);
        });

        it('is hit on the median or on either tooth', () => {
            const [p0, p1, p2] = fork();
            const drawing = store.add({ kind: 'pitchfork', anchors: [p0, p1, p2] });

            // Lấy điểm xa hơn dọc theo hướng của từng răng, để bắt lỗi bỏ qua độ dốc.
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
            // Trọng tâm: bên trong, không trên cạnh nào.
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
            // Giữa cạnh đầu, giữa bề rộng.
            expect(hitTest({ x: 200, y: 125 }, [drawing], projection, RECT)).not.toBeNull();
        });

        it('is not hit outside that body', () => {
            const drawing = store.add({ kind: 'rotatedRectangle', anchors: rotated() });
            expect(hitTest({ x: 200, y: 400 }, [drawing], projection, RECT)).toBeNull();
        });

        it('is a true rectangle: opposite sides equal and angles square', () => {
            // Cạnh đầu nằm ngang nên góc 3 và 4 đọc thẳng từ bề rộng; hình bình hành lệch sẽ sai ở
            // đây.
            store.add({ kind: 'rotatedRectangle', anchors: rotated() });
            draw();

            const corners = recording
                .callsTo('lineTo')
                .slice(-2)
                .map((call) => call.args as [number, number]);
            // Hai góc xa nằm thẳng trên hai neo đầu.
            expect(corners[0]![1]).toBeCloseTo(150, 6);
            expect(corners[1]![1]).toBeCloseTo(150, 6);
        });
    });

    // Đoạn giữa hai neo đầu, lặp lại từ neo thứ ba.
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
            // Một nét cho đoạn gốc, một nét cho bản lặp.
            expect(recording.callsTo('moveTo').length).toBeGreaterThanOrEqual(2);
        });

        it('projects the same distance and direction from the third anchor', () => {
            const [a, b, c] = move();
            store.add({ kind: 'projection', anchors: [a, b, c] });
            draw();

            const second = recording.callsTo('lineTo')[1]!.args as [number, number];
            // c + (b - a).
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

    // Loại hình duy nhất cần nến truyền riêng.
    describe('the regression trend', () => {
        // Phép chiếu riêng: một nến mỗi đơn vị thời gian, đủ rộng để chứa nhiều nến.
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
            // Không đếm tổng lời gọi, vì khung hình luôn đặt vùng cắt và kiểu nét; chỉ không được
            // có đường nào.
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

            // Đường khớp và hai đường dải.
            expect(drawRegression(drawing, noisy).callsTo('moveTo').length).toBeGreaterThanOrEqual(
                3,
            );
        });

        it('draws no channel around a perfectly straight run', () => {
            const drawing = store.add({ kind: 'regressionTrend', anchors: range() });
            const straight = barsOf([10, 20, 30, 40, 50]);

            // Không có độ lệch thì không có dải.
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

    // Mỗi tia có độ dốc theo tỉ lệ với đường 1x1 tới neo sau.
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
            // Trên tia 8x1.
            expect(hitTest({ x: 110, y: 180 }, [fanDefault], projection, RECT)).toBeNull();
            expect(hitTest({ x: 110, y: 180 }, [full], projection, RECT)).not.toBeNull();
        });

        it('draws the 1x1 line through the second anchor itself', () => {
            const [a, b] = fan();
            store.add({ kind: 'gannFan', anchors: [a, b] });
            draw();

            // Tia 1x1 đi qua b.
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
            // Chín độ dốc khác nhau, không chỉ chín đường.
            expect(new Set(slopes.map((s) => s.toFixed(4))).size).toBe(GANN_RATIOS.length);
        });

        it('is hit on any one of its rays', () => {
            const [a, b] = fan();
            const drawing = store.add({ kind: 'gannFan', anchors: [a, b] });
            // Trên tia 1x1, quá b nhưng còn trong khung.
            expect(hitTest({ x: 350, y: 350 }, [drawing], projection, RECT)).not.toBeNull();
        });

        it('is not hit off every ray', () => {
            const [a, b] = fan();
            const drawing = store.add({ kind: 'gannFan', anchors: [a, b] });
            expect(hitTest({ x: 150, y: 390 }, [drawing], projection, RECT)).toBeNull();
        });
    });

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
            expect(recording.callsTo('lineTo').length).toBe(5);
        });

        it('is hit on any segment of an impulse wave', () => {
            const points = anchors(6);
            const drawing = store.add({ kind: 'elliottImpulse', anchors: points });
            // Trên đoạn thứ ba, không phải hai đầu.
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

    // Các mẫu năm điểm chỉ khác nhau ở tỉ lệ nên dùng chung một loại.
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
            // Từ (200, 125) tới (300, 250).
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

    // Cả ba dựa trên Bezier bậc hai và bậc ba của canvas.
    describe('arc, curve and double curve', () => {
        it('an arc bulges through the midpoint its own chord implies', () => {
            // Dây cung rộng 200, phồng một phần tư: đỉnh cách dây cung 50px.
            store.add({
                kind: 'arc',
                anchors: [
                    { time: 100, price: 100 },
                    { time: 300, price: 100 },
                ],
            });
            draw();
            const [controlX, controlY] = recording.callsTo('quadraticCurveTo')[0]!.args as number[];
            // Điểm điều khiển để đường bậc hai qua (200, 150) ở giữa, với hai đầu (100, 100) và
            // (300, 100).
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
            // Trung điểm của dây cung cách đường cong 50px.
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
            // B(0.5) là (200, 75), xa đoạn thẳng nối hai đầu.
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
            // B(0.5) của đường bậc ba này là (200, 100).
            expect(hitTest({ x: 200, y: 100 }, [drawing], projection, RECT)).not.toBeNull();
            expect(hitTest({ x: 600, y: 600 }, [drawing], projection, RECT)).toBeNull();
        });
    });

    // `gannBox` chia tám, `gannSquare` chia ô vuông, `gannAngles` là các tia từ một neo.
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
            // Chín đường dọc, chín đường ngang, hai đường chéo.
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
            // Cạnh ngắn 200 chia bốn thành ô 50px: chín đường dọc và năm đường ngang.
            expect(recording.callsTo('moveTo').length).toBe(14);
        });

        it("a Gann square's cells are the same size on both axes", () => {
            store.add({ kind: 'gannSquare', anchors: corners() });
            draw();
            const moves = recording.callsTo('moveTo').map((call) => call.args as [number, number]);
            const lines = recording.callsTo('lineTo').map((call) => call.args as [number, number]);

            // Đường dọc có hai đầu cùng x, đường ngang cùng y; mỗi loại cách đều 50px.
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
            // Tia 1x1.
            expect(hitTest({ x: 250, y: 250 }, [drawing], projection, RECT)).not.toBeNull();
        });
    });

    // Tam giác dùng nhãn A tới E, tổ hợp dùng 0-W-X-Y.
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

    // `harmonicHeadShoulders` có thêm đường cổ giữa hai đáy.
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
            // Bảy điểm nối bằng sáu đoạn; đoạn thứ bảy phải là đường cổ giữa điểm 2 và 6.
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
