// Dựa trên broker_intelligence `frontend/test/resolve-indicator.test.ts` và
// `frontend/test/legend-label.test.ts` (`750b1eb`); đã sửa: chỉ chỉ báo dựng sẵn, kiểu theo chỉ số
// đường, chạy công thức thật (`run` chỉ được bọc để một test giả lỗi lúc chạy).
import { describe, expect, it, vi } from 'vitest';
import type { Bar } from '@merix/chart';
import type { RunOutcome } from '@merix/formula';
import { sessionTime } from '@merix/market';
import { terminalT } from '../i18n';
import type { IndicatorInstance } from './instance';
import type { BuiltinId } from './registry';
import {
    defaultLevels,
    definitionInputs,
    effectiveParams,
    indicatorName,
    levelTitle,
    placementOf,
    resolveInstance,
    resolveSample,
    shortLabel,
} from './resolve';

// Bọc `run` để một test giả lỗi lúc chạy (như vượt ngân sách); mặc định vẫn chạy thật.
const failing = vi.hoisted(() => ({ on: false }));
vi.mock('@merix/formula', async (importOriginal) => {
    const real = await importOriginal<typeof import('@merix/formula')>();
    return {
        ...real,
        run: (...args: Parameters<typeof real.run>): RunOutcome => {
            const out = real.run(...args);
            if (!failing.on) return out;
            const error = {
                code: 'E_TEST',
                severity: 'error',
                message: 'budget',
                start: { line: 1, column: 1 },
                end: { line: 1, column: 2 },
            } as RunOutcome['diagnostics'][number];
            // Cảnh báo đi kèm không được làm lỗi biến mất.
            return { ...out, diagnostics: [{ ...error, severity: 'warning' }, error] };
        },
    };
});

const DAY = 86_400_000;
const FIRST = sessionTime('2026-01-02');

/** Giá có lượn sóng để mọi chỉ báo có gì để tính; mỗi ngày một nến, kể cả cuối tuần. */
const barsOf = (length: number): Bar[] =>
    Array.from({ length }, (_, i) => {
        const close = 100 + i * 0.2 + Math.sin(i / 7) * 6;
        return {
            time: FIRST + i * DAY,
            open: close - Math.sin(i / 5),
            high: close + 1.5,
            low: close - 1.5,
            close,
            volume: 10_000 + i * 13,
            isClosed: true,
        };
    });

const BARS = barsOf(150);

const of = (defId: BuiltinId, rest: Partial<IndicatorInstance> = {}): IndicatorInstance => ({
    id: `${defId}:t`,
    defId,
    ...rest,
});

const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;

describe('parameters', () => {
    it('stored params that fit are used, the rest fall back', () => {
        const length = (params: IndicatorInstance['params']) =>
            effectiveParams(of('sma', { params }))['length'];
        expect(length({ length: 50 })).toBe(50);
        expect(length({ length: 0 })).toBe(20);
        expect(length({ length: 2.5 })).toBe(20);
        expect(length({ length: 'x' })).toBe(20);
        expect(length({ length: Number.NaN })).toBe(20);
        expect(length(undefined)).toBe(20);

        const onVolume = of('sma', { params: { src: 'volume' } });
        expect(effectiveParams(onVolume)['src']).toBe('volume');
        expect(resolveInstance(onVolume, BARS).plots[0]!.values.at(-1)).toBeCloseTo(
            mean(BARS.slice(-20).map((bar) => bar.volume!)),
        );
        expect(effectiveParams(of('sma', { params: { src: 'bogus' } }))['src']).toBe('close');
        expect(
            resolveInstance(of('sma', { params: { src: 'bogus' } }), BARS).plots[0]!.values.at(-1),
        ).toBeCloseTo(mean(BARS.slice(-20).map((bar) => bar.close)));
    });

    it('longer than the bars draws nothing', () => {
        const resolved = resolveInstance(of('sma', { params: { length: 200 } }), BARS);
        expect(resolved.error).toBe(false);
        expect(resolved.plots[0]!.values).toHaveLength(150);
        expect(resolved.plots[0]!.values.every((value) => value === null)).toBe(true);
    });

    it('compiles once per definition', () => {
        expect(definitionInputs('sma')).toBe(definitionInputs('sma'));
        expect(definitionInputs('sma').map((input) => input.name)).toEqual(['length', 'src']);
        expect(definitionInputs('volume')).toEqual([]);
    });
});

describe('resolveInstance', () => {
    it('volume and vpvr are drawn by the engine, not here', () => {
        const empty = { plots: [], levels: [], fills: [], error: false };
        expect(resolveInstance(of('volume'), BARS)).toEqual(empty);
        expect(resolveInstance(of('vpvr'), BARS)).toEqual(empty);
    });

    it('a run that reports an error gives an empty, flagged result', () => {
        failing.on = true;
        try {
            expect(resolveInstance(of('rsi'), BARS)).toEqual({
                plots: [],
                levels: [],
                fills: [],
                error: true,
            });
        } finally {
            failing.on = false;
        }
        // Chạy lại không lỗi thì có kết quả: lỗi không bị nhớ.
        expect(resolveInstance(of('rsi'), BARS)).toMatchObject({ error: false });
    });

    it('shape and offset come from the formula', () => {
        expect(resolveInstance(of('macd'), BARS).plots.map((plot) => plot.shape)).toEqual([
            'histogram',
            'line',
            'line',
        ]);
        const ichimoku = resolveInstance(of('ichimoku'), BARS);
        expect(ichimoku.plots.map((plot) => plot.offset)).toEqual([0, 0, -25, 25, 25]);
        expect(ichimoku.fills[0]!.offset).toBe(25);
    });

    it('styles by plot index, levels replace, fills by index', () => {
        const bb = resolveInstance(
            of('bbands', {
                plots: { '1': { color: '#ff0000', width: 3 } },
                fills: { '0': { opacity: 0.3 } },
            }),
            BARS,
        );
        expect(bb.plots.map((plot) => [plot.title, plot.color, plot.width])).toEqual([
            ['Upper', '#60A5FA', null],
            ['Basis', '#ff0000', 3],
            ['Lower', '#60A5FA', null],
        ]);
        expect(bb.fills.map((fill) => [fill.color, fill.opacity])).toEqual([['#60A5FA', 0.3]]);

        const rsi = resolveInstance(
            of('rsi', { levels: [{ value: 80 }, { value: 20, hidden: true }] }),
            BARS,
        );
        expect(rsi.levels.map((level) => level.value)).toEqual([80]);
        expect(rsi.levels[0]!.dash).toBe('solid');
        expect(resolveInstance(of('rsi'), BARS).levels.map((l) => [l.value, l.dash])).toEqual([
            [70, 'dashed'],
            [50, 'dotted'],
            [30, 'dashed'],
        ]);
    });

    it('a picked colour replaces per-bar colours', () => {
        expect(resolveInstance(of('supertrend'), BARS).plots[0]!.colors).not.toBeNull();
        const picked = resolveInstance(
            of('supertrend', { plots: { '0': { color: '#ffffff' } } }),
            BARS,
        ).plots[0]!;
        expect(picked.color).toBe('#ffffff');
        expect(picked.colors).toBeNull();
        // Chỉ đổi độ dày thì vẫn giữ màu theo nến.
        expect(
            resolveInstance(of('supertrend', { plots: { '0': { width: 2 } } }), BARS).plots[0]!
                .colors,
        ).not.toBeNull();
    });

    it('hidden plot is kept and marked', () => {
        const bb = resolveInstance(of('bbands', { plots: { '2': { hidden: true } } }), BARS);
        expect(bb.plots.map((plot) => plot.hidden)).toEqual([false, false, true]);
    });

    it('close-only bars give gaps, never NaN', () => {
        // Phiên chỉ có giá đóng (mở = cao = thấp = đóng), cùng một giá: cao – thấp bằng 0 (PF4).
        const flat = BARS.map((bar) => ({ ...bar, open: 120, high: 120, low: 120, close: 120 }));
        const finiteOrNull = (value: number | null) => value === null || Number.isFinite(value);
        for (const defId of ['willr', 'cmf'] as const) {
            const resolved = resolveInstance(of(defId), flat);
            expect(resolved.error, defId).toBe(false);
            for (const plot of resolved.plots) {
                expect(plot.values.every(finiteOrNull), defId).toBe(true);
            }
        }
        const willr = resolveInstance(of('willr'), flat).plots[0]!.values;
        expect(willr.every((value) => value === null)).toBe(true);
    });

    it('pivots come from the prior month through resolveInstance', () => {
        // Nến từ 2/1 đến 31/3/2026: tháng Một chưa có mốc, từ tháng Hai có (PF2: phải gửi `time`).
        const bars = barsOf(89);
        const pivots = resolveInstance(of('pivots'), bars);
        expect(pivots.error).toBe(false);
        const p = pivots.plots.find((plot) => plot.title === 'P')!;
        const february = bars.findIndex((bar) => bar.time >= sessionTime('2026-02-01'));
        expect(p.values.slice(0, february).every((value) => value === null)).toBe(true);
        expect(p.values.slice(february).every((value) => value !== null)).toBe(true);
    });
});

describe('labels and placement', () => {
    it('shortLabel', () => {
        expect(shortLabel(of('sma'), 'vi')).toBe('SMA 20');
        expect(shortLabel(of('bbands'), 'vi')).toBe('BB 20 2');
        expect(shortLabel(of('macd'), 'en')).toBe('MACD 12 26 9');
        expect(shortLabel(of('envelope'), 'vi')).toBe('Env 20 2,5');
        expect(shortLabel(of('envelope'), 'en')).toBe('Env 20 2.5');
        expect(shortLabel(of('sma', { params: { length: 50 } }), 'en')).toBe('SMA 50');
        expect(shortLabel(of('volume'), 'vi')).toBe('');
    });

    it('indicatorName falls back to the catalogue name', () => {
        expect(indicatorName(of('volume'), 'vi', terminalT('vi'))).toBe('Khối lượng');
        expect(indicatorName(of('volume'), 'en', terminalT('en'))).toBe('Volume');
        expect(indicatorName(of('rsi'), 'vi', terminalT('vi'))).toBe('RSI 14');
    });

    it('placement', () => {
        expect(placementOf(of('rsi'))).toBe('own');
        expect(placementOf(of('sma'))).toBe('main');
        expect(placementOf(of('rsi', { pane: 'main' }))).toBe('main');
        expect(placementOf(of('sma', { pane: 'own' }))).toBe('own');
        expect(placementOf(of('vpvr'))).toBe('main');
        expect(placementOf(of('volume'))).toBe('own');
        expect(placementOf(of('volume', { pane: 'main' }))).toBe('own');
    });

    it('sample styles and default levels for the settings dialog', () => {
        const titles = (inst: IndicatorInstance) => resolveSample(inst).plots.map((p) => p.title);
        expect(titles(of('bbands'))).toEqual(['Upper', 'Basis', 'Lower']);
        expect(titles(of('volume'))).toEqual([]);
        expect(titles(of('vpvr'))).toEqual([]);
        // Kiểu áp lại trên lần chạy đã giữ: đổi màu không cần chạy công thức lần nữa.
        const red = resolveSample(of('bbands', { plots: { '1': { color: '#EF4444' } } }));
        expect(red.plots.map((p) => p.color)).toEqual(['#60A5FA', '#EF4444', '#60A5FA']);
        expect(red.fills[0]!.title).toBe('Band');
        expect(defaultLevels(of('rsi'))).toEqual([
            { value: 70, color: '#64748B', dash: 'dashed' },
            { value: 50, color: '#64748B', dash: 'dotted' },
            { value: 30, color: '#64748B', dash: 'dashed' },
        ]);
        expect(defaultLevels(of('cmf'))).toEqual([{ value: 0, color: '#64748B' }]);
        expect(defaultLevels(of('sma'))).toEqual([]);
    });

    it('edited levels are titled by value, then by index when that title is still free', () => {
        const titles = (levels: IndicatorInstance['levels']) =>
            resolveInstance(of('rsi', { levels }), BARS).levels.map((level) => level.title);
        // Sửa giá trị: không khớp giá trị thì lấy tên cùng chỉ số. Mức ẩn không vẽ nhưng vẫn giữ chỗ.
        expect(titles([{ value: 80 }, { value: 50, hidden: true }, { value: 20 }])).toEqual([
            'Overbought',
            'Oversold',
        ]);
        expect(titles([{ value: 80 }, { value: 30 }])).toEqual(['Overbought', 'Oversold']);
        // Tên cùng chỉ số đã thuộc mức khớp giá trị: con số trần.
        expect(titles([{ value: 30 }, { value: 45 }])).toEqual(['Oversold', 'Middle']);
        expect(titles([{ value: 30 }, { value: 70 }, { value: 45 }])).toEqual([
            'Oversold',
            'Overbought',
            '',
        ]);
        // Thêm một mức: theo giá trị.
        expect(titles([{ value: 70 }, { value: 50 }, { value: 30 }, { value: 10 }])).toEqual([
            'Overbought',
            'Middle',
            'Oversold',
            '',
        ]);
        // Thêm rồi bỏ mức: đủ ba mức nhưng "Middle" không rơi vào 30.
        expect(titles([{ value: 70 }, { value: 30 }, { value: 30 }])).toEqual([
            'Overbought',
            'Oversold',
            'Oversold',
        ]);
        expect(levelTitle(of('rsi'), 0)).toBe('Overbought');
        expect(
            levelTitle(of('rsi', { levels: [{ value: 80 }, { value: 50 }, { value: 1 }] }), 2),
        ).toBe('Oversold');
        expect(levelTitle(of('rsi', { levels: [{ value: 80 }, { value: 50 }] }), 0)).toBe(
            'Overbought',
        );
        expect(levelTitle(of('rsi', { levels: [{ value: 50 }, { value: 81 }] }), 1)).toBe('');
        expect(levelTitle(of('sma'), 0)).toBe('');
        expect(resolveInstance(of('bbands'), BARS).fills[0]!.title).toBe('Band');
    });
});
