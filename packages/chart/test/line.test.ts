import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_LINE_STYLE, drawArea, drawLine, type LinePoint } from '../src/renderer/line.js';
import { TimeScale } from '../src/scales/time-scale.js';
import { PriceScale } from '../src/scales/price-scale.js';
import type { Rect } from '../src/types.js';
import { createRecordingContext, type RecordingContext } from './helpers/recording-context.js';

const RECT: Rect = { x: 0, y: 0, width: 800, height: 400 };

function points(values: readonly (number | null)[], from = 0): LinePoint[] {
    return values.map((value, i) => ({ index: from + i, value }));
}

describe('drawLine', () => {
    let recording: RecordingContext;
    let timeScale: TimeScale;
    let priceScale: PriceScale;

    function draw(pts: readonly LinePoint[], overscan = 2): void {
        drawLine(recording.ctx, {
            points: pts,
            timeScale,
            priceScale,
            rect: RECT,
            style: DEFAULT_LINE_STYLE,
            overscan,
        });
    }

    beforeEach(() => {
        recording = createRecordingContext();
        timeScale = new TimeScale();
        timeScale.setWidth(RECT.width);
        timeScale.setVisibleLogicalRange({ from: 0, to: 9 });
        priceScale = new PriceScale();
        priceScale.setHeight(RECT.height);
        priceScale.autoScaleTo({ min: 0, max: 100 });
    });

    describe('path', () => {
        it('draws one path through consecutive points', () => {
            draw(points([10, 20, 30, 40, 50]));
            expect(recording.callsTo('stroke')).toHaveLength(1);
            expect(recording.callsTo('moveTo')).toHaveLength(1);
            expect(recording.callsTo('lineTo')).toHaveLength(4);
        });

        it('breaks the path at a null rather than joining across it', () => {
            draw(points([10, 20, null, 40, 50]));
            expect(recording.callsTo('stroke')).toHaveLength(2);
            expect(recording.callsTo('moveTo')).toHaveLength(2);
        });

        it('draws a dotted level dotted and a plain line solid (WP-13)', () => {
            drawLine(recording.ctx, {
                points: points([50, 50, 50]),
                timeScale,
                priceScale,
                rect: RECT,
                style: { ...DEFAULT_LINE_STYLE, lineWidth: 1, dash: 'dotted' },
            });
            expect(recording.callsTo('setLineDash').at(-1)!.args[0]).toEqual([1, 3]);
            draw(points([10, 20]));
            expect(recording.callsTo('setLineDash').at(-1)!.args[0]).toEqual([]);
        });

        it('maps each point through both scales', () => {
            draw(points([10, 20]));
            const [x, y] = recording.callsTo('moveTo')[0]!.args as number[];
            expect(x).toBeCloseTo(RECT.x + timeScale.indexToX(0), 9);
            expect(y).toBeCloseTo(RECT.y + priceScale.priceToY(10), 9);
        });

        it('honours the rect offset', () => {
            drawLine(recording.ctx, {
                points: points([10, 20]),
                timeScale,
                priceScale,
                rect: { ...RECT, y: 300 },
                style: DEFAULT_LINE_STYLE,
            });
            const [, y] = recording.callsTo('moveTo')[0]!.args as number[];
            expect(y).toBeGreaterThanOrEqual(300);
        });
    });

    describe('nothing to draw', () => {
        it('draws nothing when every value is null', () => {
            draw(points([null, null, null]));
            expect(recording.callsTo('stroke')).toHaveLength(0);
        });

        it('draws nothing for a single isolated value', () => {
            draw(points([null, 20, null]));
            expect(recording.callsTo('stroke')).toHaveLength(0);
        });

        it('draws nothing for an empty point list', () => {
            draw([]);
            expect(recording.callsTo('stroke')).toHaveLength(0);
        });

        it('draws nothing into a zero-height rect', () => {
            drawLine(recording.ctx, {
                points: points([10, 20, 30]),
                timeScale,
                priceScale,
                rect: { ...RECT, height: 0 },
                style: DEFAULT_LINE_STYLE,
            });
            expect(recording.callsTo('stroke')).toHaveLength(0);
        });

        it('skips an indicator still inside its warm-up across the whole window', () => {
            // A 200-period average over 50 visible bars has no value anywhere.
            draw(points(Array.from({ length: 50 }, () => null)));
            expect(recording.callsTo('stroke')).toHaveLength(0);
        });
    });

    describe('visible window', () => {
        it('draws only the visible range plus overscan, not the whole series', () => {
            timeScale.setVisibleLogicalRange({ from: 100, to: 150 });
            draw(points(Array.from({ length: 1_000 }, (_, i) => i)));
            // indices 98..152 inclusive: one moveTo plus 54 lineTo
            expect(recording.callsTo('lineTo')).toHaveLength(54);
        });

        it('handles a point list that does not start at index 0', () => {
            timeScale.setVisibleLogicalRange({ from: 500, to: 520 });
            draw(points([10, 20, 30, 40, 50], 505));
            expect(recording.callsTo('stroke')).toHaveLength(1);
        });
    });

    describe('safety', () => {
        it('clips to the pane rect', () => {
            draw(points([10, 20, 30]));
            expect(recording.calls.map((c) => c.method)).toContain('clip');
        });

        it('restores the context state it changed', () => {
            draw(points([10, 20, 30]));
            expect(recording.callsTo('save')).toHaveLength(1);
            expect(recording.callsTo('restore')).toHaveLength(1);
        });

        it('uses the configured colour and width', () => {
            drawLine(recording.ctx, {
                points: points([10, 20]),
                timeScale,
                priceScale,
                rect: RECT,
                style: { color: '#3B82F6', lineWidth: 2 },
            });
            expect(recording.assignmentsTo('strokeStyle')).toContain('#3B82F6');
            expect(recording.assignmentsTo('lineWidth')).toContain(2);
        });
    });

    describe('decimation per pixel column (PF18)', () => {
        /** Đỉnh của các nét đã vẽ, theo thứ tự, dạng [x, y]. */
        const vertices = () =>
            recording.calls
                .filter((c) => c.method === 'moveTo' || c.method === 'lineTo')
                .map((c) => c.args as [number, number]);
        const column = (x: number) => Math.floor(x);
        // Mặc định 0,5 px: tối đa hai nến một cột. Thu hẹp để có nhiều nến trong một cột.
        beforeEach(() => {
            timeScale = new TimeScale({ minBarSpacing: 0.05 });
            timeScale.setWidth(RECT.width);
        });

        it('keeps the first, lowest, highest and last value of each column', () => {
            // 5 000 nến trên 800 px: khoảng 6 nến mỗi cột.
            timeScale.setVisibleLogicalRange({ from: 0, to: 4_999 });
            const values = Array.from({ length: 5_000 }, (_, i) => 50 + 40 * Math.sin(i * 0.37));
            draw(points(values), 0);
            const drawn = vertices();
            expect(drawn.length).toBeLessThan(800 * 4 + 2);
            expect(drawn.length).toBeGreaterThan(800);

            // Mỗi cột: cùng khoảng dọc và cùng điểm đầu, điểm cuối như khi vẽ mọi điểm.
            const all = new Map<number, number[]>();
            values.forEach((value, i) => {
                const x = column(RECT.x + timeScale.indexToX(i));
                all.set(x, [...(all.get(x) ?? []), RECT.y + priceScale.priceToY(value)]);
            });
            const kept = new Map<number, number[]>();
            for (const [x, y] of drawn) kept.set(column(x), [...(kept.get(column(x)) ?? []), y]);
            expect([...kept.keys()]).toEqual([...all.keys()]);
            for (const [x, ys] of all) {
                const got = kept.get(x)!;
                expect(got[0]).toBe(ys[0]);
                expect(got.at(-1)).toBe(ys.at(-1));
                expect(Math.min(...got)).toBe(Math.min(...ys));
                expect(Math.max(...got)).toBe(Math.max(...ys));
                expect(got.length).toBeLessThanOrEqual(4);
            }
            // Thứ tự chỉ số giữ nguyên: x không bao giờ lùi.
            for (let i = 1; i < drawn.length; i++)
                expect(drawn[i]![0]).toBeGreaterThanOrEqual(drawn[i - 1]![0]);
        });

        it('never joins across a gap, and each side keeps its own extremes', () => {
            timeScale.setVisibleLogicalRange({ from: 0, to: 3_999 });
            const values: (number | null)[] = Array.from({ length: 4_000 }, (_, i) =>
                i % 7 === 0 ? 90 : 10,
            );
            for (let i = 2_000; i < 2_050; i++) values[i] = null;
            // Cực trị nằm giữa đoạn, giữa cột (không phải điểm đầu, điểm cuối của đoạn hay cột):
            // chỉ giữ đúng thấp nhất, cao nhất của cột mới còn chúng.
            const inside = (i: number) => {
                const x = Math.floor(RECT.x + timeScale.indexToX(i));
                const before = Math.floor(RECT.x + timeScale.indexToX(i - 1));
                const after = Math.floor(RECT.x + timeScale.indexToX(i + 1));
                return x === before && x === after;
            };
            const high = [1_500, 1_501, 1_502].find(inside)!;
            const low = [2_500, 2_501, 2_502].find(inside)!;
            values[high] = 99;
            values[low] = 1;
            draw(points(values), 0);
            expect(recording.callsTo('moveTo')).toHaveLength(2);
            expect(recording.callsTo('stroke')).toHaveLength(2);
            const ys = vertices().map(([, y]) => y);
            expect(ys).toContain(RECT.y + priceScale.priceToY(99));
            expect(ys).toContain(RECT.y + priceScale.priceToY(1));
            // Đã giảm điểm thật: không phải mọi điểm đều được vẽ.
            expect(vertices().length).toBeLessThan(3_950);
            // Không đỉnh nào nằm trong khoảng trống.
            const gapFrom = RECT.x + timeScale.indexToX(2_000);
            const gapTo = RECT.x + timeScale.indexToX(2_049);
            expect(vertices().some(([x]) => x >= gapFrom && x <= gapTo)).toBe(false);
        });

        it('leaves a run alone when the bars are half a pixel or more apart', () => {
            // 1 600 nến trên 800 px: khoảng 0,5003 px, sát mức thu nhỏ tối đa mặc định (0,5 px).
            timeScale.setVisibleLogicalRange({ from: 0, to: 1_599 });
            draw(points(Array.from({ length: 1_600 }, (_, i) => i % 3)), 0);
            expect(recording.callsTo('lineTo')).toHaveLength(1_599);
        });

        it('counts columns in device pixels', () => {
            // 2 667 nến trên 800 px: khoảng 0,3 px CSS, tức 0,6 px thiết bị ở tỉ lệ 2.
            timeScale.setVisibleLogicalRange({ from: 0, to: 2_666 });
            const pts = points(Array.from({ length: 2_667 }, (_, i) => (i * 37) % 100));
            const lineTos = (dpr: number) => {
                recording = createRecordingContext();
                drawLine(recording.ctx, {
                    points: pts,
                    timeScale,
                    priceScale,
                    rect: RECT,
                    style: DEFAULT_LINE_STYLE,
                    overscan: 0,
                    dpr,
                });
                return recording.callsTo('lineTo').length;
            };
            expect(lineTos(1)).toBeLessThan(2_666);
            // Mỗi cột thiết bị tối đa hai nến: không bỏ điểm nào.
            expect(lineTos(2)).toBe(2_666);
        });

        it('keeps every point of a run with per-point colours', () => {
            timeScale.setVisibleLogicalRange({ from: 0, to: 4_999 });
            const pts = Array.from({ length: 5_000 }, (_, i): LinePoint => ({
                index: i,
                value: 50 + 40 * Math.sin(i * 0.37),
                color: i % 5 === 0 ? '#FF0000' : '#00FF00',
            }));
            draw(pts, 0);
            const colours = recording.assignmentsTo('strokeStyle');
            // Một nét mỗi đoạn nối, tô theo màu điểm cuối: không màu nào bị bỏ hay dời chỗ.
            expect(recording.callsTo('stroke')).toHaveLength(4_999);
            expect(colours.slice(-4_999)).toEqual(pts.slice(1).map((p) => p.color));
        });

        it('fills a decimated area from the first to the last point, down to the floor', () => {
            timeScale.setVisibleLogicalRange({ from: 0, to: 4_999 });
            const values = Array.from({ length: 5_000 }, (_, i) => 50 + 40 * Math.sin(i * 0.37));
            drawArea(recording.ctx, {
                points: points(values),
                timeScale,
                priceScale,
                rect: RECT,
                style: DEFAULT_LINE_STYLE,
                overscan: 0,
            });
            expect(recording.callsTo('fill')).toHaveLength(1);
            // Nét viền vẽ lại đường: hai lượt `moveTo`, mỗi lượt đã giảm điểm.
            const lineTos = recording.callsTo('lineTo').map((c) => c.args as [number, number]);
            expect(lineTos.length).toBeLessThan(2 * (800 * 4 + 2));
            const floor = RECT.y + RECT.height;
            const startX = RECT.x + timeScale.indexToX(0);
            const endX = RECT.x + timeScale.indexToX(4_999);
            // Vùng tô đóng ở đáy khung, đúng hai mép của đoạn: giảm điểm không làm hụt mép.
            const closing = lineTos.filter(([, y]) => y === floor);
            expect(closing).toEqual([
                [endX, floor],
                [startX, floor],
            ]);
        });
    });
});

describe('drawArea', () => {
    let recording: RecordingContext;
    let timeScale: TimeScale;
    let priceScale: PriceScale;

    beforeEach(() => {
        recording = createRecordingContext();
        timeScale = new TimeScale();
        timeScale.setWidth(RECT.width);
        timeScale.setVisibleLogicalRange({ from: 0, to: 9 });
        priceScale = new PriceScale();
        priceScale.setHeight(RECT.height);
        priceScale.autoScaleTo({ min: 0, max: 100 });
    });

    function draw(values: readonly (number | null)[]): void {
        drawArea(recording.ctx, {
            points: points(values),
            timeScale,
            priceScale,
            rect: RECT,
            style: {
                ...DEFAULT_LINE_STYLE,
                areaTopColor: '#3B82F655',
                areaBottomColor: '#3B82F600',
            },
        });
    }

    it('fills beneath the line', () => {
        draw([10, 20, 30]);
        expect(recording.callsTo('fill').length).toBeGreaterThan(0);
    });

    it('closes the fill at the pane floor', () => {
        draw([10, 20, 30]);
        const floor = RECT.y + RECT.height;
        const ys = recording.callsTo('lineTo').map((c) => c.args[1] as number);
        expect(ys.some((y) => Math.abs(y - floor) < 1)).toBe(true);
    });

    it('still strokes the line on top of the fill', () => {
        draw([10, 20, 30]);
        expect(recording.callsTo('stroke').length).toBeGreaterThan(0);
    });

    it('breaks the fill at a null, like the line', () => {
        draw([10, 20, null, 40, 50]);
        expect(recording.callsTo('fill')).toHaveLength(2);
    });

    it('draws nothing when every value is null', () => {
        draw([null, null]);
        expect(recording.callsTo('fill')).toHaveLength(0);
    });
});
