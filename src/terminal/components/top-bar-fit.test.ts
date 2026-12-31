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
        // Nút nhỏ đứng sau không được chen lên: phần còn trên thanh luôn là đoạn đầu của danh sách.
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
        // Các nút chiếm 440, còn 100: không đủ cho dải rộng 200.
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
        // happy-dom hay tab ẩn: chưa đo được gì thì không phải lý do để ẩn.
        expect(planBar({ widths: [0, 0, 0], pinned: 1, available: 0, stripExtra: 0 })).toEqual({
            shown: 3,
            strip: true,
        });
    });
});
