// Dựa trên broker_intelligence `frontend/test/catalogue.test.ts` (`750b1eb`); đã sửa: chạy công
// thức bằng `compile`/`run` của `@merix/formula` thay `resolveIndicator` (task 2 mới có), bỏ phần
// cảnh báo, VWAP và mục `legacy`, viết lại test pivot theo tháng trước, thêm test cho Khối lượng,
// CMF, Envelope, Aroon, Stochastic RSI và phiên chỉ có giá đóng cửa.
import { describe, expect, it } from 'vitest';
import type { Bar } from '@merix/chart';
import { compile, run, type RunOutcome } from '@merix/formula';
import { aggregateBars, sessionTime } from '@merix/market';
import { vi } from '../i18n';
import { en } from '../i18n/en';
import { BUILTINS, builtinById, type BuiltinId } from './registry';

/**
 * A price series with enough shape to exercise every indicator.
 *
 * A straight ramp is the worst possible fixture here: it has no range for a
 * stochastic to place a close within, no deviation for a band to widen by and
 * no turns for a directional index to find. The wobble is what makes "it
 * produced a number" mean anything.
 */
const BARS: readonly Bar[] = Array.from({ length: 300 }, (_, index) => {
    const drift = 100 + index * 0.2;
    const wobble = Math.sin(index / 7) * 6 + Math.sin(index / 23) * 11;
    const close = drift + wobble;
    const open = close - Math.sin(index / 5) * 1.5;
    return {
        time: 1_700_000_000_000 + index * 86_400_000,
        open,
        high: Math.max(open, close) + 1.5,
        low: Math.min(open, close) - 1.5,
        close,
        volume: 10_000 + index * 13,
        isClosed: true,
    };
});

/** Chạy công thức của một mục như ứng dụng chạy: gửi cả `time` để nhóm thời gian có dữ liệu (PF2). */
function runEntry(id: BuiltinId, bars: readonly Bar[] = BARS): RunOutcome {
    const compiled = compile(builtinById(id)!.source!);
    expect(compiled.program, id).not.toBeNull();
    const out = run(compiled.program!, {
        bars: {
            open: bars.map((b) => b.open),
            high: bars.map((b) => b.high),
            low: bars.map((b) => b.low),
            close: bars.map((b) => b.close),
            volume: bars.map((b) => b.volume ?? 0),
            time: bars.map((b) => b.time),
        },
    });
    expect(out.diagnostics, id).toEqual([]);
    return out;
}

const FORMULAS = BUILTINS.filter((def) => def.source !== null);

describe('the built-in catalogue', () => {
    it('offers exactly 30 with distinct ids in the table order', () => {
        expect(BUILTINS.map((def) => def.id)).toEqual([
            'volume',
            'volumeMa',
            'obv',
            'mfi',
            'cmf',
            'vpvr',
            'sma',
            'ema',
            'wma',
            'wilders',
            'envelope',
            'ichimoku',
            'supertrend',
            'sar',
            'adx',
            'aroon',
            'pivots',
            'rsi',
            'macd',
            'stochastic',
            'stochRsi',
            'roc',
            'momentum',
            'cci',
            'willr',
            'bbands',
            'atr',
            'stdev',
            'donchian',
            'keltner',
        ]);
        expect(new Set(BUILTINS.map((def) => def.id)).size).toBe(30);
    });

    it('names every entry in both languages', () => {
        for (const def of BUILTINS) {
            expect(def.labelKey, def.id).toBe(`indicator.${def.id}`);
            expect(vi[def.labelKey], def.id).toBeTypeOf('string');
            expect(en[def.labelKey], def.id).toBeTypeOf('string');
        }
    });

    it('names every input in both languages', () => {
        for (const def of FORMULAS) {
            for (const input of compile(def.source!).inputs) {
                const key = `indicator.input.${input.name}`;
                expect(key in vi, `${def.id} ${input.name}`).toBe(true);
                expect(key in en, `${def.id} ${input.name}`).toBe(true);
            }
        }
    });

    it('names every descriptive part title; part keys match a real title', () => {
        // Tên tắt và tên riêng hiện nguyên văn trong mọi ngôn ngữ.
        const RAW = new Set([
            '%D', '%K', '%R', '+DI', '-DI', 'ADX', 'ATR', 'CCI', 'CMF', 'EMA', 'MACD', 'MFI',
            'OBV', 'P', 'R1', 'R2', 'R3', 'ROC', 'RSI', 'S1', 'S2', 'S3', 'SAR', 'SMA',
            'SuperTrend', 'WMA', 'Wilders',
        ]); // prettier-ignore
        const lines = FORMULAS.flatMap((def) => def.source!.split('\n'));
        const titlesIn = (some: readonly string[]) =>
            new Set(
                some.flatMap((line) => [...line.matchAll(/title = "([^"]+)"/g)].map((m) => m[1]!)),
            );
        const titles = titlesIn(lines);
        const levelTitles = titlesIn(lines.filter((line) => line.trimStart().startsWith('hline(')));
        for (const title of titles) {
            if (RAW.has(title)) continue;
            expect(`indicator.part.${title}` in vi, title).toBe(true);
        }
        const partKeys = Object.keys(vi).filter((key) => key.startsWith('indicator.part.'));
        expect(partKeys.filter((key) => !(key in en))).toEqual([]);
        for (const key of partKeys) {
            const level = key.match(/^indicator\.part\.level\.(.+)$/);
            if (level) expect(levelTitles.has(level[1]!), key).toBe(true);
            else expect(titles.has(key.slice('indicator.part.'.length)), key).toBe(true);
        }
        // Danh sách tên tắt không cũ: mỗi tên còn trong công thức và không có khoá.
        for (const title of RAW) {
            expect(titles.has(title), title).toBe(true);
            expect(`indicator.part.${title}` in vi, title).toBe(false);
        }
    });

    it('compiles every formula entry', () => {
        for (const def of FORMULAS) {
            const errors = compile(def.source!).diagnostics.filter((d) => d.severity === 'error');
            expect(
                errors.map((d) => d.message),
                def.id,
            ).toEqual([]);
        }
    });

    it('draws something for every entry', () => {
        // Khối lượng do engine vẽ; VPVR là biểu đồ theo giá của engine, công thức chỉ khai báo input.
        for (const def of BUILTINS.filter((d) => d.id !== 'volume' && d.id !== 'vpvr')) {
            const out = runEntry(def.id);
            const drawn = out.plots.some((plot) => plot.values.some((value) => value !== null));
            expect(drawn, `${def.id} produced only absent values`).toBe(true);
        }
    });

    it('keeps every plot of an entry in one pane', () => {
        for (const def of FORMULAS.filter((d) => d.volumeProfile !== true)) {
            const out = runEntry(def.id);
            const panes = [...out.plots, ...out.levels, ...out.fills].map((part) => part.pane);
            expect(new Set(panes).size, def.id).toBe(1);
        }
    });

    it('shows in the legend only inputs the formula declares', () => {
        for (const def of FORMULAS) {
            const names = compile(def.source!).inputs.map((input) => input.name);
            for (const arg of def.argsInShort ?? []) expect(names, def.id).toContain(arg);
        }
    });

    describe('the entries a reader would miss first', () => {
        it('MACD draws its line, its signal and its histogram, below the price', () => {
            const out = runEntry('macd');
            expect(out.plots).toHaveLength(3);
            expect(out.plots.map((plot) => plot.kind)).toContain('histogram');
            expect(out.plots[0]!.pane).not.toBe('main');
        });

        it('Bollinger bands sit on the price, with the channel filled', () => {
            const out = runEntry('bbands');
            expect(out.plots).toHaveLength(3);
            expect(out.plots[0]!.pane).toBe('main');
            expect(out.fills).toHaveLength(1);
        });

        it('the stochastic draws both lines and marks the bands it is read against', () => {
            const out = runEntry('stochastic');
            expect(out.plots).toHaveLength(2);
            expect(out.levels.map((level) => level.level).sort((a, b) => a - b)).toEqual([20, 80]);
        });

        it('the directional index draws ADX with both its components', () => {
            expect(runEntry('adx').plots).toHaveLength(3);
        });
    });

    it('vwap is gone', () => {
        expect(builtinById('vwap')).toBeUndefined();
        expect(builtinById('sma20')).toBeUndefined();
    });
});

/**
 * WP-13 (K-99): each new entry against a plain reimplementation, written
 * here from the textbook definition rather than from the formula, so a slip
 * in either shows as a difference.
 */
describe('the catalogue against independent references', () => {
    const H = BARS.map((bar) => bar.high);
    const L = BARS.map((bar) => bar.low);
    const C = BARS.map((bar) => bar.close);
    const V = BARS.map((bar) => bar.volume ?? 0);
    const n = BARS.length;

    const plot = (id: BuiltinId, title: string, bars: readonly Bar[] = BARS) => {
        const found = runEntry(id, bars).plots.find((each) => each.title === title);
        expect(found, `${id} ${title}`).toBeDefined();
        return found!.values;
    };
    const near = (
        actual: readonly (number | null)[],
        expected: readonly (number | null)[],
        tolerance = 1e-6,
    ): void => {
        expect(actual).toHaveLength(expected.length);
        expected.forEach((want, i) => {
            const got = actual[i] ?? null;
            if (want === null) {
                expect(got, `index ${i}`).toBeNull();
                return;
            }
            expect(got, `index ${i}`).not.toBeNull();
            expect(Math.abs(got! - want), `index ${i}: ${got} vs ${want}`).toBeLessThan(
                tolerance * Math.max(1, Math.abs(want)),
            );
        });
    };
    const windowOf = (values: readonly number[], i: number, length: number): number[] =>
        values.slice(i - length + 1, i + 1);
    /** Trung bình đơn của một dãy có thể có khoảng trống: cửa sổ có khoảng trống thì không có giá trị. */
    const smaOf = (values: readonly (number | null)[], length: number): (number | null)[] =>
        values.map((_v, i) => {
            if (i < length - 1) return null;
            const window = values.slice(i - length + 1, i + 1);
            if (window.some((v) => v === null)) return null;
            return (window as number[]).reduce((a, b) => a + b, 0) / length;
        });
    /** Wilder's ATR: the mean of the first `length` true ranges, then (prev × (n − 1) + tr) / n. */
    const atr = (length: number): (number | null)[] => {
        const tr = BARS.map((bar, i) =>
            i === 0
                ? bar.high - bar.low
                : Math.max(
                      bar.high - bar.low,
                      Math.abs(bar.high - C[i - 1]!),
                      Math.abs(bar.low - C[i - 1]!),
                  ),
        );
        const out: (number | null)[] = Array.from({ length: n }, (): number | null => null);
        let average = tr.slice(0, length).reduce((a, b) => a + b, 0) / length;
        out[length - 1] = average;
        for (let i = length; i < n; i += 1) {
            average = (average * (length - 1) + tr[i]!) / length;
            out[i] = average;
        }
        return out;
    };

    it('RSI draws 70 and 30 dashed and a dotted 50, in its own pane', () => {
        const out = runEntry('rsi');
        expect(out.levels.map((level) => [level.level, level.style.lineStyle])).toEqual([
            [70, 'dashed'],
            [50, 'dotted'],
            [30, 'dashed'],
        ]);
        expect(new Set(out.levels.map((level) => level.pane))).toEqual(
            new Set([out.plots[0]!.pane]),
        );
    });

    it('Volume MA is a simple average of volume, offered on the volume pane', () => {
        const expected = V.map((_v, i) =>
            i < 19 ? null : windowOf(V, i, 20).reduce((a, b) => a + b, 0) / 20,
        );
        near(plot('volumeMa', 'Volume MA'), expected);
        expect(builtinById('volumeMa')!.onVolume).toBe(true);
    });

    it("OBV adds an up close's volume and takes away a down close's", () => {
        const expected: (number | null)[] = [null];
        let total = 0;
        for (let i = 1; i < n; i += 1) {
            total += C[i]! > C[i - 1]! ? V[i]! : C[i]! < C[i - 1]! ? -V[i]! : 0;
            expected.push(total);
        }
        near(plot('obv', 'OBV'), expected);
    });

    it('MFI is 100 x rising flow / (rising + falling flow) over 14 bars', () => {
        const tp = BARS.map((_bar, i) => (H[i]! + L[i]! + C[i]!) / 3);
        const expected: (number | null)[] = BARS.map((_bar, i) => {
            if (i < 14) return null;
            let up = 0;
            let down = 0;
            for (let j = i - 13; j <= i; j += 1) {
                if (tp[j]! > tp[j - 1]!) up += tp[j]! * V[j]!;
                else if (tp[j]! < tp[j - 1]!) down += tp[j]! * V[j]!;
            }
            return up + down === 0 ? null : (100 * up) / (up + down);
        });
        near(plot('mfi', 'MFI'), expected);
    });

    it('MFI reads 100 with no falling flow, 0 with no rising flow, a gap with no flow at all', () => {
        const mfi = (closes: readonly number[], volume = 1_000): readonly (number | null)[] =>
            plot(
                'mfi',
                'MFI',
                closes.map((close, i) => ({
                    time: 1_700_000_000_000 + i * 86_400_000,
                    open: close,
                    high: close + 1,
                    low: close - 1,
                    close,
                    volume,
                    isClosed: true,
                })),
            );
        const up = Array.from({ length: 40 }, (_v, i) => 100 + i);
        expect(mfi(up).slice(14)).toEqual(Array.from({ length: 26 }, () => 100));
        expect(mfi([...up].reverse()).slice(14)).toEqual(Array.from({ length: 26 }, () => 0));
        // Nothing traded: no money flowed either way, so there is nothing to read.
        expect(
            mfi(up, 0)
                .slice(14)
                .every((value) => value === null),
        ).toBe(true);
    });

    it('CCI is (typical - its mean) / (0.015 x mean absolute deviation) over 20', () => {
        const tp = BARS.map((_bar, i) => (H[i]! + L[i]! + C[i]!) / 3);
        const expected = tp.map((value, i) => {
            if (i < 19) return null;
            const window = windowOf(tp, i, 20);
            const mean = window.reduce((a, b) => a + b, 0) / 20;
            const mad = window.reduce((a, b) => a + Math.abs(b - mean), 0) / 20;
            return (value - mean) / (0.015 * mad);
        });
        near(plot('cci', 'CCI'), expected);
    });

    it('Williams %R places the close in the 14-bar range, from 0 down to -100', () => {
        const expected = C.map((close, i) => {
            if (i < 13) return null;
            const top = Math.max(...windowOf(H, i, 14));
            const bottom = Math.min(...windowOf(L, i, 14));
            return (-100 * (top - close)) / (top - bottom);
        });
        near(plot('willr', '%R'), expected);
    });

    it('Donchian channels are the 20-bar high, low and their midpoint', () => {
        const top = H.map((_h, i) => (i < 19 ? null : Math.max(...windowOf(H, i, 20))));
        const bottom = L.map((_l, i) => (i < 19 ? null : Math.min(...windowOf(L, i, 20))));
        near(plot('donchian', 'Upper'), top);
        near(plot('donchian', 'Lower'), bottom);
        near(
            plot('donchian', 'Basis'),
            top.map((value, i) => (value === null ? null : (value + bottom[i]!) / 2)),
        );
    });

    it('Keltner channels are EMA 20 plus and minus 2 ATR 10', () => {
        const ema: (number | null)[] = Array.from({ length: n }, (): number | null => null);
        let previous = C.slice(0, 20).reduce((a, b) => a + b, 0) / 20;
        ema[19] = previous;
        for (let i = 20; i < n; i += 1) {
            previous = C[i]! * (2 / 21) + previous * (1 - 2 / 21);
            ema[i] = previous;
        }
        const range = atr(10);
        near(
            plot('keltner', 'Upper'),
            ema.map((value, i) =>
                value === null || range[i] === null ? null : value + 2 * range[i]!,
            ),
        );
        near(plot('keltner', 'Basis'), ema);
    });

    it('SuperTrend follows the ATR band and flips on a close through it', () => {
        const range = atr(10);
        const expected: (number | null)[] = Array.from({ length: n }, (): number | null => null);
        const turns = new Set<boolean>();
        let lower: number | null = null;
        let upper: number | null = null;
        // Pine's ta.supertrend starts in a downtrend.
        let up = false;
        for (let i = 0; i < n; i += 1) {
            const r = range[i];
            if (r === null || r === undefined) continue;
            const mid = (H[i]! + L[i]!) / 2;
            let nextLower = mid - 3 * r;
            let nextUpper = mid + 3 * r;
            if (lower !== null && C[i - 1]! >= lower) nextLower = Math.max(nextLower, lower);
            if (upper !== null && C[i - 1]! <= upper) nextUpper = Math.min(nextUpper, upper);
            if (lower !== null) {
                if (up && C[i]! < nextLower) up = false;
                else if (!up && C[i]! > nextUpper) up = true;
            }
            lower = nextLower;
            upper = nextUpper;
            expected[i] = up ? lower : upper;
            turns.add(up);
        }
        near(plot('supertrend', 'SuperTrend'), expected);
        // The fixture wobbles enough to turn it both ways.
        expect(turns).toEqual(new Set([true, false]));
    });

    it("Parabolic SAR follows Wilder's stop and reverse", () => {
        const expected: (number | null)[] = [null];
        let long = true;
        let af = 0.02;
        let ep = H[0]!;
        let sar = L[0]!;
        for (let i = 1; i < n; i += 1) {
            let next = sar + af * (ep - sar);
            const twoBack = Math.max(0, i - 2);
            if (long) {
                next = Math.min(next, L[i - 1]!, L[twoBack]!);
                if (L[i]! < next) {
                    long = false;
                    // An outside bar that also made a new high: the stop starts above it.
                    next = Math.max(ep, H[i]!);
                    ep = L[i]!;
                    af = 0.02;
                } else if (H[i]! > ep) {
                    ep = H[i]!;
                    af = Math.min(0.2, af + 0.02);
                }
            } else {
                next = Math.max(next, H[i - 1]!, H[twoBack]!);
                if (H[i]! > next) {
                    long = true;
                    next = Math.min(ep, L[i]!);
                    ep = H[i]!;
                    af = 0.02;
                } else if (L[i]! < ep) {
                    ep = L[i]!;
                    af = Math.min(0.2, af + 0.02);
                }
            }
            sar = next;
            expected.push(sar);
        }
        near(plot('sar', 'SAR'), expected);
    });

    it("Ichimoku's lines are the midpoints of their windows, the cloud 25 bars ahead", () => {
        const mid = (i: number, length: number): number | null =>
            i < length - 1
                ? null
                : (Math.max(...windowOf(H, i, length)) + Math.min(...windowOf(L, i, length))) / 2;
        const tenkan = BARS.map((_bar, i) => mid(i, 9));
        const kijun = BARS.map((_bar, i) => mid(i, 26));
        near(plot('ichimoku', 'Conversion'), tenkan);
        near(plot('ichimoku', 'Base'), kijun);
        near(
            plot('ichimoku', 'Lead 1'),
            BARS.map((_bar, i) => (kijun[i] === null ? null : (tenkan[i]! + kijun[i]!) / 2)),
        );
        near(
            plot('ichimoku', 'Lead 2'),
            BARS.map((_bar, i) => mid(i, 52)),
        );
        near(plot('ichimoku', 'Lagging'), C);
        const out = runEntry('ichimoku');
        const offsetOf = (title: string) =>
            out.plots.find((each) => each.title === title)?.style.offset;
        // Drawn where TradingView draws them: the cloud ahead of price, the close behind.
        expect([offsetOf('Lead 1'), offsetOf('Lead 2'), offsetOf('Lagging')]).toEqual([
            25, 25, -25,
        ]);
        expect(offsetOf('Conversion') ?? null).toBeNull();
        expect(out.fills[0]!.offset).toBe(25);
    });

    it('pivots come from the prior calendar month', () => {
        // Năm 2026 cố định (PF3): tháng Hai bắt đầu Chủ nhật, kết thúc thứ Bảy, nên tuần khớp tháng.
        const daily: Bar[] = [];
        for (let t = Date.UTC(2026, 0, 2); t <= Date.UTC(2026, 2, 31); t += 86_400_000) {
            const weekday = new Date(t).getUTCDay();
            if (weekday === 0 || weekday === 6) continue;
            const i = daily.length;
            const close = 50 + Math.sin(i / 4) * 5 + i * 0.1;
            daily.push({
                time: sessionTime(new Date(t).toISOString().slice(0, 10)),
                open: close - 0.3,
                high: close + 1 + (i % 3) * 0.2,
                low: close - 1 - (i % 2) * 0.3,
                close,
                volume: 1_000,
                isClosed: true,
            });
        }
        const monthOf = (bar: Bar) => new Date(bar.time + 7 * 3_600_000).getUTCMonth();
        /** Cao, thấp và đóng cuối của một tháng, tính thẳng từ nến ngày. */
        const prior = (month: number) => {
            const bars = daily.filter((bar) => monthOf(bar) === month);
            const h = Math.max(...bars.map((b) => b.high));
            const l = Math.min(...bars.map((b) => b.low));
            const p = (h + l + bars.at(-1)!.close) / 3;
            return { h, l, p };
        };
        /** Bảy đường của điểm xoay chuẩn từ cao, thấp và mốc P của tháng trước. */
        const lines = {
            P: (_h: number, _l: number, p: number) => p,
            R1: (_h: number, l: number, p: number) => 2 * p - l,
            S1: (h: number, _l: number, p: number) => 2 * p - h,
            R2: (h: number, l: number, p: number) => p + (h - l),
            S2: (h: number, l: number, p: number) => p - (h - l),
            R3: (h: number, l: number, p: number) => h + 2 * (p - l),
            S3: (h: number, l: number, p: number) => l - 2 * (h - p),
        };
        for (const [title, line] of Object.entries(lines)) {
            const values = plot('pivots', title, daily);
            daily.forEach((bar, i) => {
                const month = monthOf(bar);
                if (month === 0) {
                    expect(values[i], `${title} @${i}`).toBeNull();
                    return;
                }
                const { h, l, p } = prior(month - 1);
                expect(Math.abs(values[i]! - line(h, l, p)), `${title} @${i}`).toBeLessThan(1e-9);
            });
        }

        // Trên khung tuần, một tháng là các tuần bắt đầu trong tháng đó.
        const weekly = aggregateBars(daily, '1W');
        const march = weekly.findIndex((bar) => monthOf(bar) === 2);
        expect(march).toBeGreaterThan(0);
        const weeklyP = plot('pivots', 'P', weekly);
        expect(Math.abs(weeklyP[march]! - prior(1).p)).toBeLessThan(1e-9);
    });

    it('pivots start a new month after a gap of exactly twelve months', () => {
        // Ngừng giao dịch từ giữa tháng Ba 2024 tới giữa tháng Ba 2025: hai tháng Ba liền nhau.
        const days = ['2024-02-05', '2024-02-06', '2024-03-04', '2024-03-05', '2025-03-17'];
        const bars: Bar[] = days.map((day, i) => ({
            time: sessionTime(day),
            open: 10 + i,
            high: 11 + i * 3,
            low: 9 - i,
            close: 10 + i,
            volume: 1_000,
            isClosed: true,
        }));
        // Mốc của tháng Ba 2025 là tháng Ba 2024 (nến 2, 3), không phải tháng Hai 2024.
        const h = Math.max(bars[2]!.high, bars[3]!.high);
        const l = Math.min(bars[2]!.low, bars[3]!.low);
        const p = (h + l + bars[3]!.close) / 3;
        expect(Math.abs(plot('pivots', 'P', bars)[4]! - p)).toBeLessThan(1e-9);
    });

    it('envelope is SMA 20 plus and minus 2.5%', () => {
        const sma = smaOf(C, 20);
        near(plot('envelope', 'Basis'), sma);
        near(
            plot('envelope', 'Upper'),
            sma.map((v) => (v === null ? null : v * 1.025)),
        );
        near(
            plot('envelope', 'Lower'),
            sma.map((v) => (v === null ? null : v * 0.975)),
        );
        const fills = runEntry('envelope').fills;
        expect(fills.map((fill) => [fill.title, fill.opacity])).toEqual([['Band', 0.06]]);
    });

    it('aroon up is 100 at a fresh 14-bar high and falls by 100/14 per bar after', () => {
        // Đỉnh tăng tới nến 20 rồi giảm đều: nến 20 là đỉnh mới nhất trong mọi cửa sổ sau đó.
        const bars: Bar[] = Array.from({ length: 40 }, (_v, i) => {
            const high = i <= 20 ? 100 + i : 120 - (i - 20);
            return {
                time: 1_700_000_000_000 + i * 86_400_000,
                open: high - 1,
                high,
                low: high - 2,
                close: high - 1,
                volume: 1_000,
                isClosed: true,
            };
        });
        const up = plot('aroon', 'Aroon Up', bars);
        const down = plot('aroon', 'Aroon Down', bars);
        expect(up.slice(0, 14).every((v) => v === null)).toBe(true);
        for (let i = 14; i <= 20; i += 1) {
            expect(up[i], `up @${i}`).toBe(100);
            // Đáy đang tăng: đáy thấp nhất là nến cũ nhất của cửa sổ.
            expect(down[i], `down @${i}`).toBe(0);
        }
        for (let k = 1; k <= 14; k += 1) {
            expect(Math.abs(up[20 + k]! - (100 * (14 - k)) / 14), `up @${20 + k}`).toBeLessThan(
                1e-9,
            );
        }
    });

    it('stoch rsi matches a plain reimplementation and stays within 0..100', () => {
        // Wilder: trung bình lãi, lỗ của 14 thay đổi đầu, rồi (cũ × 13 + mới) / 14.
        const rsi: (number | null)[] = Array.from({ length: n }, (): number | null => null);
        const index = (gain: number, loss: number) =>
            loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss);
        let gain = 0;
        let loss = 0;
        for (let i = 1; i <= 14; i += 1) {
            gain += Math.max(C[i]! - C[i - 1]!, 0) / 14;
            loss += Math.max(C[i - 1]! - C[i]!, 0) / 14;
        }
        rsi[14] = index(gain, loss);
        for (let i = 15; i < n; i += 1) {
            gain = (gain * 13 + Math.max(C[i]! - C[i - 1]!, 0)) / 14;
            loss = (loss * 13 + Math.max(C[i - 1]! - C[i]!, 0)) / 14;
            rsi[i] = index(gain, loss);
        }
        const raw = rsi.map((_r, i) => {
            const window = rsi.slice(Math.max(0, i - 13), i + 1);
            if (i < 13 || window.some((v) => v === null)) return null;
            const top = Math.max(...(window as number[]));
            const bottom = Math.min(...(window as number[]));
            return top === bottom ? null : (100 * (rsi[i]! - bottom)) / (top - bottom);
        });
        const k = smaOf(raw, 3);
        const d = smaOf(k, 3);
        const gotK = plot('stochRsi', '%K');
        const gotD = plot('stochRsi', '%D');
        near(gotK, k);
        near(gotD, d);
        for (const value of [...gotK, ...gotD]) {
            if (value !== null) expect(value).toBeGreaterThanOrEqual(0);
            if (value !== null) expect(value).toBeLessThanOrEqual(100);
        }
        expect(gotD.filter((v) => v !== null).length).toBeGreaterThan(200);
        expect(runEntry('stochRsi').levels.map((l) => [l.level, l.style.lineStyle])).toEqual([
            [80, 'dashed'],
            [20, 'dashed'],
        ]);
    });

    it('cmf is sum(mfv, 20) / sum(volume, 20); a bar with high == low adds nothing', () => {
        const flat = 100;
        const bars = BARS.map((bar, i) =>
            i === flat ? { ...bar, open: bar.close, high: bar.close, low: bar.close } : bar,
        );
        const mfv = bars.map((bar) =>
            bar.high === bar.low
                ? 0
                : ((bar.close - bar.low - (bar.high - bar.close)) / (bar.high - bar.low)) *
                  bar.volume!,
        );
        const expected = mfv.map((_m, i) =>
            i < 19
                ? null
                : windowOf(mfv, i, 20).reduce((a, b) => a + b, 0) /
                  windowOf(V, i, 20).reduce((a, b) => a + b, 0),
        );
        near(plot('cmf', 'CMF', bars), expected);
        expect(runEntry('cmf').levels.map((l) => l.level)).toEqual([0]);
    });

    it('no NaN or Infinity on close-only sessions', () => {
        // 30 phiên liền chỉ có giá đóng, cùng một giá: mọi cửa sổ cao–thấp trong đoạn này bằng 0.
        const bars = BARS.map((bar, i) =>
            i >= 100 && i < 130 ? { ...bar, open: 120, high: 120, low: 120, close: 120 } : bar,
        );
        const finiteOrNull = (value: number | null) => value === null || Number.isFinite(value);
        for (const def of FORMULAS) {
            const out = runEntry(def.id, bars);
            for (const part of out.plots) {
                expect(part.values.every(finiteOrNull), `${def.id} ${part.title}`).toBe(true);
            }
            for (const level of out.levels) expect(Number.isFinite(level.level), def.id).toBe(true);
            for (const fill of out.fills) {
                expect([...fill.lower, ...fill.upper].every(finiteOrNull), def.id).toBe(true);
            }
        }
    });
});
