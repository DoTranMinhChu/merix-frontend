// Dựa trên broker_intelligence `frontend/src/components/palette.ts` (`750b1eb`); đã sửa: thêm khoá
// tên màu (`colourName`), để ô màu có tên đọc được thay cho mã hex.
import type { TerminalKey } from '../i18n';
import '../i18n/vi-panels';
import { currentTheme } from '../theme';

/** The swatches every colour setting offers on the dark background. */
export const PALETTE = [
    '#60A5FA',
    '#22C55E',
    '#EF4444',
    '#FBBF24',
    '#A78BFA',
    '#F472B6',
    '#2DD4BF',
    '#F9FAFB',
];

const NAMES: Record<string, TerminalKey> = {
    '#60A5FA': 'colour.blue',
    '#22C55E': 'colour.green',
    '#EF4444': 'colour.red',
    '#FBBF24': 'colour.amber',
    '#A78BFA': 'colour.violet',
    '#F472B6': 'colour.pink',
    '#2DD4BF': 'colour.teal',
    '#F9FAFB': 'colour.white',
    '#182E37': 'colour.black',
};

/** Ô màu của nền đang mở: trên nền sáng, ô trắng nhường chỗ cho ô đen. */
export const palette = (): readonly string[] =>
    currentTheme() === 'light' ? [...PALETTE.slice(0, -1), '#182E37'] : PALETTE;

/** Khoá catalog tên của một màu của `palette()`. */
export const colourName = (colour: string): TerminalKey => NAMES[colour]!;
