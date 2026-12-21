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
