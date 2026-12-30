import { describe, expect, it } from 'vitest';
import {
    dateTime,
    datePattern,
    formatDate,
    isoDate,
    parseDate,
    shortfallNotice,
    writeDate,
} from './navigation';

const EARLIEST = Date.UTC(2020, 2, 4, 17); // nửa đêm 05/03/2020 giờ Việt Nam

describe('navigation', () => {
    it('reads a date in the reader’s own order', () => {
        expect(datePattern('vi')).toBe('dd/mm/yyyy');
        expect(datePattern('en')).toBe('mm/dd/yyyy');
        expect(parseDate('28/12/2026', 'vi')).toEqual({ year: 2026, month: 12, day: 28 });
        expect(parseDate('2026-12-28', 'en')).toEqual({ year: 2026, month: 12, day: 28 });
        expect(parseDate('31/02/2026', 'vi')).toBeNull();
        expect(parseDate('2026-12-28', 'vi')).toBeNull();
        expect(parseDate('12/28/2026', 'en')).toEqual({ year: 2026, month: 12, day: 28 });
        expect(parseDate('28/12/2026', 'en')).toBeNull();
    });

    it('writes a date back the same way', () => {
        const day = { year: 2026, month: 3, day: 5 };
        expect(isoDate(day)).toBe('2026-03-05');
        expect(formatDate(day, 'vi')).toBe('05/03/2026');
        expect(formatDate(day, 'en')).toBe('03/05/2026');
        expect(writeDate('2023-11-15', 'vi')).toBe('15/11/2023');
        expect(writeDate('2023-11-15', 'en')).toBe('11/15/2023');
    });

    it('a date is the session’s midnight in UTC+7', () => {
        expect(dateTime({ year: 2026, month: 12, day: 28 })).toBe(Date.UTC(2026, 11, 27, 17));
    });

    it('shortfall notices', () => {
        expect(shortfallNotice({ reached: true, earliest: EARLIEST }, 'vi')).toBeNull();
        expect(
            shortfallNotice({ reached: false, shortfall: 'exhausted', earliest: EARLIEST }, 'vi'),
        ).toEqual({ key: 'nav.earliestData', params: { date: '05/03/2020' } });
        expect(
            shortfallNotice({ reached: false, shortfall: 'capped', earliest: EARLIEST }, 'en'),
        ).toEqual({ key: 'nav.loadedBackTo', params: { date: '03/05/2020' } });
        expect(
            shortfallNotice({ reached: false, shortfall: 'failed', earliest: EARLIEST }, 'vi'),
        ).toEqual({ key: 'nav.historyFailed', params: { date: '05/03/2020' } });
        expect(
            shortfallNotice({ reached: false, shortfall: 'detached', earliest: EARLIEST }, 'vi'),
        ).toEqual({ key: 'nav.loadedOnlyBackTo', params: { date: '05/03/2020' } });
        expect(shortfallNotice({ reached: false, earliest: null }, 'vi')).toBeNull();
    });
});
