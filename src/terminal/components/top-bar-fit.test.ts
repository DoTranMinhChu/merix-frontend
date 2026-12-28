// Chép nguyên từ broker_intelligence `frontend/test/top-bar-overflow.test.ts` ở commit `750b1eb`.
import { describe, expect, it } from 'vitest';
import { fitItems, planBar } from './top-bar-fit';

describe('fitItems', () => {
    it('fits every item when there is room for all of them', () => {
        expect(fitItems([40, 100, 60], 200)).toBe(3);
    });

    it('fits exactly to the pixel', () => {
        expect(fitItems([40, 100, 60], 200)).toBe(3);
        expect(fitItems([40, 100, 60], 199)).toBe(2);
    });

    it('keeps the order: the first item that does not fit ends the bar', () => {
        // A later, smaller item never jumps the queue: the More menu lists what
        // is missing in the bar's own order, so the bar must be a prefix of it.
        expect(fitItems([40, 100, 200, 10], 150)).toBe(2);
    });

    it('fits nothing into nothing', () => {
        expect(fitItems([40, 100], 0)).toBe(0);
        expect(fitItems([], 100)).toBe(0);
    });
});

describe('planBar', () => {
    const widths = [44, 90, 60, 44, 44, 70, 44];

    it('shows everything, and the strip, when both fit', () => {
        expect(planBar({ widths, pinned: 3, available: 1000, stripExtra: 200 })).toEqual({
            shown: 7,
            strip: true,
        });
    });

    it('folds the strip into its button before it folds a control', () => {
        // 440 for the controls, 100 to spare: not enough for the strip's 200.
        expect(planBar({ widths, pinned: 3, available: 540, stripExtra: 200 })).toEqual({
            shown: 7,
            strip: false,
        });
    });

    it('moves the lowest-priority controls out first', () => {
        expect(planBar({ widths, pinned: 3, available: 300, stripExtra: 200 })).toEqual({
            shown: 5,
            strip: false,
        });
    });

    it('never folds the pinned controls, however narrow the bar', () => {
        expect(planBar({ widths, pinned: 3, available: 100, stripExtra: 200 })).toEqual({
            shown: 3,
            strip: false,
        });
    });

    it('shows everything before it has been laid out', () => {
        // happy-dom, a hidden tab: nothing measured yet is no reason to hide.
        expect(planBar({ widths: [0, 0, 0], pinned: 1, available: 0, stripExtra: 0 })).toEqual({
            shown: 3,
            strip: true,
        });
    });
});
