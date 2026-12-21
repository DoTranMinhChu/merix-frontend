// Chép ca từ broker_intelligence `frontend/test/measure-readout.test.ts` (`750b1eb`); đổi: MERIX viết
// giá với hai chữ số thập phân cho mọi mã (như chú giải), nên không truyền mã.
import { describe, expect, it } from 'vitest';
import { measureText } from './MeasureReadout';

describe('the measure readout', () => {
    it('reads per cent, bars and the move', () => {
        const up = { kind: 'dateAndPriceRange', move: 340, percent: 1.25, bars: 12 } as const;
        expect(measureText(up, 'en')).toBe('+1.25% · 12 bars · +340.00');
        expect(measureText(up, 'vi')).toBe('+1,25% · 12 nến · +340,00');
    });

    it('signs a fall, and has no per cent of nothing', () => {
        const down = { kind: 'priceRange', move: -5, percent: null, bars: 0 } as const;
        expect(measureText(down, 'en')).toBe('— · 0 bars · −5.00');
    });

    it("writes the move at the symbol's precision, not every digit of a dragged anchor", () => {
        const dragged = { kind: 'priceRange', move: 0.97050007, percent: 3.22, bars: 21 } as const;
        expect(measureText(dragged, 'en')).toBe('+3.22% · 21 bars · +0.97');
    });
});
