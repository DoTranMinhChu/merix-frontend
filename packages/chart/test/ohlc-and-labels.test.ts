import { beforeEach, describe, expect, it } from 'vitest';
import { drawOhlcBars } from '../src/renderer/ohlc.js';
import {
    DEFAULT_AXIS_LABEL_STYLE,
    drawPriceLabel,
    drawTimeLabel,
} from '../src/renderer/axis-labels.js';
import { BarSeriesStore } from '../src/data/series-store.js';
import { TimeScale } from '../src/scales/time-scale.js';
import { PriceScale } from '../src/scales/price-scale.js';
import { DARK_THEME } from '../src/theme.js';
import type { Bar, Rect } from '../src/types.js';
import { createRecordingContext, type RecordingContext } from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

const RECT: Rect = { x: 0, y: 0, width: 800, height: 400 };

function bars(...specs: Array<Pick<Bar, 'open' | 'high' | 'low' | 'close'>>): Bar[] {
    return specs.map((spec, i) => ({ ...spec, time: 1_000 + i * 60_000, isClosed: true }));
}

describe('drawOhlcBars', () => {
    let recording: RecordingContext;
    let store: BarSeriesStore;
    let timeScale: TimeScale;
    let priceScale: PriceScale;

    function draw(overscan = 0, rect = RECT): void {
        drawOhlcBars(recording.ctx, {
            store,
            timeScale,
            priceScale,
            rect,
            style: DARK_THEME.candle,
            overscan,
        });
    }

    beforeEach(() => {
        recording = createRecordingContext();
        store = new BarSeriesStore();
        timeScale = new TimeScale();
        timeScale.setWidth(RECT.width);
        priceScale = new PriceScale();
        priceScale.setHeight(RECT.height);
    });

    it('draws three strokes per bar: the range, the open tick and the close tick', () => {
        store.setData(bars({ open: 100, high: 112, low: 98, close: 110 }));
        timeScale.setVisibleLogicalRange({ from: 0, to: 1 });
        priceScale.autoScaleTo(store.priceRange(0, 1));

        draw();

        expect(recording.callsTo('stroke')).toHaveLength(3);
    });

    it('spans the range from high to low', () => {
        store.setData(bars({ open: 100, high: 112, low: 98, close: 110 }));
        timeScale.setVisibleLogicalRange({ from: 0, to: 1 });
        priceScale.autoScaleTo(store.priceRange(0, 1));

        draw();

        const rangeTop = recording.callsTo('moveTo')[0]!.args[1] as number;
        const rangeBottom = recording.callsTo('lineTo')[0]!.args[1] as number;
        expect(rangeTop).toBeCloseTo(RECT.y + priceScale.priceToY(112), 9);
        expect(rangeBottom).toBeCloseTo(RECT.y + priceScale.priceToY(98), 9);
    });

    it('ticks the open to the left of centre and the close to the right', () => {
        store.setData(bars({ open: 100, high: 112, low: 98, close: 110 }));
        timeScale.setVisibleLogicalRange({ from: 0, to: 1 });
        priceScale.autoScaleTo(store.priceRange(0, 1));

        draw();

        const moves = recording.callsTo('moveTo').map((c) => c.args[0] as number);
        const lines = recording.callsTo('lineTo').map((c) => c.args[0] as number);
        const centre = moves[0]!;
        expect(moves[1]!).toBeLessThan(centre); // open starts left
        expect(lines[1]!).toBe(centre); //        open ends at centre
        expect(moves[2]!).toBe(centre); //        close starts at centre
        expect(lines[2]!).toBeGreaterThan(centre);
    });

    it('colours by direction', () => {
        store.setData(
            bars(
                { open: 100, high: 112, low: 98, close: 110 },
                { open: 110, high: 111, low: 95, close: 100 },
            ),
        );
        timeScale.setVisibleLogicalRange({ from: 0, to: 1 });
        priceScale.autoScaleTo(store.priceRange(0, 2));

        draw();

        const strokes = recording.assignmentsTo('strokeStyle');
        expect(strokes).toContain(DARK_THEME.candle.upColor);
        expect(strokes).toContain(DARK_THEME.candle.downColor);
    });

    it('draws only the visible window', () => {
        store.setData(makeBars(1_000));
        timeScale.setVisibleLogicalRange({ from: 100, to: 150 });
        priceScale.autoScaleTo(store.priceRange(100, 151));

        draw();

        expect(recording.callsTo('stroke')).toHaveLength(51 * 3);
    });

    it('draws nothing for an empty store', () => {
        timeScale.setVisibleLogicalRange({ from: 0, to: 10 });
        draw();
        expect(recording.callsTo('stroke')).toHaveLength(0);
    });

    it('draws nothing into a zero-height rect', () => {
        store.setData(makeBars(10));
        timeScale.setVisibleLogicalRange({ from: 0, to: 9 });
        priceScale.autoScaleTo(store.priceRange(0, 10));
        draw(0, { ...RECT, height: 0 });
        expect(recording.callsTo('stroke')).toHaveLength(0);
    });

    it('clips and restores', () => {
        store.setData(makeBars(10));
        timeScale.setVisibleLogicalRange({ from: 0, to: 9 });
        priceScale.autoScaleTo(store.priceRange(0, 10));
        draw();
        expect(recording.calls.map((c) => c.method)).toContain('clip');
        expect(recording.callsTo('restore')).toHaveLength(1);
    });
});

describe('drawPriceLabel', () => {
    const AXIS: Rect = { x: 936, y: 0, width: 64, height: 400 };
    let recording: RecordingContext;

    beforeEach(() => {
        recording = createRecordingContext();
    });

    function draw(y: number, text = '1,288.60', rect = AXIS): void {
        drawPriceLabel(recording.ctx, { y, text, rect, style: DEFAULT_AXIS_LABEL_STYLE });
    }

    it('draws a filled box behind the text', () => {
        draw(200);
        expect(recording.callsTo('roundRect')).toHaveLength(1);
        expect(recording.callsTo('fillText')).toHaveLength(1);
    });

    it('fills the gutter edge to edge, whatever the text', () => {
        // A box sized to its own text jitters in width as the digits under the
        // pointer change; TradingView's fills the gutter.
        draw(200, '1234');
        const [left, , width] = recording.callsTo('roundRect')[0]!.args as number[];
        expect(left).toBe(AXIS.x);
        expect(width).toBe(AXIS.width);
    });

    it('grows downward for a second line, keeping the price on its level', () => {
        drawPriceLabel(recording.ctx, {
            y: 200,
            text: '1,288.60',
            subtext: '12:04',
            rect: AXIS,
            style: DEFAULT_AXIS_LABEL_STYLE,
        });
        const [, top, , height] = recording.callsTo('roundRect')[0]!.args as number[];
        const texts = recording.callsTo('fillText');
        expect(texts.map((call) => call.args[0])).toEqual(['1,288.60', '12:04']);
        // The price is still centred on the level it names…
        expect(texts[0]!.args[2]).toBeCloseTo(200, 6);
        // …and the box reaches below it for the countdown.
        expect(top! + height!).toBeGreaterThan((texts[1]!.args[2] as number) + 4);
    });

    it('never draws wider than the axis gutter', () => {
        draw(200, 'an extremely long label that would overflow the gutter');
        const [, , width] = recording.callsTo('roundRect')[0]!.args as number[];
        expect(width).toBeLessThanOrEqual(AXIS.width);
    });

    it('clamps a label above the rect down to its top edge', () => {
        draw(-500);
        const [, top] = recording.callsTo('roundRect')[0]!.args as number[];
        expect(top).toBeGreaterThanOrEqual(AXIS.y);
    });

    it('clamps a label below the rect up to its bottom edge', () => {
        draw(5_000);
        const [, top, , height] = recording.callsTo('roundRect')[0]!.args as number[];
        expect(top! + height!).toBeLessThanOrEqual(AXIS.y + AXIS.height);
    });

    it('centres the box on the given y when there is room', () => {
        draw(200);
        const [, top, , height] = recording.callsTo('roundRect')[0]!.args as number[];
        expect(top! + height! / 2).toBeCloseTo(200, 6);
    });

    it('draws nothing into an empty rect', () => {
        draw(200, '1,288.60', { ...AXIS, width: 0 });
        expect(recording.callsTo('roundRect')).toHaveLength(0);
    });

    it('restores the context state it changed', () => {
        draw(200);
        expect(recording.callsTo('save')).toHaveLength(1);
        expect(recording.callsTo('restore')).toHaveLength(1);
    });
});

describe('drawTimeLabel', () => {
    const AXIS: Rect = { x: 0, y: 572, width: 936, height: 28 };
    let recording: RecordingContext;

    beforeEach(() => {
        recording = createRecordingContext();
    });

    function draw(x: number, text = '12 Jan 2026', rect = AXIS): void {
        drawTimeLabel(recording.ctx, { x, text, rect, style: DEFAULT_AXIS_LABEL_STYLE });
    }

    it('draws a filled box behind the text', () => {
        draw(400);
        expect(recording.callsTo('roundRect')).toHaveLength(1);
        expect(recording.callsTo('fillText')).toHaveLength(1);
    });

    it('centres the box on the given x when there is room', () => {
        draw(400);
        const [left, , width] = recording.callsTo('roundRect')[0]!.args as number[];
        expect(left! + width! / 2).toBeCloseTo(400, 6);
    });

    it('clamps a label past the left edge', () => {
        draw(-200);
        const [left] = recording.callsTo('roundRect')[0]!.args as number[];
        expect(left).toBeGreaterThanOrEqual(AXIS.x);
    });

    it('clamps a label past the right edge', () => {
        draw(5_000);
        const [left, , width] = recording.callsTo('roundRect')[0]!.args as number[];
        expect(left! + width!).toBeLessThanOrEqual(AXIS.x + AXIS.width);
    });

    it('never draws taller than the axis strip', () => {
        draw(400);
        const [, , , height] = recording.callsTo('roundRect')[0]!.args as number[];
        expect(height).toBeLessThanOrEqual(AXIS.height);
    });

    it('draws nothing into an empty rect', () => {
        draw(400, '12 Jan', { ...AXIS, height: 0 });
        expect(recording.callsTo('roundRect')).toHaveLength(0);
    });
});
