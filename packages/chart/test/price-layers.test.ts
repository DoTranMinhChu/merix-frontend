// @vitest-environment happy-dom
//
// "Price" is a layer like any other: dropping it on a pane draws the chart's
// own bars there, in a style of its own.
import { beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart } from '../src/core/chart.js';
import { DARK_THEME } from '../src/theme.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
    type RecordingContext,
} from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

describe('price layers', () => {
    let chart: IChart;
    let raf: FakeRaf;
    let rec: RecordingContext;
    const bars = makeBars(60);

    beforeEach(() => {
        const container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        rec = createRecordingContext();
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => rec.ctx,
            width: 1000,
            height: 600,
        });
        chart.addCandlestickSeries().setData(bars);
        raf.tick();
    });

    /** Whether a stroke in `color` put a point inside the pane's rectangle. */
    function strokedInside(color: string, paneId: string): boolean {
        const rect = chart.paneRect(paneId);
        let current: unknown = null;
        for (const call of rec.calls) {
            if (call.method === 'set:strokeStyle') current = call.args[0];
            if (current !== color) continue;
            if (call.method !== 'lineTo' && call.method !== 'moveTo') continue;
            const y = call.args[1] as number;
            if (y >= rect.y && y <= rect.y + rect.height) return true;
        }
        return false;
    }

    it('draws a second price layer as a line over the candles', () => {
        rec.reset();
        chart.addPriceLayer({ type: 'line', color: '#ff0000' });
        raf.tick();
        expect(strokedInside('#ff0000', 'main')).toBe(true);
    });

    it('draws a price layer in another pane, scaled to the bars', () => {
        chart.addPane('p2', 0.3);
        chart.addPriceLayer({ paneId: 'p2' });
        raf.tick();
        const range = chart.paneScale('p2')!.visibleRange();
        const visible = bars.slice(-60);
        expect(range.min).toBeLessThanOrEqual(Math.min(...visible.map((b) => b.low)));
        expect(range.max).toBeGreaterThanOrEqual(Math.max(...visible.map((b) => b.high)));
    });

    it('remove() stops drawing it', () => {
        const layer = chart.addPriceLayer({ type: 'line', color: '#ff0000' });
        raf.tick();
        layer.remove();
        rec.reset();
        raf.tick();
        expect(strokedInside('#ff0000', 'main')).toBe(false);
    });

    it('removing its pane removes the layer', () => {
        chart.addPane('p2', 0.3);
        chart.addPriceLayer({ paneId: 'p2', type: 'line', color: '#ff0000' });
        raf.tick();
        chart.removePane('p2');
        rec.reset();
        raf.tick();
        expect(strokedInside('#ff0000', 'main')).toBe(false);
        expect(rec.assignmentsTo('strokeStyle')).not.toContain('#ff0000');
    });

    it('setColor and setType restyle the layer', () => {
        const layer = chart.addPriceLayer({ type: 'line', color: '#ff0000' });
        raf.tick();
        layer.setColor('#00ff00');
        rec.reset();
        raf.tick();
        expect(strokedInside('#00ff00', 'main')).toBe(true);
        expect(() => layer.setType('nope' as never)).toThrow(RangeError);
    });
});

describe('a recoloured candle price layer', () => {
    it('draws no theme up or down colour', () => {
        const container = document.createElement('div');
        document.body.append(container);
        const raf = createFakeRaf();
        const rec = createRecordingContext();
        const chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => rec.ctx,
            width: 1000,
            height: 600,
        });
        chart.addCandlestickSeries().setData(makeBars(60));
        // No public path turns candle borders on for a layer (setCandleStyle feeds only the
        // base candles; layers spread the theme style, whose borderVisible is false), so the
        // border colours are guaranteed by construction rather than by this assertion.
        // The base candles would draw the theme colours; a line keeps them out of the way.
        chart.setSeriesType('line');
        chart.setLastPriceLine(false);
        chart.addPane('p2', 0.3);
        chart.addPriceLayer({ paneId: 'p2', type: 'candlestick', color: '#123456' });
        rec.reset();
        raf.tick();

        const used = [...rec.assignmentsTo('fillStyle'), ...rec.assignmentsTo('strokeStyle')];
        expect(used).toContain('#123456');
        expect(used).not.toContain(DARK_THEME.candle.upColor);
        expect(used).not.toContain(DARK_THEME.candle.downColor);
    });
});

// K-106: a series can read a scale of its own instead of its pane's, so Price
// dropped on the Volume pane (or an RSI pane) is visible rather than a flat
// line squeezed against the top of someone else's axis.
describe('series on a scale of their own', () => {
    let chart: IChart;
    let raf: FakeRaf;
    const bars = makeBars(60);

    beforeEach(() => {
        const container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => createRecordingContext().ctx,
            width: 1000,
            height: 600,
        });
        chart.addCandlestickSeries().setData(bars);
        chart.addPane('p2', 0.3);
        // An oscillator in 0..100 owns the pane's axis.
        chart
            .addLineSeries({ paneId: 'p2' })
            .setPoints(bars.map((_bar, index) => ({ index, value: index % 2 === 0 ? 0 : 100 })));
        raf.tick();
    });

    const lows = () => Math.min(...bars.map((bar) => bar.low));
    const highs = () => Math.max(...bars.map((bar) => bar.high));

    it("an overlay price layer is scaled to the bars, and leaves the pane's axis alone", () => {
        chart.addPriceLayer({
            paneId: 'p2',
            type: 'line',
            ownScale: { group: 'price', side: 'overlay' },
        });
        raf.tick();
        const own = chart.ownScale('p2', 'price')!.visibleRange();
        expect(own.min).toBeLessThanOrEqual(lows());
        expect(own.max).toBeGreaterThanOrEqual(highs());
        const pane = chart.paneScale('p2')!.visibleRange();
        expect(pane.max).toBeLessThan(lows());
    });

    it("without one, the pane's axis stretches to the bars (the old behaviour)", () => {
        chart.addPriceLayer({ paneId: 'p2', type: 'line' });
        raf.tick();
        expect(chart.paneScale('p2')!.visibleRange().max).toBeGreaterThanOrEqual(highs());
        expect(chart.ownScale('p2', 'price')).toBeNull();
    });

    it('lines of one group share one scale covering all of them', () => {
        const a = chart.addLineSeries({ ownScale: { group: 'rsi', side: 'overlay' } });
        const b = chart.addLineSeries({ ownScale: { group: 'rsi', side: 'overlay' } });
        a.setPoints(bars.map((_bar, index) => ({ index, value: 30 })));
        b.setPoints(bars.map((_bar, index) => ({ index, value: 70 })));
        raf.tick();
        const own = chart.ownScale('main', 'rsi')!.visibleRange();
        expect(own.min).toBeLessThanOrEqual(30);
        expect(own.max).toBeGreaterThanOrEqual(70);
        // The price pane's axis is still the price's.
        expect(chart.paneScale('main')!.visibleRange().min).toBeGreaterThan(70);
    });

    it('setOwnScale moves a series onto, and off, a scale of its own', () => {
        const line = chart.addLineSeries();
        line.setPoints(bars.map((_bar, index) => ({ index, value: 5 })));
        raf.tick();
        expect(chart.paneScale('main')!.visibleRange().min).toBeLessThanOrEqual(5);
        line.setOwnScale({ group: 'x', side: 'overlay' });
        raf.tick();
        expect(chart.paneScale('main')!.visibleRange().min).toBeGreaterThan(5);
        line.setOwnScale(null);
        raf.tick();
        expect(chart.paneScale('main')!.visibleRange().min).toBeLessThanOrEqual(5);
    });

    it('a left scale opens a left gutter, which closes with it', () => {
        expect(chart.paneRect('main').x).toBe(0);
        const line = chart.addLineSeries({ ownScale: { group: 'x', side: 'left' } });
        line.setPoints(bars.map((_bar, index) => ({ index, value: 5 })));
        raf.tick();
        expect(chart.paneRect('main').x).toBeGreaterThan(0);
        // The reader's own placement is unchanged.
        expect(chart.priceAxisPlacement()).toBe('right');
        line.remove();
        raf.tick();
        expect(chart.paneRect('main').x).toBe(0);
    });
});

// WP-14 review I-2: a pane whose every series is on a scale of its own has
// nothing else for its axis to read; the axis reads that scale rather than
// an empty one's -1..1, and the levels keep their labels on it.
describe('a pane with nothing on its own axis', () => {
    it('reads the scale its series are on, and labels their levels', () => {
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
        const bars = makeBars(60);
        chart.addCandlestickSeries().setData(bars);
        chart.addPane('rsi', 0.3);
        const own = { group: 'rsi', side: 'overlay' } as const;
        chart
            .addLineSeries({ paneId: 'rsi', ownScale: own })
            .setPoints(bars.map((_bar, index) => ({ index, value: 40 + (index % 20) })));
        const level = chart.addLineSeries({ paneId: 'rsi', ownScale: own });
        level.setAxisLabel('level');
        level.setPoints(bars.map((_bar, index) => ({ index, value: 70 })));
        raf.tick();

        const range = chart.paneScale('rsi')!.visibleRange();
        expect(range.min).toBeGreaterThan(30);
        expect(range.max).toBeGreaterThanOrEqual(70);
        expect(chart.axisLabels().some((box) => box.paneId === 'rsi' && box.kind === 'level')).toBe(
            true,
        );

        // Another series on the pane's own axis: the axis is its again.
        chart
            .addLineSeries({ paneId: 'rsi' })
            .setPoints(bars.map((_bar, index) => ({ index, value: 1000 })));
        raf.tick();
        expect(chart.paneScale('rsi')!.visibleRange().max).toBeGreaterThanOrEqual(1000);
        expect(chart.ownScale('rsi', 'rsi')!.visibleRange().max).toBeLessThan(1000);
    });
});

// WP-14 re-review minor 1: an oscillator alone in its pane, set to the left
// scale, puts that pane's axis on the left; the right edge has no numbers
// for it, and the other panes keep theirs on the right.
describe('a pane whose only series asked for the left scale', () => {
    it('labels its axis in the left gutter, not on the right', () => {
        const container = document.createElement('div');
        document.body.append(container);
        const raf = createFakeRaf();
        const rec = createRecordingContext();
        const chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => rec.ctx,
            width: 1000,
            height: 600,
        });
        const bars = makeBars(60);
        chart.addCandlestickSeries().setData(bars);
        chart.addPane('rsi', 0.3);
        chart
            .addLineSeries({ paneId: 'rsi', ownScale: { group: 'rsi', side: 'left' } })
            .setPoints(bars.map((_bar, index) => ({ index, value: 30 + (index % 40) })));
        raf.tick();

        const pane = chart.paneRect('rsi');
        const ticks = new Set(chart.axisTicks('rsi').map((tick) => tick.label));
        expect(ticks.size).toBeGreaterThan(1);
        const drawnAt = rec
            .callsTo('fillText')
            .filter(({ args }) => {
                const y = args[2] as number;
                return ticks.has(args[0] as string) && y >= pane.y && y <= pane.y + pane.height;
            })
            .map(({ args }) => args[1] as number);
        expect(drawnAt.length).toBeGreaterThan(0);
        for (const x of drawnAt) expect(x).toBeLessThan(pane.x);

        // The price pane's axis stays on the right.
        const main = chart.paneRect('main');
        const mainTicks = new Set(chart.axisTicks('main').map((tick) => tick.label));
        const mainAt = rec
            .callsTo('fillText')
            .filter(({ args }) => mainTicks.has(args[0] as string))
            .map(({ args }) => args[1] as number);
        expect(mainAt.some((x) => x > main.x + main.width)).toBe(true);
    });
});
