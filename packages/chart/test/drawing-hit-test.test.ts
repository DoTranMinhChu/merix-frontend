import { beforeEach, describe, expect, it } from 'vitest';
import { DrawingStore } from '../src/drawings/store.js';
import {
    hitTest,
    HANDLE_RADIUS,
    MOUSE_TOLERANCE,
    TOUCH_TOLERANCE,
} from '../src/drawings/hit-test.js';
import type { DrawingProjection } from '../src/drawings/projection.js';
import type { Drawing, DrawingAnchor } from '../src/drawings/types.js';
import type { Rect } from '../src/types.js';

const RECT: Rect = { x: 0, y: 0, width: 800, height: 400 };

/** Một đơn vị thời gian là một px và giá là y, để đọc phép thử như toạ độ. */
const projection: DrawingProjection = {
    timeToX: (time) => RECT.x + time,
    priceToY: (price) => RECT.y + price,
    xToTime: (x) => x - RECT.x,
    yToPrice: (y) => y - RECT.y,
    // Thời gian tuyến tính: một nến là một bước.
    timeToIndex: (time: number) => time / 1_000,
};

function at(time: number, price: number): DrawingAnchor {
    return { time, price };
}

describe('hitTest', () => {
    let store: DrawingStore;

    function drawings(): readonly Drawing[] {
        return store.all();
    }

    beforeEach(() => {
        store = new DrawingStore();
    });

    describe('trendline', () => {
        let line: Drawing;

        beforeEach(() => {
            line = store.add({ kind: 'trendline', anchors: [at(100, 100), at(300, 300)] });
        });

        it('hits a point on the segment', () => {
            expect(hitTest({ x: 200, y: 200 }, drawings(), projection, RECT)?.drawingId).toBe(
                line.id,
            );
        });

        it('hits a point within the tolerance of the segment', () => {
            expect(hitTest({ x: 200, y: 203 }, drawings(), projection, RECT)?.drawingId).toBe(
                line.id,
            );
        });

        it('misses a point beyond the tolerance', () => {
            expect(hitTest({ x: 200, y: 260 }, drawings(), projection, RECT)).toBeNull();
        });

        it('misses a point on the infinite line but past the segment', () => {
            // Thẳng hàng với đường và trong khung, nhưng quá neo thứ hai: đoạn thẳng dừng ở đó.
            expect(hitTest({ x: 380, y: 380 }, drawings(), projection, RECT)).toBeNull();
        });

        it('reports the handle index when the pointer is on an anchor', () => {
            expect(hitTest({ x: 100, y: 100 }, drawings(), projection, RECT)).toEqual({
                drawingId: line.id,
                handle: 0,
            });
            expect(hitTest({ x: 300, y: 300 }, drawings(), projection, RECT)?.handle).toBe(1);
        });

        it('prefers a handle over the body when both are under the pointer', () => {
            const result = hitTest(
                { x: 100 + HANDLE_RADIUS - 1, y: 100 },
                drawings(),
                projection,
                RECT,
            );
            expect(result?.handle).toBe(0);
        });

        it('reports a null handle when only the body is hit', () => {
            expect(hitTest({ x: 200, y: 200 }, drawings(), projection, RECT)?.handle).toBeNull();
        });
    });

    describe('ray', () => {
        it('hits beyond its second anchor, unlike a trendline', () => {
            const ray = store.add({ kind: 'ray', anchors: [at(100, 100), at(300, 300)] });
            expect(hitTest({ x: 380, y: 380 }, drawings(), projection, RECT)?.drawingId).toBe(
                ray.id,
            );
        });

        it('does not hit behind its first anchor', () => {
            store.add({ kind: 'ray', anchors: [at(100, 100), at(300, 300)] });
            expect(hitTest({ x: 50, y: 50 }, drawings(), projection, RECT)).toBeNull();
        });
    });

    describe('horizontal and vertical', () => {
        it('hits a horizontal line anywhere along the pane width', () => {
            const line = store.add({ kind: 'horizontal', anchors: [at(100, 200)] });
            for (const x of [0, 400, RECT.width]) {
                expect(hitTest({ x, y: 200 }, drawings(), projection, RECT)?.drawingId).toBe(
                    line.id,
                );
            }
        });

        it('misses a horizontal line at a different price', () => {
            store.add({ kind: 'horizontal', anchors: [at(100, 200)] });
            expect(hitTest({ x: 400, y: 260 }, drawings(), projection, RECT)).toBeNull();
        });

        it('hits a vertical line anywhere down the pane height', () => {
            const line = store.add({ kind: 'vertical', anchors: [at(250, 100)] });
            for (const y of [0, 200, RECT.height]) {
                expect(hitTest({ x: 250, y }, drawings(), projection, RECT)?.drawingId).toBe(
                    line.id,
                );
            }
        });
    });

    describe('fibonacci and text', () => {
        it('hits the box of a fibonacci retracement', () => {
            const fib = store.add({ kind: 'fib', anchors: [at(100, 100), at(300, 300)] });
            expect(hitTest({ x: 200, y: 100 }, drawings(), projection, RECT)?.drawingId).toBe(
                fib.id,
            );
        });

        it("hits near a text annotation's anchor", () => {
            const text = store.add({ kind: 'text', anchors: [at(200, 200)], text: 'note' });
            expect(hitTest({ x: 204, y: 202 }, drawings(), projection, RECT)?.drawingId).toBe(
                text.id,
            );
        });
    });

    describe('ordering and state', () => {
        it('prefers the topmost drawing when several overlap', () => {
            store.add({ kind: 'horizontal', anchors: [at(100, 200)] });
            const top = store.add({ kind: 'horizontal', anchors: [at(100, 200)] });
            expect(hitTest({ x: 400, y: 200 }, drawings(), projection, RECT)?.drawingId).toBe(
                top.id,
            );
        });

        it('never hits a hidden drawing', () => {
            const line = store.add({ kind: 'horizontal', anchors: [at(100, 200)] });
            store.update(line.id, { visible: false });
            expect(hitTest({ x: 400, y: 200 }, drawings(), projection, RECT)).toBeNull();
        });

        it("still hits a locked drawing's body", () => {
            const line = store.add({ kind: 'horizontal', anchors: [at(100, 200)] });
            store.update(line.id, { locked: true });
            expect(hitTest({ x: 400, y: 200 }, drawings(), projection, RECT)?.drawingId).toBe(
                line.id,
            );
        });

        it('never reports a handle on a locked drawing', () => {
            const line = store.add({ kind: 'trendline', anchors: [at(100, 100), at(300, 300)] });
            store.update(line.id, { locked: true });
            expect(hitTest({ x: 100, y: 100 }, drawings(), projection, RECT)?.handle).toBeNull();
        });

        it('returns null when there are no drawings', () => {
            expect(hitTest({ x: 200, y: 200 }, [], projection, RECT)).toBeNull();
        });

        it('returns null outside the rect', () => {
            store.add({ kind: 'horizontal', anchors: [at(100, 200)] });
            expect(hitTest({ x: 400, y: 900 }, drawings(), projection, RECT)).toBeNull();
        });
    });

    describe('cost', () => {
        // Đếm số lần gọi phép chiếu thay vì đo thời gian.
        it('looks at no more drawings than exist', () => {
            let examined = 0;
            const counting = {
                ...projection,
                priceToY: (price: number) => {
                    examined += 1;
                    return projection.priceToY(price);
                },
            };

            for (let i = 0; i < 500; i += 1) {
                store.add({ kind: 'horizontal', anchors: [at(100, i) as DrawingAnchor] });
            }

            hitTest({ x: 400, y: 250 }, drawings(), counting, RECT);

            // Vài lần mỗi hình; hàng nghìn lần nghĩa là đã duyệt cả chuỗi nến.
            expect(examined).toBeLessThanOrEqual(500 * 4);
        });

        it('costs the same whatever the series behind it holds', () => {
            // Phép chiếu được gọi một lần cho mỗi neo.
            store.add({ kind: 'horizontal', anchors: [at(100, 200) as DrawingAnchor] });

            let short = 0;
            let long = 0;
            const counter = (tally: () => void) => ({
                ...projection,
                priceToY: (price: number) => {
                    tally();
                    return projection.priceToY(price);
                },
            });

            hitTest(
                { x: 400, y: 250 },
                drawings(),
                counter(() => (short += 1)),
                RECT,
            );
            hitTest(
                { x: 400, y: 250 },
                drawings(),
                counter(() => (long += 1)),
                {
                    ...RECT,
                    width: RECT.width * 100,
                },
            );

            expect(long).toBe(short);
        });
    });
    describe('finger-sized tolerance', () => {
        let line: Drawing;

        beforeEach(() => {
            line = store.add({ kind: 'trendline', anchors: [at(100, 100), at(300, 300)] });
        });

        it('leaves the mouse as precise as it was', () => {
            // Px.
            expect(MOUSE_TOLERANCE).toEqual({ line: 6, handle: HANDLE_RADIUS + 3, slop: 3 });
            expect(hitTest({ x: 200, y: 215 }, drawings(), projection, RECT)).toBeNull();
        });

        it("reaches a line from a fingertip's width away", () => {
            // Thấp hơn đoạn 15px là cách nó khoảng 10,6px; 30px là khoảng 21,2px.
            expect(
                hitTest({ x: 200, y: 230 }, drawings(), projection, RECT, TOUCH_TOLERANCE)
                    ?.drawingId,
            ).toBe(line.id);
            expect(
                hitTest({ x: 200, y: 240 }, drawings(), projection, RECT, TOUCH_TOLERANCE),
            ).toBeNull();
        });

        it('grabs a handle from 15px off it', () => {
            const hit = hitTest({ x: 315, y: 300 }, drawings(), projection, RECT, TOUCH_TOLERANCE);
            expect(hit).toEqual({ drawingId: line.id, handle: 1 });
        });

        it('still prefers the handle to the body near an anchor', () => {
            const hit = hitTest({ x: 290, y: 300 }, drawings(), projection, RECT, TOUCH_TOLERANCE);
            expect(hit?.handle).toBe(1);
        });

        it("widens every kind's body, not only lines", () => {
            const level = store.add({ kind: 'horizontal', anchors: [at(100, 50)] });
            expect(
                hitTest({ x: 500, y: 70 }, drawings(), projection, RECT, TOUCH_TOLERANCE)
                    ?.drawingId,
            ).toBe(level.id);
            expect(hitTest({ x: 500, y: 70 }, drawings(), projection, RECT)).toBeNull();
        });
    });

    // Bấm trúng ở mép khung dù neo nằm rất xa ngoài khung.
    describe('extended trend line with an anchor far off the pane', () => {
        const WIDE: Rect = { x: 0, y: 0, width: 1200, height: 600 };
        const far = at(-20000, 3000);
        const near = at(400, 250);
        // y của đường qua `far` và `near` tại x.
        const yAt = (x: number, a = far, b = near): number =>
            a.price + ((b.price - a.price) * (x - a.time)) / (b.time - a.time);

        it('extended right, is hit at paneRight - 5', () => {
            const line = store.add({
                kind: 'trendline',
                anchors: [far, near],
                style: { extendRight: true },
            });
            const x = WIDE.width - 5;
            expect(hitTest({ x, y: yAt(x) }, drawings(), projection, WIDE)?.drawingId).toBe(
                line.id,
            );
        });

        it('extended left, is hit at paneLeft + 5', () => {
            const end = at(20800, -2500);
            const line = store.add({
                kind: 'trendline',
                anchors: [near, end],
                style: { extendLeft: true },
            });
            expect(
                hitTest({ x: 5, y: yAt(5, near, end) }, drawings(), projection, WIDE)?.drawingId,
            ).toBe(line.id);
        });

        it('extended both ways, is hit at either edge', () => {
            const end = at(20800, -2500);
            const line = store.add({
                kind: 'trendline',
                anchors: [far, end],
                style: { extendLeft: true, extendRight: true },
            });
            for (const x of [5, WIDE.width - 5]) {
                expect(
                    hitTest({ x, y: yAt(x, far, end) }, drawings(), projection, WIDE)?.drawingId,
                ).toBe(line.id);
            }
        });
    });

    // Đường kéo dài bấm trúng ở mọi chỗ nó được vẽ.
    describe('extended trend line', () => {
        // y = 200 - (x - 200) / 10: tại x = 795 là 140,5, tại x = 10 là 219.
        const anchors = [at(200, 200), at(400, 180)];
        const nearRight = { x: RECT.width - 5, y: 140.5 };
        const nearLeft = { x: 10, y: 219 };

        it('is not hit past its anchors when not extended', () => {
            store.add({ kind: 'trendline', anchors });
            expect(hitTest(nearRight, drawings(), projection, RECT)).toBeNull();
            expect(hitTest(nearLeft, drawings(), projection, RECT)).toBeNull();
        });

        it("extended right, is hit near the pane's right edge", () => {
            const line = store.add({ kind: 'trendline', anchors, style: { extendRight: true } });
            expect(hitTest(nearRight, drawings(), projection, RECT)?.drawingId).toBe(line.id);
            expect(hitTest(nearLeft, drawings(), projection, RECT)).toBeNull();
        });

        it('extended left, is hit before its first anchor and not after its last', () => {
            const line = store.add({ kind: 'trendline', anchors, style: { extendLeft: true } });
            expect(hitTest(nearLeft, drawings(), projection, RECT)?.drawingId).toBe(line.id);
            expect(hitTest(nearRight, drawings(), projection, RECT)).toBeNull();
        });
    });
});
