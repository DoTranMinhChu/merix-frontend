import { describe, expect, it } from 'vitest';
import { DARK_THEME, themeStyles } from '../src/theme.js';
describe('màu MERIX', () => {
    it('nến tăng/giảm và nền theo token MERIX', () => {
        const s = themeStyles('dark');
        expect(s).toBe(DARK_THEME);
        expect(s.background).toBe('#0a0d13');
        expect(s.candle.upColor).toBe('#16c784');
        expect(s.candle.downColor).toBe('#f0435b');
    });
});
