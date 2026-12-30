import { expect, it } from 'vitest';
import { numberFormat } from '../src/index.js';

it.each(['vi', 'vi-VN', 'en-US'])('a price reads the same in %s', (locale) => {
    const two = { minimumFractionDigits: 2, maximumFractionDigits: 2 };
    expect(numberFormat(locale, two).format(44.6)).toBe('44.60');
    expect(numberFormat(locale, two).format(1574.46)).toBe('1,574.46');
    expect(numberFormat(locale, two).format(-0.5)).toBe('\u22120.50');
});

it.each([
    [3_800_000, '3.8tr', '3.8M'],
    [420_000, '420k', '420K'],
    [999_960, '1tr', '1M'],
    [-1_250_000_000, '\u22121.3tỷ', '\u22121.3B'],
    [2_000_000_000_000, '2 nghìn tỷ', '2T'],
    [950, '950', '950'],
])('%d is short as %s', (value, vi, en) => {
    const short = { notation: 'compact', maximumFractionDigits: 1 } as const;
    expect(numberFormat('vi-VN', short).format(value)).toBe(vi);
    expect(numberFormat('en-US', short).format(value)).toBe(en);
});
