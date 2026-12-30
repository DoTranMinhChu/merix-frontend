import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sessionDate, sessionTime, toDailyBars, type DailyBarsPayload } from '../src/index.js';
import fixture from './fixtures/chart-bars.json';

const payload = fixture as DailyBarsPayload;
const sha = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex');

const one = (unit: DailyBarsPayload['unit'], over: object = {}): DailyBarsPayload => ({
    unit,
    bars: [
        {
            date: '2024-02-15',
            open: 45000,
            high: 45500,
            low: 44500,
            close: 45200,
            volume: 1234567,
            ohlcFilled: false,
            openRaw: 50000,
            closeRaw: null,
            ...over,
        },
    ],
});

describe('toDailyBars', () => {
    it('prices are in thousands, volume is untouched', () => {
        expect(toDailyBars(one('VND'))).toEqual([
            {
                time: sessionTime('2024-02-15'),
                open: 45,
                high: 45.5,
                low: 44.5,
                close: 45.2,
                volume: 1234567,
                isClosed: true,
                ohlcFilled: false,
                raw: { open: 50, high: null, low: null, close: null },
            },
        ]);
        expect(toDailyBars(one('VND', { volume: null }))[0]).not.toHaveProperty('volume');
    });

    it('a high below the open is widened', () => {
        const [bar] = toDailyBars(one('VND', { high: 44800, low: 45100 }));
        expect([bar!.high, bar!.low]).toEqual([45.2, 45]);
    });

    it('a suspect bar keeps its mark, other bars carry none', () => {
        expect(toDailyBars(one('VND', { ohlcSuspect: true }))[0]!.ohlcSuspect).toBe(true);
        expect(toDailyBars(one('VND', { ohlcSuspect: false }))[0]).not.toHaveProperty(
            'ohlcSuspect',
        );
    });

    it('index levels keep points', () => {
        const [bar] = toDailyBars(one('POINT'));
        expect([bar!.open, bar!.close, bar!.raw.open]).toEqual([45000, 45200, 50000]);
    });

    it('sessionDate is the inverse of sessionTime', () => {
        for (const { date } of payload.bars) expect(sessionDate(sessionTime(date))).toBe(date);
    });

    // Mã băm lấy từ `toEngineBars`/`dayOf` của trang biểu đồ trước khi chuyển mã sang đây.
    it('gives the same numbers as the former chart page conversion', () => {
        const vnd = toDailyBars(payload);
        expect(vnd).toHaveLength(700);
        expect(sha(vnd)).toBe('03142a206d12c95a73cfeac523954067efe886ff851b2ba0401d5be6e47c41a7');
        expect(sha(toDailyBars({ ...payload, unit: 'POINT' }))).toBe(
            '98fa90db4a0e69263b5c5761c746bee11564426a5091d37909e1603a30b027bb',
        );
        expect(sha(vnd.map((b) => sessionDate(b.time)))).toBe(
            'ba4dd1da19fe23a89f538041bf0d02b5b138abea2cc1feb2b3c8ce167652d651',
        );
    });
});
