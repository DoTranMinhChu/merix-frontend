// Dựa trên broker_intelligence `frontend/test/numbers.test.ts` ở commit `750b1eb`; đã sửa: một luật
// đọc và một kiểu viết ở mọi ngôn ngữ.
import { describe, expect, it } from 'vitest';
import { formatNumber, parseNumber } from './numbers';

describe('parseNumber', () => {
    it.each([
        // Dấu thập phân: cả chấm và phẩy.
        ['44.6', 44.6],
        ['44,6', 44.6],
        ['0,25', 0.25],
        ['1300,5', 1300.5],
        ['1,25', 1.25],
        ['1,5000', 1.5],
        ['42', 42],
        // Một dấu phẩy trước đúng ba chữ số là hàng nghìn, như trang viết; chấm thì luôn là thập phân.
        ['1,574', 1574],
        ['21,500', 21_500],
        ['21.500', 21.5],
        ['1.574', 1.574],
        ['0,500', 0.5],
        ['1574,250', 1574.25],
        // Đủ hai dấu: dấu sau là thập phân.
        ['1,574.46', 1574.46],
        ['1.574,46', 1574.46],
        // Một dấu nhiều lần chỉ có thể là hàng nghìn.
        ['1,300,000', 1_300_000],
        ['1.300.000', 1_300_000],
        // Dấu cộng trừ, khoảng trắng quanh số và giữa hàng nghìn.
        [' -12,5 ', -12.5],
        ['+3', 3],
        ['\u22127.25', -7.25],
        ['\u22121,574', -1574],
        ['1 300,5', 1300.5],
        ['1\u00a0300,5', 1300.5],
    ])('%s is %d', (text, value) => {
        expect(parseNumber(text)).toBe(value);
    });

    it('reads minus zero as zero', () => {
        expect(Object.is(parseNumber('-0'), 0)).toBe(true);
        expect(Object.is(parseNumber('-0,0'), 0)).toBe(true);
    });

    it.each([
        '',
        '   ',
        '-',
        '+',
        '.',
        ',',
        'abc',
        '12a',
        '1.2.3,4,5',
        '1,30.5',
        '1.30,5',
        '12,34.5',
        '--1',
        '1e5',
        'Infinity',
    ])('refuses "%s" rather than guessing', (text) => {
        expect(parseNumber(text)).toBeNull();
    });
});

describe('formatNumber', () => {
    it.each(['vi', 'en'])('writes a price like the price board in %s', (locale) => {
        expect(formatNumber(44.6, locale, { precision: 2 })).toBe('44.60');
        expect(formatNumber(1574.46, locale, { precision: 2 })).toBe('1,574.46');
        expect(formatNumber(-1300.5, locale, { precision: 2 })).toBe('\u22121,300.50');
        expect(parseNumber(formatNumber(-1574, locale))).toBe(-1574);
    });

    it('shortens only large numbers when asked to be compact', () => {
        expect(formatNumber(3_800_000, 'vi', { compact: true })).toBe('3.8tr');
        expect(formatNumber(100_700_000, 'en', { compact: true })).toBe('100.7M');
        expect(formatNumber(999_999, 'en', { compact: true, precision: 0 })).toBe('999,999');
        expect(formatNumber(-2_345_000_000, 'en', { compact: true })).toBe('\u22122.3B');
    });

    it('keeps a precision Intl would refuse inside its range', () => {
        expect(formatNumber(1.5, 'en', { precision: -1 })).toBe('2');
        expect(formatNumber(1.5, 'en', { precision: 2.7 })).toBe('1.50');
        expect(formatNumber(1, 'en', { precision: 99 })).toBe('1.' + '0'.repeat(20));
    });

    it('ignores precision when it writes a compact figure', () => {
        expect(formatNumber(100_700_000, 'en', { compact: true, precision: 4 })).toBe('100.7M');
    });

    it('shows a dash for a value that is not a number', () => {
        expect(formatNumber(Number.NaN, 'en')).toBe('–');
        expect(formatNumber(Number.POSITIVE_INFINITY, 'vi')).toBe('–');
    });
});
