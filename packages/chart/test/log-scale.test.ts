import { describe, expect, it } from 'vitest';
import { PriceScale } from '../src/scales/price-scale.js';

/** A logarithmic price scale: equal percentage moves take equal vertical space. */
describe('a logarithmic price scale', () => {
    function scale(min: number, max: number, height = 400): PriceScale {
        const instance = new PriceScale({ topMarginRatio: 0, bottomMarginRatio: 0 });
        instance.setHeight(height);
        instance.setManualRange(min, max);
        return instance;
    }

    it('starts linear, because that is what most charts want', () => {
        expect(scale(10, 100).mode()).toBe('linear');
    });

    it('puts the midpoint of a decade at the geometric mean, not the arithmetic one', () => {
        const instance = scale(10, 1000);
        instance.setMode('logarithmic');

        // 100 is the geometric mean of 10 and 1000: halfway up the pane.
        expect(instance.priceToY(100)).toBeCloseTo(200, 0);
        // The arithmetic mean sits far higher, which is the whole difference.
        expect(instance.priceToY(505)).toBeLessThan(100);
    });

    it('gives equal percentage moves equal height', () => {
        const instance = scale(100, 400);
        instance.setMode('logarithmic');

        const doubling = instance.priceToY(100) - instance.priceToY(200);
        const secondDoubling = instance.priceToY(200) - instance.priceToY(400);

        expect(secondDoubling).toBeCloseTo(doubling, 6);
    });

    it('round-trips a price through a pixel and back', () => {
        const instance = scale(10, 1000);
        instance.setMode('logarithmic');

        for (const price of [12, 50, 100, 640, 999]) {
            expect(instance.yToPrice(instance.priceToY(price))).toBeCloseTo(price, 6);
        }
    });

    it('maps the ends of the range to the ends of the pane', () => {
        const instance = scale(10, 1000);
        instance.setMode('logarithmic');

        expect(instance.priceToY(1000)).toBeCloseTo(0, 6);
        expect(instance.priceToY(10)).toBeCloseTo(400, 6);
    });

    it('agrees with the linear scale when the mode is switched back', () => {
        const instance = scale(10, 1000);
        const linear = instance.priceToY(500);

        instance.setMode('logarithmic');
        instance.setMode('linear');

        expect(instance.priceToY(500)).toBeCloseTo(linear, 6);
    });

    it('refuses to take the logarithm of a price at or below zero', () => {
        const instance = scale(-10, 100);
        instance.setMode('logarithmic');

        // A range that reaches zero has no logarithm, so the scale falls back to
        // linear instead of producing infinities.
        expect(instance.effectiveMode()).toBe('linear');
        expect(Number.isFinite(instance.priceToY(50))).toBe(true);
    });

    it('cannot be given a range with no span in the first place', () => {
        // A scale with no span has no transform to offer.
        expect(() => scale(100, 100)).toThrow(/max > min/);
    });

    it('keeps a price below the range mapping below the pane, not clamped', () => {
        const instance = scale(100, 200);
        instance.setMode('logarithmic');

        expect(instance.priceToY(50)).toBeGreaterThan(400);
    });

    it('notifies when the mode changes, so a chart redraws', () => {
        const instance = scale(10, 100);
        let changes = 0;
        instance.onChange(() => {
            changes += 1;
        });

        instance.setMode('logarithmic');

        expect(changes).toBe(1);
    });

    it('does not notify when the mode is set to what it already is', () => {
        const instance = scale(10, 100);
        instance.setMode('logarithmic');
        let changes = 0;
        instance.onChange(() => {
            changes += 1;
        });

        instance.setMode('logarithmic');

        expect(changes).toBe(0);
    });
});
