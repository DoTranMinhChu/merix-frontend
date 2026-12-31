import { describe, expect, it } from 'vitest';
import { priceDecimals } from '../src/index.js';

describe('how many decimals a price is printed with', () => {
    it("is the instrument's precision for a price on its grid", () => {
        expect(priceDecimals(131.2, 1)).toBe(1);
        expect(priceDecimals(58.75, 2)).toBe(2);
        expect(priceDecimals(1_292, 2)).toBe(2);
    });

    it('is more when the price itself carries more, so a print is never rounded', () => {
        // Giá lệch lưới bước giá thì giữ đủ chữ số, không làm tròn.
        expect(priceDecimals(131.23, 1)).toBe(2);
        expect(priceDecimals(0.000_125, 2)).toBe(6);
    });

    it('survives binary fractions that are not quite the decimal', () => {
        expect(priceDecimals(1312 * 0.1, 1)).toBe(1);
        expect(priceDecimals(0.1 + 0.2, 1)).toBe(1);
    });

    it('stops at eight decimals', () => {
        expect(priceDecimals(Math.PI, 2)).toBe(8);
    });

    it('leaves something that is not a price at the precision', () => {
        expect(priceDecimals(Number.NaN, 2)).toBe(2);
        expect(priceDecimals(Number.POSITIVE_INFINITY, 1)).toBe(1);
    });
});
