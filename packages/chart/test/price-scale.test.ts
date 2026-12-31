import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PriceScale } from '../src/scales/price-scale.js';

const HEIGHT = 600;
const MARGIN = 0.1 * HEIGHT; // mặc định 10% trên và dưới
const PLOT_HEIGHT = HEIGHT - 2 * MARGIN;

describe('PriceScale', () => {
    let scale: PriceScale;

    beforeEach(() => {
        scale = new PriceScale();
        scale.setHeight(HEIGHT);
        scale.autoScaleTo({ min: 1000, max: 1200 });
    });

    describe('transform', () => {
        it('maps the range maximum to the top margin', () => {
            expect(scale.priceToY(1200)).toBeCloseTo(MARGIN, 9);
        });

        it('maps the range minimum to the bottom margin', () => {
            expect(scale.priceToY(1000)).toBeCloseTo(HEIGHT - MARGIN, 9);
        });

        it('maps the midpoint to the centre of the plot area', () => {
            expect(scale.priceToY(1100)).toBeCloseTo(MARGIN + PLOT_HEIGHT / 2, 9);
        });

        it('inverts the axis: a higher price yields a smaller y', () => {
            expect(scale.priceToY(1150)).toBeLessThan(scale.priceToY(1050));
        });

        it('round-trips price to y and back for 200 sampled prices', () => {
            for (let i = 0; i <= 200; i += 1) {
                const price = 1000 + (i * 200) / 200;
                expect(scale.yToPrice(scale.priceToY(price))).toBeCloseTo(price, 9);
            }
        });

        it('round-trips y to price and back for 200 sampled pixels', () => {
            for (let i = 0; i <= 200; i += 1) {
                const y = (i * HEIGHT) / 200;
                expect(scale.priceToY(scale.yToPrice(y))).toBeCloseTo(y, 9);
            }
        });

        it('extrapolates beyond the range rather than clamping', () => {
            // Nến vượt khoảng tự co vẫn phải vẽ, phía trên lề.
            expect(scale.priceToY(1300)).toBeLessThan(MARGIN);
        });
    });

    describe('degenerate input', () => {
        it('falls back to a finite default range when autoscaled to null', () => {
            scale.autoScaleTo(null);
            const range = scale.visibleRange();
            expect(Number.isFinite(range.min)).toBe(true);
            expect(Number.isFinite(range.max)).toBe(true);
            expect(range.max).toBeGreaterThan(range.min);
        });

        it('produces finite coordinates after autoscaling to null', () => {
            scale.autoScaleTo(null);
            expect(Number.isFinite(scale.priceToY(0))).toBe(true);
            expect(Number.isFinite(scale.yToPrice(300))).toBe(true);
        });

        it('expands a zero-span range around the single price', () => {
            scale.autoScaleTo({ min: 100, max: 100 });
            const range = scale.visibleRange();
            expect(range.max - range.min).toBeGreaterThan(0);
            expect((range.min + range.max) / 2).toBeCloseTo(100, 9);
        });

        it('expands a zero-span range at zero without dividing by it', () => {
            scale.autoScaleTo({ min: 0, max: 0 });
            const range = scale.visibleRange();
            expect(range.max - range.min).toBeGreaterThan(0);
            expect(Number.isFinite(scale.priceToY(0))).toBe(true);
        });

        it('never returns NaN for priceToY when height is 0', () => {
            scale.setHeight(0);
            expect(Number.isFinite(scale.priceToY(1100))).toBe(true);
        });

        it('never returns NaN for yToPrice when height is 0', () => {
            scale.setHeight(0);
            expect(Number.isFinite(scale.yToPrice(0))).toBe(true);
        });

        it('survives scaleBy at zero height', () => {
            scale.setHeight(0);
            expect(() => scale.scaleBy(0.5, 0)).not.toThrow();
            const range = scale.visibleRange();
            expect(Number.isFinite(range.min) && Number.isFinite(range.max)).toBe(true);
        });

        it('rejects a non-finite height', () => {
            expect(() => scale.setHeight(NaN)).toThrow(/height/i);
            expect(() => scale.setHeight(-10)).toThrow(/height/i);
        });

        it('rejects an inverted manual range', () => {
            expect(() => scale.setManualRange(1200, 1000)).toThrow(/range/i);
        });

        it('rejects a non-finite manual range', () => {
            expect(() => scale.setManualRange(NaN, 1000)).toThrow(/range/i);
        });
    });

    describe('auto versus manual', () => {
        it('autoscales by default', () => {
            scale.autoScaleTo({ min: 500, max: 600 });
            expect(scale.visibleRange()).toEqual({ min: 500, max: 600 });
        });

        it('setManualRange pins the range and disables autoscale', () => {
            scale.setManualRange(900, 1500);
            expect(scale.isAutoScaled()).toBe(false);
            expect(scale.visibleRange()).toEqual({ min: 900, max: 1500 });
        });

        it('a manual range survives new data', () => {
            scale.setManualRange(900, 1500);
            scale.autoScaleTo({ min: 1, max: 2 });
            expect(scale.visibleRange()).toEqual({ min: 900, max: 1500 });
        });

        it('re-enabling autoscale lets the next data take effect', () => {
            scale.setManualRange(900, 1500);
            scale.setAutoScale(true);
            scale.autoScaleTo({ min: 1, max: 2 });
            expect(scale.visibleRange()).toEqual({ min: 1, max: 2 });
        });

        it('announces auto-scale going back on, so the chart refits without a pointer move (K-33)', () => {
            scale.setManualRange(900, 1500);
            const changes = vi.fn();
            scale.onChange(changes);
            scale.setAutoScale(true);
            expect(changes).toHaveBeenCalledTimes(1);
            // Gọi lại với cùng giá trị thì không báo đổi.
            scale.setAutoScale(true);
            expect(changes).toHaveBeenCalledTimes(1);
        });

        it('scaleBy disables autoscale, because the user has taken control', () => {
            scale.scaleBy(1.5, 300);
            expect(scale.isAutoScaled()).toBe(false);
        });
    });

    describe('scaleBy', () => {
        it('keeps the price under the anchor pixel fixed', () => {
            for (const anchorY of [0, 150, 300, HEIGHT]) {
                scale.setAutoScale(true);
                scale.autoScaleTo({ min: 1000, max: 1200 });
                const before = scale.yToPrice(anchorY);
                scale.scaleBy(0.8, anchorY);
                expect(scale.yToPrice(anchorY)).toBeCloseTo(before, 6);
            }
        });

        it('keeps the anchor price fixed on an inverted axis', () => {
            scale.setInverted(true);
            const before = scale.yToPrice(150);
            scale.scaleBy(0.8, 150);
            expect(scale.yToPrice(150)).toBeCloseTo(before, 6);
        });

        it('stays logarithmic and keeps the anchor price fixed, however far it zooms', () => {
            scale.setMode('logarithmic');
            scale.setManualRange(10, 100);
            const before = scale.yToPrice(150);
            scale.scaleBy(3, 150);
            expect(scale.yToPrice(150)).toBeCloseTo(before, 6);
            for (const factor of [1.5, 0.5]) {
                for (let i = 0; i < 400; i += 1) scale.scaleBy(factor, 300);
                expect(scale.effectiveMode()).toBe('logarithmic');
                expect(Number.isFinite(scale.visibleRange().max)).toBe(true);
            }
        });

        it('a factor above 1 widens the price span', () => {
            scale.scaleBy(2, 300);
            const range = scale.visibleRange();
            expect(range.max - range.min).toBeCloseTo(400, 6);
        });

        it('a factor below 1 narrows the price span', () => {
            scale.scaleBy(0.5, 300);
            const range = scale.visibleRange();
            expect(range.max - range.min).toBeCloseTo(100, 6);
        });

        it('rejects a non-positive factor', () => {
            expect(() => scale.scaleBy(0, 300)).toThrow(/factor/i);
            expect(() => scale.scaleBy(-1, 300)).toThrow(/factor/i);
        });
    });

    describe('margins', () => {
        it('honours configured margins', () => {
            const tight = new PriceScale({ topMarginRatio: 0, bottomMarginRatio: 0 });
            tight.setHeight(HEIGHT);
            tight.autoScaleTo({ min: 1000, max: 1200 });
            expect(tight.priceToY(1200)).toBeCloseTo(0, 9);
            expect(tight.priceToY(1000)).toBeCloseTo(HEIGHT, 9);
        });

        it('rejects margins that consume the whole height', () => {
            expect(() => new PriceScale({ topMarginRatio: 0.5, bottomMarginRatio: 0.5 })).toThrow(
                /margin/i,
            );
        });
    });
    describe('panBy', () => {
        it('moves the bars with the pointer: a drag down shows higher prices', () => {
            const before = scale.priceToY(1100);
            scale.panBy(30);
            expect(scale.priceToY(1100)).toBeCloseTo(before + 30, 9);
        });

        it('keeps the span, so it is a pan and not a zoom', () => {
            scale.panBy(-45);
            const range = scale.visibleRange();
            expect(range.max - range.min).toBeCloseTo(200, 9);
        });

        it('takes the scale out of autoscale', () => {
            scale.panBy(10);
            expect(scale.isAutoScaled()).toBe(false);
        });

        it('follows the pointer on a logarithmic scale too', () => {
            scale.setMode('logarithmic');
            const before = scale.priceToY(1100);
            scale.panBy(30);
            expect(scale.priceToY(1100)).toBeCloseTo(before + 30, 6);
        });

        it('follows the pointer on an inverted scale', () => {
            scale.setInverted(true);
            const before = scale.priceToY(1100);
            scale.panBy(30);
            expect(scale.priceToY(1100)).toBeCloseTo(before + 30, 6);
        });

        it('leaves a locked scale where it is', () => {
            scale.setManualRange(1000, 1200);
            scale.setLocked(true);
            scale.panBy(30);
            expect(scale.visibleRange()).toEqual({ min: 1000, max: 1200 });
        });
    });
});
