import { describe, expect, it } from 'vitest';
import { timeframeMinutes } from '../src/daily.js';
import { TIMEFRAMES, stepMsFor, timeframeParts } from '../src/timeframes.js';

const DAY = 86_400_000;

describe('timeframes', () => {
    it('offers the monthly chart on the ladder', () => {
        expect(TIMEFRAMES).toContain('1M');
    });

    it('reads a capital M as a month and a small m as a minute', () => {
        expect(timeframeParts('1M')).toEqual({ count: 1, unit: 'month' });
        expect(timeframeParts('1m')).toEqual({ count: 1, unit: 'minute' });
        expect(stepMsFor('1m')).toBe(60_000);
        // Nominal, for ordering and for "is this daily or longer": a month is no
        // fixed number of milliseconds, and nothing here pretends it is.
        expect(stepMsFor('1M')).toBeGreaterThan(stepMsFor('1W'));
        expect(stepMsFor('1M')).toBeGreaterThanOrEqual(28 * DAY);
    });

    it('no longer reads 45M as forty-five minutes', () => {
        expect(stepMsFor('45M')).toBe(0);
        expect(timeframeParts('45M')).toBeNull();
    });

    it('reads hours, days and weeks in either case', () => {
        expect(timeframeParts('3h')).toEqual({ count: 3, unit: 'hour' });
        expect(timeframeParts('4H')).toEqual({ count: 4, unit: 'hour' });
        expect(timeframeParts('1d')).toEqual({ count: 1, unit: 'day' });
        expect(timeframeParts('1W')).toEqual({ count: 1, unit: 'week' });
    });

    it('refuses a bar of several days, weeks or months rather than drawing daily ones under its name', () => {
        for (const timeframe of ['2D', '3W', '2M', '12M']) {
            expect(stepMsFor(timeframe), timeframe).toBe(0);
            expect(timeframeParts(timeframe), timeframe).toBeNull();
        }
    });

    it('counts the minutes of a chart bar from its name alone', () => {
        const minutes = ['1D', '3D', '1W', '2W', '1M', '6M'].map(timeframeMinutes);
        expect(minutes).toEqual([1_440, 4_320, 10_080, 20_160, 43_200, 259_200]);
    });

    it('reads nothing into nonsense', () => {
        for (const timeframe of ['', 'abc', '0m', '1.5h', '5x']) {
            expect(stepMsFor(timeframe), timeframe).toBe(0);
        }
    });
});
