import { describe, expect, it } from 'vitest';
import type { Bar } from '@merix/chart';
import {
    aggregateBars,
    baseTimeframe,
    isDailyTimeframe,
    parseChartTimeframe,
    periodStart,
    sessionTime,
    TIMEFRAME_LIMITS,
    timeframeCount,
    timeframeUnit,
    toDisplayUnit,
} from '../src/index.js';

const bar = (date: string, o: number, h: number, l: number, c: number, volume?: number): Bar => ({
    time: sessionTime(date),
    open: o,
    high: h,
    low: l,
    close: c,
    ...(volume === undefined ? {} : { volume }),
    isClosed: true,
});

describe('daily', () => {
    it('sessionTime là nửa đêm UTC+7', () => {
        expect(sessionTime('2026-12-18')).toBe(Date.UTC(2026, 11, 18) - 7 * 3600 * 1000);
    });

    it('toDisplayUnit chia nghìn cho VND, giữ nguyên điểm', () => {
        expect(toDisplayUnit(47050, 'VND')).toBe(47.05);
        expect(toDisplayUnit(1643.33, 'POINT')).toBe(1643.33);
    });

    it('isDailyTimeframe', () => {
        expect(isDailyTimeframe('5m')).toBe(false);
        expect(isDailyTimeframe('1W')).toBe(true);
    });

    it('1D trả nguyên mảng, mảng rỗng trả rỗng', () => {
        const bars = [bar('2026-12-18', 1, 2, 1, 2)];
        expect(aggregateBars(bars, '1D')).toBe(bars);
        expect(aggregateBars([], '1W')).toEqual([]);
    });

    it('tuần cắt ngang năm (nghỉ 01/01) gộp thành một nến', () => {
        const bars = [
            bar('2025-12-29', 10, 12, 9, 11, 100),
            bar('2025-12-30', 11, 15, 10, 14, 200),
            bar('2025-12-31', 14, 14, 8, 9, 300),
            bar('2026-01-02', 9, 13, 9, 12, 400),
            bar('2026-01-05', 12, 20, 12, 19, 500),
        ];
        const weekly = aggregateBars(bars, '1W');
        expect(weekly).toHaveLength(2);
        expect(weekly[0]).toEqual({
            time: sessionTime('2025-12-29'),
            open: 10,
            high: 15,
            low: 8,
            close: 12,
            volume: 1000,
            isClosed: true,
            first: bars[0],
            sessions: 4,
        });
        expect(weekly[1]!.time).toBe(sessionTime('2026-01-05'));
    });

    it('tháng chỉ có một phiên: nến gộp bằng chính phiên đó', () => {
        const one = bar('2026-03-10', 5, 6, 4, 5.5, 10);
        const bars = [bar('2026-02-27', 1, 2, 1, 2, 1), one];
        const monthly = aggregateBars(bars, '1M');
        expect(monthly).toHaveLength(2);
        expect(monthly[1]).toEqual({ ...one, first: one, sessions: 1 });
    });

    it('a grouped bar carries its first session unchanged, with fields of its own', () => {
        const halted = { ...bar('2026-12-14', 5, 5, 5, 5, 0), ohlcFilled: true };
        const [week] = aggregateBars([halted, bar('2026-12-15', 6, 7, 5, 6, 90)], '1W');
        expect(week!.first).toBe(halted);
        expect(week!.sessions).toBe(2);
        expect(week!.volume).toBe(90);
    });

    it('volume: chỉ cộng phiên có volume; không phiên nào có thì undefined', () => {
        const mixed = aggregateBars(
            [bar('2026-12-14', 1, 2, 1, 2), bar('2026-12-15', 2, 3, 2, 3, 50)],
            '1W',
        );
        expect(mixed[0]!.volume).toBe(50);
        const none = aggregateBars(
            [bar('2026-12-14', 1, 2, 1, 2), bar('2026-12-15', 2, 3, 2, 3)],
            '1W',
        );
        expect(none[0]!.volume).toBeUndefined();
        expect('volume' in none[0]!).toBe(false);
    });

    it('periodStart: thứ Hai đầu tuần, ngày 1 của tháng, theo lịch giờ Việt Nam; 1D giữ nguyên', () => {
        const thursday = sessionTime('2026-12-17');
        expect(periodStart(thursday, '1D')).toBe(thursday);
        expect(periodStart(thursday, '1W')).toBe(sessionTime('2026-12-14'));
        expect(periodStart(sessionTime('2026-12-20'), '1W')).toBe(sessionTime('2026-12-14'));
        expect(periodStart(thursday, '1M')).toBe(sessionTime('2026-12-01'));
        expect(periodStart(sessionTime('2026-01-15'), '1M')).toBe(sessionTime('2026-01-01'));
        // 00:30 thứ Hai 21/12 giờ Việt Nam vẫn là chủ nhật theo UTC: phải ra tuần mới.
        const mondayVn = sessionTime('2026-12-21') + 30 * 60_000;
        expect(periodStart(mondayVn, '1W')).toBe(sessionTime('2026-12-21'));
        // 00:30 ngày 01/12 giờ Việt Nam vẫn là 30/11 theo UTC: phải ra tháng 12.
        expect(periodStart(sessionTime('2026-12-01') + 30 * 60_000, '1M')).toBe(
            sessionTime('2026-12-01'),
        );
    });
});

describe('custom timeframe groups', () => {
    /** Các phiên thứ Hai tới thứ Sáu từ `from` tới `to`. */
    const weekdays = (from: string, to: string): Bar[] => {
        const out: Bar[] = [];
        for (let day = Date.parse(from); day <= Date.parse(to); day += 86_400_000) {
            const date = new Date(day);
            if (date.getUTCDay() % 6 !== 0)
                out.push(bar(date.toISOString().slice(0, 10), 1, 2, 0.5, 1.5, 10));
        }
        return out;
    };
    const times = (bars: readonly Bar[]) => bars.map((b) => b.time);

    it('3M groups quarters', () => {
        const out = aggregateBars(weekdays('2026-01-02', '2026-06-30'), '3M');
        // Phiên đầu có trong quý, không phải ngày đầu quý (01/01 nghỉ).
        expect(times(out)).toEqual([sessionTime('2026-01-02'), sessionTime('2026-04-01')]);
    });

    it('2W groups from the fixed Monday', () => {
        const daily = [
            bar('2026-12-21', 1, 2, 0.5, 1.5),
            bar('2026-12-24', 1, 2, 0.5, 1.5),
            bar('2026-12-28', 1, 2, 0.5, 1.5),
        ];
        expect(times(aggregateBars(daily, '2W'))).toEqual([
            sessionTime('2026-12-21'),
            sessionTime('2026-12-28'),
        ]);
        expect(periodStart(sessionTime('2000-01-16'), '2W')).toBe(sessionTime('2000-01-03'));
    });

    it('3D counts weekdays from the fixed Monday, over the weekend', () => {
        const daily = weekdays('2026-12-07', '2026-12-18');
        const out = aggregateBars(daily, '3D');
        expect(out.map((b) => b.volume)).toEqual([10, 30, 30, 30]);
        expect(times(out)).toEqual([0, 1, 4, 7].map((i) => daily[i]!.time));
        // Thứ Hai 14/12 thuộc nhóm mở đầu thứ Sáu 11/12.
        expect(periodStart(sessionTime('2026-12-14'), '3D')).toBe(sessionTime('2026-12-11'));
    });

    it.each(['2D', '3D', '7D'])('%s groups do not move when a session is appended', (tf) => {
        const all = weekdays('2026-11-02', '2026-12-18');
        for (let count = 1; count < all.length; count += 1) {
            const before = aggregateBars(all.slice(0, count), tf);
            const after = aggregateBars(all.slice(0, count + 1), tf);
            // Nhóm cuối có thể nhận thêm phiên, nhưng vẫn mở đầu ở phiên cũ.
            expect(after.slice(0, before.length - 1)).toEqual(before.slice(0, -1));
            expect(after[before.length - 1]!.time).toBe(before.at(-1)!.time);
        }
    });

    it.each(['2D', '3D', '7D'])('%s groups do not move when older days are prepended', (tf) => {
        const all = weekdays('2026-11-02', '2026-12-18');
        const whole = aggregateBars(all, tf);
        for (let from = 1; from < all.length; from += 1) {
            // Nhóm đầu của phần đang có còn có thể thiếu phiên của trang cũ hơn.
            const part = aggregateBars(all.slice(from), tf).slice(1);
            expect(part).toEqual(part.length > 0 ? whole.slice(-part.length) : []);
        }
    });

    it('a holiday shortens its own group only', () => {
        const all = weekdays('2026-12-07', '2026-12-18');
        const holiday = sessionTime('2026-12-15');
        const open = all.filter((b) => b.time !== holiday);
        expect(times(aggregateBars(open, '3D'))).toEqual(times(aggregateBars(all, '3D')));
        expect(aggregateBars(open, '3D').map((b) => b.volume)).toEqual([10, 30, 20, 30]);
    });
});

describe('chart timeframes', () => {
    it('parseChartTimeframe đọc số ngày, tuần, tháng và trả dạng chuẩn', () => {
        const cases: [string, string][] = [
            ['3', '3D'],
            ['3d', '3D'],
            ['3D', '3D'],
            [' 2 w ', '2W'],
            ['6m', '6M'],
            ['6M', '6M'],
            ['01D', '1D'],
            ['60D', '60D'],
            ['52W', '52W'],
            ['24M', '24M'],
        ];
        for (const [text, want] of cases) expect(parseChartTimeframe(text)).toBe(want);
    });

    it('parseChartTimeframe từ chối số 0, vượt giới hạn, số lẻ, giờ và chuỗi rỗng', () => {
        for (const text of ['0', '0D', '61D', '53W', '25M', '1.5D', '1,5', '1H', '', '  ', 'D'])
            expect(parseChartTimeframe(text)).toBeNull();
        expect(TIMEFRAME_LIMITS).toEqual({ D: 60, W: 52, M: 24 });
    });

    it('đơn vị, số và khung gốc', () => {
        expect(timeframeUnit('3D')).toBe('D');
        expect(timeframeUnit('12M')).toBe('M');
        expect(timeframeCount('12M')).toBe(12);
        expect(timeframeCount('1W')).toBe(1);
        expect(baseTimeframe('3D')).toBe('1D');
        expect(baseTimeframe('2W')).toBe('1W');
        expect(baseTimeframe('6M')).toBe('1M');
        expect(baseTimeframe('1D')).toBe('1D');
    });
});
