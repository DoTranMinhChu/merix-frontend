import { beforeEach, describe, expect, it } from 'vitest';
import { PriceScale } from '../src/scales/price-scale.js';

const HEIGHT = 400;

/**
 * The ways a price axis can be read: percentage change from a baseline,
 * indexed to 100, inverted, or locked in place.
 */
describe('price scale modes', () => {
    let scale: PriceScale;

    beforeEach(() => {
        scale = new PriceScale();
        scale.setHeight(HEIGHT);
        scale.setManualRange(100, 200);
    });

    describe('percentage (SCL-06)', () => {
        beforeEach(() => {
            scale.setBaseline(100);
            scale.setMode('percentage');
        });

        it('places the baseline at zero per cent', () => {
            expect(scale.labelFor(100)).toBe(0);
        });

        it('reads a doubling as a hundred per cent', () => {
            expect(scale.labelFor(200)).toBe(100);
        });

        it('reads a fall as a negative', () => {
            scale.setManualRange(50, 200);
            expect(scale.labelFor(50)).toBe(-50);
        });

        it('still places prices by pixel the way linear does', () => {
            // The axis is relabelled, not re-laid-out: the candles must not move
            // when a reader switches to percentage.
            const linear = new PriceScale();
            linear.setHeight(HEIGHT);
            linear.setManualRange(100, 200);
            expect(scale.priceToY(150)).toBeCloseTo(linear.priceToY(150), 9);
        });

        it('has nothing to say without a baseline', () => {
            // A window whose first bar is absent has nothing to measure from, and
            // reporting zero would claim the price had not moved.
            const fresh = new PriceScale();
            fresh.setHeight(HEIGHT);
            fresh.setManualRange(100, 200);
            fresh.setMode('percentage');
            expect(fresh.labelFor(150)).toBeNull();
        });

        it('has nothing to say when the baseline is zero', () => {
            scale.setBaseline(0);
            expect(scale.labelFor(150)).toBeNull();
        });
    });

    describe('indexed to 100 (SCL-07)', () => {
        beforeEach(() => {
            scale.setBaseline(100);
            scale.setMode('indexed');
        });

        it('places the baseline at a hundred', () => {
            expect(scale.labelFor(100)).toBe(100);
        });

        it('reads a doubling as two hundred', () => {
            expect(scale.labelFor(200)).toBe(200);
        });
    });

    describe('inverted (SCL-08)', () => {
        it('puts the high at the bottom', () => {
            const normal = scale.priceToY(200);
            scale.setInverted(true);
            expect(scale.priceToY(200)).toBeGreaterThan(normal);
        });

        it('round-trips a price through the pixel it was given', () => {
            scale.setInverted(true);
            expect(scale.yToPrice(scale.priceToY(150))).toBeCloseTo(150, 6);
        });

        it('inverts a logarithmic scale as well', () => {
            scale.setMode('logarithmic');
            scale.setInverted(true);
            expect(scale.yToPrice(scale.priceToY(150))).toBeCloseTo(150, 6);
        });

        it('says whether it is inverted', () => {
            expect(scale.isInverted()).toBe(false);
            scale.setInverted(true);
            expect(scale.isInverted()).toBe(true);
        });
    });

    describe('locked (SCL-09)', () => {
        it('refuses an auto-scale offer', () => {
            // A reader who pinned a range is comparing two stretches of the chart
            // against the same axis. The next bar must not move it.
            scale.setLocked(true);
            scale.autoScaleTo({ min: 0, max: 1_000 });
            expect(scale.visibleRange()).toEqual({ min: 100, max: 200 });
        });

        it('refuses to be scaled by a drag', () => {
            scale.setLocked(true);
            scale.scaleBy(2, 200);
            expect(scale.visibleRange()).toEqual({ min: 100, max: 200 });
        });

        it('still takes a range set deliberately', () => {
            // Locked means "stop moving on your own", not "stop responding to me".
            scale.setLocked(true);
            scale.setManualRange(10, 20);
            expect(scale.visibleRange()).toEqual({ min: 10, max: 20 });
        });

        it('turns auto-scale off when it is locked', () => {
            scale.setLocked(true);
            expect(scale.isAutoScaled()).toBe(false);
        });

        it('stays manual when asked to auto-scale', () => {
            scale.setLocked(true);
            scale.setAutoScale(true);
            expect(scale.isAutoScaled()).toBe(false);
        });

        it('says whether it is locked', () => {
            expect(scale.isLocked()).toBe(false);
            scale.setLocked(true);
            expect(scale.isLocked()).toBe(true);
        });
    });

    describe('telling a listener', () => {
        it('announces a mode change', () => {
            let announced = 0;
            scale.onChange(() => {
                announced += 1;
            });

            scale.setMode('percentage');
            scale.setInverted(true);
            scale.setLocked(true);

            expect(announced).toBe(3);
        });

        it('stays quiet when nothing changed', () => {
            let announced = 0;
            scale.onChange(() => {
                announced += 1;
            });

            scale.setInverted(false);
            scale.setLocked(false);
            expect(announced).toBe(0);
        });
    });
});
