// Đổi nến nhanh phải ra đúng từng bit như cách viết ban đầu. Các hàm `plain…` giữ cách viết ấy làm mốc.
import { scanHit } from '@merix/analysis';
import { compile, run, type FormulaOutput } from '@merix/formula';
import {
    aggregateBars,
    sessionDate,
    sessionTime,
    timeframeMinutes,
    toDailyBars,
    type DailyBar,
    type DailyBarsPayload,
} from '@merix/market';
import { describe, expect, it } from 'vitest';
import { toColumns } from '../../../src/terminal/formula/columns';
import { runProgram, USER_LIMITS, type BarColumns } from '../../../src/terminal/formula/engine';
import { cleanNumber, MAX_POINTS, sanitise } from '../../../src/terminal/formula/sanitise';
import { scanBytes, type ScanReply } from '../src/scan';
import { frame } from './fixtures/programs';

function plainSessionTime(date: string): number {
    const [y, m, d] = date.split('-').map(Number) as [number, number, number];
    return Date.UTC(y, m - 1, d) - 7 * 3_600_000;
}
function plainColumns(bars: readonly Omit<DailyBar, 'ohlcFilled' | 'raw'>[]): BarColumns {
    const column = (read: (bar: (typeof bars)[number]) => number) => Float64Array.from(bars, read);
    return {
        time: column((bar) => bar.time),
        open: column((bar) => bar.open),
        high: column((bar) => bar.high),
        low: column((bar) => bar.low),
        close: column((bar) => bar.close),
        volume: column((bar) => bar.volume ?? Number.NaN),
    };
}
function plainDense<T>(values: readonly unknown[], length: number, clean: (v: unknown) => T): T[] {
    return Array.from({ length: Math.min(length, MAX_POINTS) }, (_, i) => clean(values[i]));
}
/** `sanitise`, với mọi dãy dựng lại từ kết quả thô. Màu công thức tự chọn luôn hợp lệ. */
function plainSanitise(out: FormulaOutput) {
    const safe = sanitise(out);
    const numbers = (values: readonly unknown[], length = values.length) =>
        plainDense(values, length, cleanNumber);
    const flags = (values: readonly boolean[] | null) =>
        values && plainDense(values, values.length, (v) => v === true);
    return {
        ...safe,
        plots: safe.plots.map((plot, i) => {
            const { values, colors } = out.plots[i]!;
            return {
                ...plot,
                values: numbers(values),
                colors: colors && plainDense(colors, values.length, (v) => v ?? null),
            };
        }),
        fills: safe.fills.map((fill, i) => {
            const { lower, upper } = out.fills[i]!;
            const length = Math.max(lower.length, upper.length);
            return { ...fill, lower: numbers(lower, length), upper: numbers(upper, length) };
        }),
        filter: flags(out.filter),
        buy: flags(out.buy),
        sell: flags(out.sell),
        columns: safe.columns.map((column, i) => ({
            ...column,
            values: numbers(out.columns[i]!.values),
        })),
    };
}
function plainRun(source: string, bars: BarColumns, timeframe: string) {
    const { length } = bars.time;
    const column = (name: keyof BarColumns) =>
        Array.from({ length }, (_, i) => bars[name][i] ?? Number.NaN);
    return plainSanitise(
        run(compile(source).program!, {
            bars: {
                open: column('open'),
                high: column('high'),
                low: column('low'),
                close: column('close'),
                volume: column('volume'),
                time: column('time'),
                barIndex: Array.from({ length }, (_, i) => i),
            },
            params: {},
            imports: new Map(),
            intervalMinutes: timeframeMinutes(timeframe),
            budget: USER_LIMITS,
        }),
    );
}

/** Số giả ngẫu nhiên lặp lại được (mulberry32). */
function random(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state + 0x6d2b79f5) | 0;
        let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
        mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
        return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
    };
}

/** Giá đã điều chỉnh nên lẻ; có phiên nghỉ, phiên thiếu khối lượng, thiếu giá mở, cao, thấp. */
function market(seed: number): DailyBarsPayload {
    const next = random(seed);
    const factor = 0.4 + next() * 0.6;
    let price = 5_000 + next() * 90_000;
    const bars = [];
    for (let day = Date.UTC(2024, 0, 1); bars.length < 400; day += 86_400_000) {
        if (next() < 0.35) continue;
        price *= 1 + (next() - 0.5) * 0.08;
        const close = price * factor;
        const filled = next() < 0.08;
        const open = filled ? close : close * (1 + (next() - 0.5) * 0.04);
        bars.push({
            date: new Date(day).toISOString().slice(0, 10),
            open,
            high: filled ? close : Math.max(open, close) * (1 + next() * 0.02),
            low: filled ? close : Math.min(open, close) * (1 - next() * 0.02),
            close,
            volume: next() < 0.08 ? null : Math.floor(next() * 5e6),
            ohlcFilled: filled,
        });
    }
    return { unit: seed % 3 === 0 ? 'POINT' : 'VND', bars };
}

const FORMULAS = {
    RSI: 'indicator("R")\nvalue = rsi(close, 14)\nfilter(value < 45)\ncolumn("RSI", value)',
    volume: 'indicator("V")\nfilter(volume > sma(volume, 20))\ncolumn("V", volume)\ncolumn("A", sma(volume, 5))\nplot(volume)',
    prices: 'indicator("P")\nup = crossover(close, ema(close, 9))\ncolumn("L", low - open)\ncolumn("H", highest(high, 20))\nplot(ema(close, 9), colors = colorWhen(up, "green", "red"))',
    time: 'indicator("T")\ncolumn("I", interval())\ncolumn("D", dayOfWeek())\ncolumn("T", timestamp())\ncolumn("B", barIndex)',
};
const SEEDS = [1, 2, 3, 4, 5, 6];
const bytes = (columns: BarColumns) =>
    Object.entries(columns).map(([name, values]) => [name, Buffer.from(values.buffer)]);

describe('the fast conversion equals the plain one', () => {
    it('sessionTime, the first time and from memory, odd text too', () => {
        const start = Date.UTC(1970, 0, 1);
        // Nhiều hơn số ngày được nhớ: lượt sau có ngày đã quên, có ngày còn nhớ.
        const dates = Array.from({ length: 21_000 }, (_, i) =>
            new Date(start + i * 86_400_000).toISOString().slice(0, 10),
        );
        const odd = ['', 'x', '2026-02-30', '2026-1-5', '99-01-01', '-001-01-01', '2026-12-29T07'];
        const all = [...odd, ...dates, ...odd];
        const expected = all.map(plainSessionTime);
        expect(all.map(sessionTime)).toEqual(expected);
        expect(all.map(sessionTime)).toEqual(expected);
    });

    it('sanitise, on holes, odd values, uneven lengths and too many points', () => {
        const program = compile(
            'indicator("S")\nplot(close, colors = colorWhen(close > open, "green", "red"))\nfill(open, close)\nfilter(close > open)\ncolumn("C", close)',
        ).program!;
        const bar = { open: [1, 2, 3], close: [2, 1, 4] };
        const real = run(program, { bars: bar, params: {}, budget: USER_LIMITS });
        // eslint-disable-next-line no-sparse-arrays
        const odd = [1, , -0, Number.NaN, Infinity, 1e300, undefined, null, '7', 0.1 + 0.2];
        const long = Array.from({ length: MAX_POINTS + 2 }, (_, i) => i / 3);
        const cases = [
            { values: odd, colors: ['red'], lower: odd, upper: [5] },
            { values: [1], colors: ['red', 'green'], lower: [], upper: odd },
            { values: [], colors: [], lower: [], upper: [] },
            { values: long, colors: ['red'], lower: long, upper: [5] },
        ];
        for (const { values, colors, lower, upper } of cases) {
            const out = {
                ...real,
                plots: [{ ...real.plots[0]!, values, colors }],
                fills: [{ ...real.fills[0]!, lower, upper }],
                filter: values,
                columns: [{ ...real.columns[0]!, values }],
            } as unknown as FormulaOutput;
            const [safe, plain] = [sanitise(out), plainSanitise(out)];
            expect(safe.truncated).toBe(values === long);
            // Dãy nửa triệu điểm so bằng chuỗi: `toStrictEqual` mất vài giây.
            if (values === long) expect(JSON.stringify(safe) === JSON.stringify(plain)).toBe(true);
            else expect(safe).toStrictEqual(plain);
        }
    });

    it.each(['1D', '1W', '1M'])('bars, columns and formulas on %s', (timeframe) => {
        for (const seed of SEEDS) {
            const payload = market(seed);
            const daily = toDailyBars(payload);
            expect(daily.map((bar) => bar.time)).toEqual(
                payload.bars.map((bar) => plainSessionTime(bar.date)),
            );
            const bars = aggregateBars(daily, timeframe);
            const plain = plainColumns(bars as DailyBar[]);
            const columns = toColumns(bars);
            expect(bytes(columns)).toEqual(bytes(plain));
            // Khoảng trống phải có thật, không thì ca này không thử gì về `NaN`.
            if (timeframe === '1D') expect(plain.volume.some(Number.isNaN)).toBe(true);

            // Cột thiếu ở cuối cũng là khoảng trống.
            const short = { ...columns, volume: columns.volume.slice(0, -5) };
            for (const source of Object.values(FORMULAS))
                for (const each of [columns, short]) {
                    const program = compile(source).program!;
                    const { output } = runProgram(program, new Map(), {}, each, timeframe);
                    expect(output).toEqual(plainRun(source, each, timeframe));
                }
        }
    });

    it.each(['1D', '1W', '1M'])('a scan of many symbols on %s', (timeframe) => {
        const symbols = Object.fromEntries(SEEDS.map((seed) => [`S${seed}`, market(seed)]));
        for (const source of Object.values(FORMULAS)) {
            const head = { root: { source, imports: [] }, params: {}, timeframe, within: 20 };
            const reply = JSON.parse(scanBytes(frame(head, symbols))!.toString()) as ScanReply;
            const expected = Object.entries(symbols).flatMap(([symbol, payload]) => {
                const bars = aggregateBars(toDailyBars(payload), timeframe);
                const output = plainRun(source, plainColumns(bars as DailyBar[]), timeframe);
                const hit = scanHit(output, bars.length, 20);
                if (hit === null) return [];
                const { time, close, volume = null } = bars[hit.index]!;
                return [{ symbol, date: sessionDate(time), close, volume, values: hit.values }];
            });
            expect(expected.length).toBeGreaterThan(0);
            expect(reply).toMatchObject({ ok: true, failed: 0, heavy: 0, rows: expected });
        }
    });
});
