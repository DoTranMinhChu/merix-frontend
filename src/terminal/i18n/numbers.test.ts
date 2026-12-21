// Chép nguyên từ broker_intelligence `frontend/test/numbers.test.ts` ở commit `750b1eb`.
import { describe, expect, it } from 'vitest';
import { formatNumber, parseNumber } from './numbers';

// A price box a broker types into has to read the number the way they wrote
// it — "1.300,5" in Hanoi and "1,300.5" in London are the same price.
describe('parseNumber', () => {
    it("reads each locale's grouped form", () => {
        expect(parseNumber('1.300,5', 'vi')).toBe(1300.5);
        expect(parseNumber('1,300.5', 'en')).toBe(1300.5);
        expect(parseNumber('1.300.000', 'vi')).toBe(1_300_000);
        expect(parseNumber('1,300,000', 'en')).toBe(1_300_000);
    });

    it('reads a plain number with either decimal mark in either locale', () => {
        for (const locale of ['vi', 'en']) {
            expect(parseNumber('1300.5', locale)).toBe(1300.5);
            expect(parseNumber('1300,5', locale)).toBe(1300.5);
            expect(parseNumber('0,25', locale)).toBe(0.25);
            expect(parseNumber('42', locale)).toBe(42);
        }
    });

    it('reads a lone locale group mark before three digits as grouping', () => {
        // A VND price typed the Vietnamese way: twenty-one thousand five hundred.
        expect(parseNumber('21.500', 'vi')).toBe(21_500);
        expect(parseNumber('21,500', 'en')).toBe(21_500);
        // The same text in the other locale is a decimal.
        expect(parseNumber('21.500', 'en')).toBe(21.5);
        expect(parseNumber('21,500', 'vi')).toBe(21.5);
    });

    it('keeps a sign and ignores surrounding and grouping spaces', () => {
        expect(parseNumber(' -12,5 ', 'vi')).toBe(-12.5);
        expect(parseNumber('+3', 'en')).toBe(3);
        expect(parseNumber('\u22127.25', 'en')).toBe(-7.25);
        // A plain space, then a no-break space: both group thousands.
        expect(parseNumber('1 300,5', 'vi')).toBe(1300.5);
        expect(parseNumber('1 300,5', 'vi')).toBe(1300.5);
    });

    it('reads minus zero as zero', () => {
        expect(Object.is(parseNumber('-0', 'en'), 0)).toBe(true);
        expect(Object.is(parseNumber('-0,0', 'vi'), 0)).toBe(true);
    });

    it('refuses what is not a number rather than guessing', () => {
        for (const text of [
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
            '--1',
        ]) {
            expect(parseNumber(text, 'vi'), text).toBeNull();
            expect(parseNumber(text, 'en'), text).toBeNull();
        }
        expect(parseNumber('1e5', 'en')).toBeNull();
        expect(parseNumber('Infinity', 'en')).toBeNull();
    });

    it('reads a misplaced group mark as an error, not a different number', () => {
        expect(parseNumber('1.30,5', 'vi')).toBeNull();
        expect(parseNumber('12,34.5', 'en')).toBeNull();
    });
});

describe('formatNumber', () => {
    it("writes each locale's own marks", () => {
        expect(formatNumber(1300.5, 'vi', { precision: 2 })).toBe('1.300,50');
        expect(formatNumber(1300.5, 'en', { precision: 2 })).toBe('1,300.50');
    });

    it('shortens only large numbers when asked to be compact', () => {
        expect(formatNumber(100_700_000, 'vi', { compact: true })).toBe('100,7\u00a0Tr');
        expect(formatNumber(100_700_000, 'en', { compact: true })).toBe('100.7M');
        expect(formatNumber(999_999, 'en', { compact: true, precision: 0 })).toBe('999,999');
        expect(formatNumber(-2_345_000_000, 'en', { compact: true })).toBe('-2.3B');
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
        expect(formatNumber(Number.NaN, 'en')).toBe('—');
        expect(formatNumber(Number.POSITIVE_INFINITY, 'vi')).toBe('—');
    });
});
