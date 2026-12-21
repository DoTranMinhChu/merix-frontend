import { describe, expect, it } from 'vitest';
import { computeVolumeProfile } from '../src/renderer/volume-profile.js';
import type { Bar } from '../src/types.js';

function bar(low: number, high: number, volume: number, up = true, time = 0): Bar {
    return {
        time,
        open: up ? low : high,
        high,
        low,
        close: up ? high : low,
        volume,
        isClosed: true,
    };
}

const base = { from: 0, to: 99, rows: 24, tick: 0.05, valueArea: 0.7 };

describe('a volume profile', () => {
    it('cuts rows on the tick grid: never finer than one tick, edges on tick multiples', () => {
        // 22.00 to 22.50 is ten ticks of 0.05: asked for 24 rows, it gets one per tick.
        const profile = computeVolumeProfile([bar(22, 22.5, 1000)], base)!;
        expect(profile.rows).toHaveLength(11);
        for (const row of profile.rows) {
            expect(row.high - row.low).toBeCloseTo(0.05, 9);
            expect(Math.abs(row.low / 0.05 - Math.round(row.low / 0.05))).toBeLessThan(1e-9);
        }
        expect(profile.rows[0]!.low).toBe(22);
        expect(profile.rows.at(-1)!.high).toBe(22.55);
    });

    it('merges ticks into whole-tick rows when the range holds more ticks than rows', () => {
        // 100 ticks of 0.01 into at most 24 rows: rows of 5 ticks, edges on 0.05.
        const profile = computeVolumeProfile([bar(20, 20.99, 990)], { ...base, tick: 0.01 })!;
        expect(profile.rows.length).toBeLessThanOrEqual(24);
        const height = profile.rows[0]!.high - profile.rows[0]!.low;
        expect(Math.round(height / 0.01)).toBeGreaterThanOrEqual(5);
        for (const row of profile.rows) {
            expect(Math.abs(row.low / height - Math.round(row.low / height))).toBeLessThan(1e-6);
        }
    });

    it("spreads a bar's volume evenly over the ticks between its low and high", () => {
        // Five ticks, one per row: 100 each.
        const profile = computeVolumeProfile([bar(10, 10.2, 500)], base)!;
        expect(profile.rows.map((row) => row.up + row.down)).toEqual([100, 100, 100, 100, 100]);
        expect(profile.total).toBe(500);
    });

    it("keeps rising and falling bars' volume apart", () => {
        const profile = computeVolumeProfile(
            [bar(10, 10.04, 300, true), bar(10, 10.04, 100, false)],
            base,
        )!;
        expect(profile.rows).toHaveLength(1);
        expect(profile.rows[0]).toMatchObject({ up: 300, down: 100 });
    });

    it('reads only the bars between from and to', () => {
        const bars = [bar(10, 10, 1), bar(11, 11, 2), bar(12, 12, 4), bar(13, 13, 8)];
        const profile = computeVolumeProfile(bars, { ...base, from: 1, to: 2, tick: 1 })!;
        expect(profile.total).toBe(6);
        expect(profile.rows[0]!.low).toBe(11);
    });

    it('is nothing when no bar in range traded', () => {
        expect(computeVolumeProfile([bar(10, 11, 0)], base)).toBeNull();
        expect(computeVolumeProfile([], base)).toBeNull();
    });

    it('finds the point of control at the row that traded most', () => {
        const bars = [bar(10, 10, 100), bar(10.5, 10.5, 900), bar(11, 11, 300)];
        const profile = computeVolumeProfile(bars, { ...base, tick: 0.5 })!;
        expect(profile.rows[profile.poc]!.low).toBe(10.5);
    });

    it('breaks a tie for the point of control towards the last close, then the lower row', () => {
        const tie = [bar(10, 10, 500), bar(12, 12, 500)];
        // Last close 12: the upper row wins.
        const nearLast = computeVolumeProfile(tie, { ...base, tick: 1 })!;
        expect(nearLast.rows[nearLast.poc]!.low).toBe(12);

        // Last close 11.5, exactly between the rows' middles (10.5 and 12.5): the lower one wins.
        const between = [bar(10, 10, 500), bar(12, 12, 500), bar(11.5, 11.5, 0.0001)];
        const even = computeVolumeProfile(between, { ...base, tick: 1 })!;
        expect(even.rows[even.poc]!.low).toBe(10);
    });

    it('grows the value area from the point of control until it holds 70% of the volume', () => {
        // Rows 10..14 with volumes 5, 20, 50, 15, 10 (total 100).
        const volumes = [5, 20, 50, 15, 10];
        const bars = volumes.map((volume, index) => bar(10 + index, 10 + index, volume));
        const profile = computeVolumeProfile(bars, { ...base, tick: 1 })!;
        expect(profile.rows[profile.poc]!.low).toBe(12);
        // 50, then 20 below (70): done.
        expect(profile.rows[profile.valueAreaLow]!.low).toBe(11);
        expect(profile.rows[profile.valueAreaHigh]!.low).toBe(12);
        expect(profile.valueAreaLowPrice).toBe(11);
        expect(profile.valueAreaHighPrice).toBe(13);
    });

    it('leaves out the bars the caller excludes, such as the auctions', () => {
        const bars = [bar(10, 10, 900, true, 1), bar(11, 11, 100, true, 2)];
        const profile = computeVolumeProfile(bars, {
            ...base,
            tick: 1,
            exclude: (time) => time === 1,
        })!;
        expect(profile.total).toBe(100);
        expect(profile.rows[profile.poc]!.low).toBe(11);
    });

    it('traces the developing point of control bar by bar when asked', () => {
        const bars = [bar(10, 10, 100), bar(11, 11, 50), bar(11, 11, 100)];
        const profile = computeVolumeProfile(bars, { ...base, tick: 1, developing: true })!;
        // The POC row's middle after each bar: 10, still 10, then 11 (150 > 100).
        expect(profile.developing).toEqual([10.5, 10.5, 11.5]);
    });

    it('is nothing for a row count that is not a whole number of at least one', () => {
        for (const rows of [Number.NaN, 0, -3, 2.5, Infinity]) {
            expect(
                computeVolumeProfile([bar(22, 22.5, 1000)], { ...base, rows }),
                String(rows),
            ).toBeNull();
        }
    });

    it('never cuts more rows than a profile may have, whatever it is asked for', () => {
        const profile = computeVolumeProfile([bar(1000, 1100, 1000)], {
            ...base,
            tick: 0.01,
            rows: 100_000,
        })!;
        expect(profile.rows.length).toBeLessThanOrEqual(200);
    });

    it('treats two rows a rounding error apart as a tie', () => {
        // 0.1 + 0.2 is 0.30000000000000004: the two rows traded the same.
        const bars = [bar(12, 12, 0.1), bar(12, 12, 0.2), bar(10, 10, 0.3), bar(11.5, 11.5, 1e-9)];
        const profile = computeVolumeProfile(bars, { ...base, tick: 1 })!;
        // Last close 11.5 sits between the rows' middles: the lower one, not the float noise.
        expect(profile.rows[profile.poc]!.low).toBe(10);
    });

    it('gives the same answer for the same bars every time', () => {
        const bars = Array.from({ length: 200 }, (_unused, index) =>
            bar(20 + (index % 7) * 0.05, 20.3 + (index % 5) * 0.05, 1000 + index, index % 2 === 0),
        );
        const a = computeVolumeProfile(bars, { ...base, to: 199 });
        const b = computeVolumeProfile(bars, { ...base, to: 199 });
        expect(a).toEqual(b);
    });
});
