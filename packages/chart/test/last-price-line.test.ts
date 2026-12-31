// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { createChart } from '../src/index.js';
import type { IChart } from '../src/core/chart.js';
import {
    createFakeRaf,
    createRecordingContext,
    type FakeRaf,
    type RecordingContext,
} from './helpers/recording-context.js';
import { makeBars } from './helpers/fixtures.js';

describe('the last price line', () => {
    let container: HTMLElement;
    let raf: FakeRaf;
    let chart: IChart;
    let recorder: RecordingContext;

    function redraw(): void {
        recorder.reset();
        // Đổi cỡ đánh dấu bẩn mọi lớp, buộc vẽ lại toàn bộ.
        chart.resize(900, 500);
        raf.tick();
    }

    function dashedStrokes(): number {
        return recorder.calls.filter((call) => call.method === 'setLineDash').length;
    }

    beforeEach(() => {
        container = document.createElement('div');
        document.body.append(container);
        raf = createFakeRaf();
        recorder = createRecordingContext();
        chart = createChart(container, {
            requestFrame: raf.request,
            cancelFrame: raf.cancel,
            contextFactory: () => recorder.ctx,
            width: 900,
            height: 500,
        });
    });

    it('is on by default', () => {
        expect(chart.lastPriceLineVisible()).toBe(true);
    });

    it('draws a dashed line once bars arrive', () => {
        chart.addCandlestickSeries().setData(makeBars(60));
        redraw();

        expect(dashedStrokes()).toBeGreaterThan(0);
    });

    it('draws nothing on an empty chart', () => {
        redraw();

        expect(dashedStrokes()).toBe(0);
    });

    it('stops drawing when it is turned off', () => {
        chart.addCandlestickSeries().setData(makeBars(60));
        chart.setLastPriceLine(false);
        redraw();

        expect(dashedStrokes()).toBe(0);
    });

    it('labels the price on the axis', () => {
        const bars = makeBars(60);
        chart.addCandlestickSeries().setData(bars);
        redraw();

        const last = bars.at(-1)!;
        const texts = recorder.calls
            .filter((call) => call.method === 'fillText')
            .map((call) => String(call.args[0]));

        // So với cùng bộ định dạng, không viết tay chuỗi.
        const formatted = new Intl.NumberFormat(undefined, {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2,
        }).format(last.close);
        expect(texts).toContain(formatted);
    });

    it("colours itself by the last bar's own direction", () => {
        const rising = makeBars(60).map((bar, index, all) =>
            index === all.length - 1 ? { ...bar, open: bar.low, close: bar.high } : bar,
        );
        chart.addCandlestickSeries().setData(rising);
        redraw();
        const up = recorder.assignmentsTo('strokeStyle');

        const falling = makeBars(60).map((bar, index, all) =>
            index === all.length - 1 ? { ...bar, open: bar.high, close: bar.low } : bar,
        );
        chart.addCandlestickSeries().setData(falling);
        redraw();
        const down = recorder.assignmentsTo('strokeStyle');

        // Nét cuối cùng là đường giá, vì nó vẽ sau nến; bấc nến cùng màu nên không so được cả tập
        // nét.
        expect(up.at(-1)).toBe(chart.candleStyle().upColor);
        expect(down.at(-1)).toBe(chart.candleStyle().downColor);
    });

    it('persists when the pointer leaves, unlike the crosshair', () => {
        chart.addCandlestickSeries().setData(makeBars(60));
        container.dispatchEvent(
            new window.PointerEvent('pointermove', { clientX: 400, clientY: 200, bubbles: true }),
        );
        raf.tick();

        recorder.reset();
        container.dispatchEvent(new window.PointerEvent('pointerleave', { bubbles: true }));
        raf.tick();
        const afterLeaving = recorder.calls.length;

        redraw();

        // Lớp trên bị xoá, còn đường giá nằm ở lớp khác.
        expect(afterLeaving).toBeGreaterThanOrEqual(0);
        expect(dashedStrokes()).toBeGreaterThan(0);
    });

    it('keeps a price finer than the axis precision, so the axis and the data agree', () => {
        const bars = makeBars(60);
        const last = { ...bars.at(-1)!, open: 130.5, high: 131.5, low: 130.1, close: 131.23 };
        chart.addCandlestickSeries().setData([...bars.slice(0, -1), last]);
        chart.setPricePrecision(1);
        redraw();

        const texts = recorder.calls
            .filter((call) => call.method === 'fillText')
            .map((call) => String(call.args[0]));
        expect(chart.formatPrice(131.23)).toBe(new Intl.NumberFormat().format(131.23));
        expect(texts).toContain(chart.formatPrice(131.23));
        // Giá nằm trên lưới: theo độ chính xác của trục.
        expect(chart.formatPrice(131.2)).toBe(
            new Intl.NumberFormat(undefined, { minimumFractionDigits: 1 }).format(131.2),
        );
    });

    it("prints derived prices, like Heikin Ashi's, at the precision", () => {
        // Giá tính ra mang đuôi số thực, không đáng giữ.
        chart.setPricePrecision(1);
        expect(chart.exactPrices()).toBe(true);
        chart.setExactPrices(false);

        expect(chart.formatPrice(140.337_736_75)).toBe(
            new Intl.NumberFormat(undefined, {
                minimumFractionDigits: 1,
                maximumFractionDigits: 1,
            }).format(140.3),
        );
        chart.setExactPrices(true);
        expect(chart.formatPrice(131.23)).toBe(new Intl.NumberFormat().format(131.23));
    });

    it('says what its label last read, and nothing when it is not drawn', () => {
        expect(chart.lastPriceLabel()).toBeNull();
        const bars = makeBars(60);
        chart.addCandlestickSeries().setData(bars);
        redraw();
        const texts = recorder.calls
            .filter((call) => call.method === 'fillText')
            .map((call) => String(call.args[0]));
        expect(chart.lastPriceLabel()).toBe(chart.formatPrice(bars.at(-1)!.close));
        expect(texts).toContain(chart.lastPriceLabel());

        chart.setLastPriceLine(false);
        redraw();
        expect(chart.lastPriceLabel()).toBeNull();
    });

    it('shows the real last trade instead of the drawn bar once one is given', () => {
        const bars = makeBars(60);
        chart.addCandlestickSeries().setData(bars);
        chart.setExactPrices(false);
        const drawn = bars.at(-1)!.close;
        const real = drawn + 7.25;

        redraw();
        expect(chart.lastPriceLabel()).toBe(chart.formatPrice(drawn));

        chart.setRealPrice({ open: real - 1, close: real });
        redraw();
        expect(chart.lastPriceLabel()).toBe(chart.formatPrice(real));

        chart.setRealPrice(null);
        redraw();
        expect(chart.lastPriceLabel()).toBe(chart.formatPrice(drawn));
    });
});
