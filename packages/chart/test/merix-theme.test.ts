import { describe, expect, it } from 'vitest';
import { contrast } from '../src/ink.js';
import { DARK_THEME, LIGHT_THEME, themeStyles } from '../src/theme.js';

describe('màu MERIX', () => {
    it('nến tăng/giảm và nền theo token MERIX', () => {
        const s = themeStyles('dark');
        expect(s).toBe(DARK_THEME);
        expect(s.background).toBe('#0a0d13');
        expect(s.candle.upColor).toBe('#16c784');
        expect(s.candle.downColor).toBe('#f0435b');
    });

    it('lưới, trục và nhãn con trỏ có màu khác nhau', () => {
        const s = themeStyles('dark');
        expect(new Set([s.grid.color, s.axis.lineColor, s.axisLabel.background]).size).toBe(3);
        expect(s.grid.color).toBe('#181e2a');
        expect(s.axisLabel.background).toBe('#3a4357');
        expect(s.crosshair.color).toBe('#5f6a7e');
    });

    it('nền sáng: chữ trục, nến và chữ trong nhãn đủ tương phản', () => {
        const s = themeStyles('light');
        expect(s).toBe(LIGHT_THEME);
        for (const color of [s.axis.textColor, s.candle.upColor, s.candle.downColor, s.line.color])
            expect(contrast(color, s.background), color).toBeGreaterThanOrEqual(4.5);
        expect(contrast(s.crosshair.color, s.background)).toBeGreaterThanOrEqual(3);
    });
});
