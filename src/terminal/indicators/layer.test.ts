// @vitest-environment happy-dom
// Dựa trên broker_intelligence `frontend/test/indicators-drawn.test.tsx` và
// `frontend/test/volume-profile.test.ts` (`750b1eb`); đã sửa: dựng chart thật trên canvas giả như
// `quick.test.ts`, mỗi phiên bản một khung, chiều cao báo sau khi kéo xong (PF1), thang riêng ẩn
// cho chỉ báo dao động trong khung giá (PF9).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createChart, type Bar, type IChart, type LinePoint } from '@merix/chart';
import { sessionTime } from '@merix/market';
import type { RunOutcome } from '@merix/formula';
import type { IndicatorInstance } from './instance';
import { createIndicatorLayer, paneIdOf } from './layer';
import type { BuiltinId } from './registry';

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
            return { ...out, diagnostics: [error] };
        },
    };
});

const DAY = 86_400_000;

const barsOf = (length: number, first = sessionTime('2026-01-02')): Bar[] =>
    Array.from({ length }, (_, i) => {
        const close = 100 + i * 0.2 + Math.sin(i / 7) * 6;
        return {
            time: first + i * DAY,
            open: close - Math.sin(i / 5),
            high: close + 1.5,
            low: close - 1.5,
            close,
            volume: 10_000 + i * 13,
            isClosed: true,
        };
    });

/** Canvas giả: ghi lại mọi lệnh vẽ, như test của engine. */
function recordingCtx(calls: string[]): CanvasRenderingContext2D {
    return new Proxy({} as Record<string, unknown>, {
        get(target, prop) {
            if (typeof prop === 'symbol' || prop === 'then') return undefined;
            if (prop in target) return target[prop];
            if (prop === 'measureText') return (text: string) => ({ width: text.length * 7 });
            return (...args: unknown[]) => calls.push(`${String(prop)}(${args.join(',')})`);
        },
        set(target, prop, value) {
            if (typeof prop === 'string') target[prop] = value;
            return true;
        },
    }) as unknown as CanvasRenderingContext2D;
}

function makeChart(bars: readonly Bar[] = barsOf(150)) {
    const frames: FrameRequestCallback[] = [];
    const calls: string[] = [];
    const container = document.createElement('div');
    document.body.append(container);
    const chart = createChart(container, {
        requestFrame: (cb) => frames.push(cb),
        cancelFrame: () => {},
        contextFactory: () => recordingCtx(calls),
        width: 1000,
        height: 600,
    });
    const candles = chart.addCandlestickSeries();
    candles.setData(bars);
    chart.setLastPriceLine(false);
    /** Vẽ một khung, trả các lệnh vẽ trừ `clearRect` (khung đầu xoá cả lớp không vẽ lại). */
    const draw = (): string[] => {
        calls.length = 0;
        for (const cb of frames.splice(0)) cb(0);
        return calls.filter((call) => !call.startsWith('clearRect('));
    };
    return { chart, draw, candles };
}

const of = (defId: BuiltinId, rest: Partial<IndicatorInstance> = {}): IndicatorInstance => ({
    id: `${defId}:t`,
    defId,
    ...rest,
});

const paneIds = (chart: IChart) => chart.panes().map((pane) => pane.id);

afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
});

describe('createIndicatorLayer', () => {
    it('own indicators get panes in list order', () => {
        const { chart } = makeChart();
        const layer = createIndicatorLayer(chart);
        const rsi = of('rsi');
        const sma = of('sma');
        const macd = of('macd');

        layer.set([rsi, sma, macd]);
        expect(paneIds(chart)).toEqual(['main', paneIdOf(rsi.id), paneIdOf(macd.id)]);

        layer.set([macd, sma, rsi]);
        expect(paneIds(chart)).toEqual(['main', paneIdOf(macd.id), paneIdOf(rsi.id)]);
    });

    it('volume uses the engine pane and volume MA joins it', () => {
        const { chart } = makeChart();
        const layer = createIndicatorLayer(chart);
        const volume = of('volume');
        const volumeMa = of('volumeMa');

        layer.set([volume, volumeMa]);
        expect(paneIds(chart)).toEqual(['main', 'volume']);
        expect(layer.valuesAt(10).map((r) => r.paneId)).toEqual(['volume', 'volume']);

        layer.set([{ ...volume, hidden: true }, volumeMa]);
        expect(paneIds(chart)).toEqual(['main', paneIdOf(volumeMa.id)]);
        expect(layer.valuesAt(100)[1]!.values[0]!.value).not.toBeNull();
    });

    it('hidden drops series and pane, showing restores them', () => {
        const { chart, draw } = makeChart();
        const layer = createIndicatorLayer(chart);
        const before = draw();
        const rsi = of('rsi');

        layer.set([rsi]);
        const shown = draw();
        expect(paneIds(chart)).toHaveLength(2);

        layer.set([{ ...rsi, hidden: true }]);
        expect(paneIds(chart)).toEqual(['main']);
        expect(draw()).toEqual(before);
        expect(layer.valuesAt(100)).toEqual([
            { id: rsi.id, paneId: 'main', values: [], hidden: true, error: false },
        ]);

        layer.set([rsi]);
        expect(paneIds(chart)).toEqual(['main', paneIdOf(rsi.id)]);
        expect(draw()).toEqual(shown);
    });

    it('removing leaves nothing behind', () => {
        const { chart, draw } = makeChart();
        const layer = createIndicatorLayer(chart);
        const before = draw();

        layer.set([of('volume'), of('volumeMa'), of('bbands'), of('rsi'), of('ichimoku')]);
        expect(draw().length).toBeGreaterThan(before.length);
        layer.set([]);
        expect(paneIds(chart)).toEqual(['main']);
        expect(draw()).toEqual(before);

        layer.set([of('macd'), of('sma'), of('vpvr')]);
        layer.dispose();
        expect(paneIds(chart)).toEqual(['main']);
        expect(draw()).toEqual(before);
    });

    it('same list twice does not touch the engine', () => {
        const { chart } = makeChart();
        const layer = createIndicatorLayer(chart);
        const list = [of('volume'), of('volumeMa'), of('rsi'), of('sma'), of('vpvr')];
        layer.set(list);

        const spies = [
            vi.spyOn(chart, 'addLineSeries'),
            vi.spyOn(chart, 'addPane'),
            vi.spyOn(chart, 'removePane'),
            vi.spyOn(chart, 'movePane'),
            vi.spyOn(chart, 'setPaneHeights'),
            vi.spyOn(chart, 'setVolumeProfile'),
            vi.spyOn(chart, 'addVolumePane'),
        ];
        layer.set(list.map((inst) => ({ ...inst })));
        for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    });

    it('changing one instance rebuilds only that one', () => {
        const { chart } = makeChart();
        const layer = createIndicatorLayer(chart);
        const rsi = of('rsi');
        const sma = of('sma');
        layer.set([sma, rsi]);

        const addLine = vi.spyOn(chart, 'addLineSeries');
        const addPane = vi.spyOn(chart, 'addPane');
        const removePane = vi.spyOn(chart, 'removePane');
        layer.set([sma, { ...rsi, params: { length: 7 } }]);
        expect(addLine).toHaveBeenCalled();
        for (const [options] of addLine.mock.calls) {
            expect(options?.paneId).toBe(paneIdOf(rsi.id));
        }
        expect(addPane.mock.calls.map(([id]) => id)).toEqual([paneIdOf(rsi.id)]);
        expect(removePane.mock.calls.map(([id]) => id)).toEqual([paneIdOf(rsi.id)]);
    });

    it('a height-only change resizes the pane and rebuilds nothing', () => {
        const { chart } = makeChart();
        const layer = createIndicatorLayer(chart);
        const rsi = of('rsi');
        layer.set([rsi]);

        const spies = [
            vi.spyOn(chart, 'addLineSeries'),
            vi.spyOn(chart, 'addPane'),
            vi.spyOn(chart, 'removePane'),
        ];
        layer.set([{ ...rsi, height: 0.3 }]);
        for (const spy of spies) expect(spy).not.toHaveBeenCalled();
        expect(chart.paneHeights()[paneIdOf(rsi.id)]).toBe(0.3);
    });

    it('volume colours reach setVolumeStyle, translucent as the default, and reset', () => {
        const { chart } = makeChart();
        const layer = createIndicatorLayer(chart);
        const before = chart.volumeStyle();
        const style = vi.spyOn(chart, 'setVolumeStyle');
        const volume = of('volume');
        layer.set([volume]);
        expect(style).not.toHaveBeenCalled();

        layer.set([{ ...volume, colors: { up: '#112233' } }]);
        expect(chart.volumeStyle()).toEqual({ upColor: '#11223380', downColor: before.downColor });
        layer.set([volume]);
        expect(chart.volumeStyle()).toEqual(before);
    });

    it('profile colours reach setVolumeProfile', () => {
        const { chart } = makeChart();
        const layer = createIndicatorLayer(chart);
        const profile = vi.spyOn(chart, 'setVolumeProfile');
        layer.set([of('vpvr', { colors: { poc: '#112233', valueArea: '#445566' } })]);
        expect(profile).toHaveBeenLastCalledWith(
            expect.objectContaining({ colors: { poc: '#112233', valueArea: '#445566' } }),
        );
        // Đổi màu sau lượt dựng đầu cũng tới engine.
        layer.set([of('vpvr', { colors: { poc: '#778899' } })]);
        expect(profile).toHaveBeenLastCalledWith(
            expect.objectContaining({ colors: { poc: '#778899' } }),
        );
    });

    it('vpvr sets the profile from its params', () => {
        const { chart } = makeChart();
        const layer = createIndicatorLayer(chart);
        const profile = vi.spyOn(chart, 'setVolumeProfile');
        const vpvr = of('vpvr');

        layer.set([vpvr]);
        expect(profile).toHaveBeenLastCalledWith({
            rows: 24,
            width: 0.3,
            placement: 'right',
            valueArea: 0.7,
            developingPoc: false,
            excludeAuction: false,
        });

        layer.set([{ ...vpvr, params: { excludeAuction: true, rows: 500, placeLeft: true } }]);
        expect(profile).toHaveBeenLastCalledWith(
            expect.objectContaining({ rows: 24, placement: 'left', excludeAuction: false }),
        );

        layer.set([{ ...vpvr, hidden: true }]);
        expect(profile).toHaveBeenLastCalledWith(null);
        expect(paneIds(chart)).toEqual(['main']);
    });

    it('heights are reported after a divider drag only', () => {
        vi.useFakeTimers();
        const { chart } = makeChart();
        const layer = createIndicatorLayer(chart);
        const heard = vi.fn();
        layer.onHeights(heard);
        const rsi = of('rsi', { height: 0.25 });
        const pane = paneIdOf(rsi.id);

        layer.set([of('sma'), rsi]);
        chart.resize(900, 500);
        vi.advanceTimersByTime(1000);
        expect(heard).not.toHaveBeenCalled();

        // Mười bước kéo thanh chia: mỗi bước phát một lần đổi bố cục.
        for (let step = 1; step <= 10; step += 1) {
            chart.setPaneHeights({ [pane]: 0.25 + step * 0.01 });
            vi.advanceTimersByTime(50);
        }
        expect(heard).not.toHaveBeenCalled();
        vi.advanceTimersByTime(250);
        expect(heard).toHaveBeenCalledOnce();
        expect(heard.mock.calls[0]![0]).toEqual({ [rsi.id]: 0.35 });

        // Lưu xong, `set` nhận lại chiều cao đó: không báo lần nữa.
        layer.set([of('sma'), { ...rsi, height: 0.35 }]);
        vi.advanceTimersByTime(1000);
        expect(heard).toHaveBeenCalledOnce();
    });

    it('a set right after a drag does not swallow the height report', () => {
        vi.useFakeTimers();
        const { chart } = makeChart();
        const layer = createIndicatorLayer(chart);
        const heard = vi.fn();
        layer.onHeights(heard);
        const list = [of('sma'), of('rsi', { height: 0.25 })];
        const pane = paneIdOf('rsi:t');
        layer.set(list);

        for (let step = 1; step <= 10; step += 1) {
            chart.setPaneHeights({ [pane]: 0.25 + step * 0.01 });
            vi.advanceTimersByTime(50);
        }
        vi.advanceTimersByTime(100);
        layer.set(list.map((inst) => ({ ...inst })));
        vi.advanceTimersByTime(250);
        expect(heard).toHaveBeenCalledOnce();
        expect(heard.mock.calls[0]![0]).toEqual({ 'rsi:t': 0.35 });
    });

    it('rebuilding a visible volume keeps volume MA drawn in its pane', () => {
        const { chart, draw } = makeChart();
        const layer = createIndicatorLayer(chart);
        const volume = of('volume');
        const volumeMa = of('volumeMa');
        layer.set([volume, volumeMa]);
        const drawn = draw();

        layer.set([{ ...volume, params: { x: 1 } }, volumeMa]);
        expect(paneIds(chart)).toEqual(['main', 'volume']);
        expect(draw()).toEqual(drawn);
    });

    it('an instance that fails when built recovers on recompute', () => {
        const healthy = makeChart();
        createIndicatorLayer(healthy.chart).set([of('rsi')]);
        const expected = healthy.draw();

        const { chart, draw } = makeChart();
        const layer = createIndicatorLayer(chart);
        failing.on = true;
        try {
            layer.set([of('rsi')]);
        } finally {
            failing.on = false;
        }
        expect(layer.valuesAt(100)[0]).toMatchObject({ error: true, values: [] });
        expect(paneIds(chart)).toEqual(['main', paneIdOf('rsi:t')]);

        layer.recompute();
        expect(layer.valuesAt(100)[0]!.error).toBe(false);
        expect(layer.valuesAt(100)[0]!.values[0]!.value).not.toBeNull();
        expect(draw()).toEqual(expected);
    });

    it('recompute after older bars arrive keeps the newest value', () => {
        const bars = barsOf(150, sessionTime('2026-06-01'));
        const { chart, candles } = makeChart(bars);
        const layer = createIndicatorLayer(chart);
        layer.set([of('sma', { params: { length: 20 } })]);
        const newest = layer.valuesAt(bars.length - 1)[0]!.values[0]!.value;
        expect(newest).not.toBeNull();

        const older = barsOf(100, bars[0]!.time - 100 * DAY);
        candles.setData([...older, ...bars]);
        layer.recompute();
        expect(layer.valuesAt(older.length + bars.length - 1)[0]!.values[0]!.value).toBe(newest);
    });

    it('no NaN reaches the engine', () => {
        // Nửa sau chỉ có giá đóng: mở = cao = thấp = đóng, và có phiên giá đứng yên.
        const bars = barsOf(120).map((bar, i) =>
            i < 60
                ? bar
                : {
                      ...bar,
                      open: i < 90 ? bar.close : 110,
                      high: i < 90 ? bar.close : 110,
                      low: i < 90 ? bar.close : 110,
                      close: i < 90 ? bar.close : 110,
                      volume: i < 100 ? (bar.volume ?? 0) : 0,
                  },
        );
        const { chart } = makeChart(bars);
        const seen: LinePoint[] = [];
        const addLine = chart.addLineSeries.bind(chart);
        vi.spyOn(chart, 'addLineSeries').mockImplementation((options) => {
            const series = addLine(options);
            const setPoints = series.setPoints.bind(series);
            const setBand = series.setBand.bind(series);
            series.setPoints = (points) => {
                seen.push(...points);
                setPoints(points);
            };
            series.setBand = (lower, upper, opacity) => {
                seen.push(...lower, ...upper);
                setBand(lower, upper, opacity);
            };
            return series;
        });
        const layer = createIndicatorLayer(chart);
        const ids: BuiltinId[] = [
            'willr',
            'cmf',
            'stochastic',
            'stochRsi',
            'cci',
            'atr',
            'mfi',
            'adx',
            'roc',
            'bbands',
            'keltner',
        ];
        layer.set(ids.map((id) => of(id)));
        layer.recompute();

        expect(seen.length).toBeGreaterThan(0);
        expect(seen.filter((p) => p.value !== null && !Number.isFinite(p.value))).toEqual([]);
    });

    it('an oscillator moved to the price pane keeps the candles scale', () => {
        const { chart, draw } = makeChart();
        const layer = createIndicatorLayer(chart);
        draw();
        const before = chart.priceScale().visibleRange();

        layer.set([of('rsi', { pane: 'main' }), of('macd', { pane: 'main' })]);
        draw();
        expect(paneIds(chart)).toEqual(['main']);
        expect(chart.priceScale().visibleRange()).toEqual(before);
        expect(chart.ownScale('main', 'rsi:t')).not.toBeNull();
    });

    /** Lớp trên `count` nến; ghi chỉ số mọi điểm đường gửi tới engine. */
    const recorded = (count: number) => {
        const bars = barsOf(count);
        const { chart } = makeChart(bars);
        const indices: number[] = [];
        const addLine = chart.addLineSeries.bind(chart);
        vi.spyOn(chart, 'addLineSeries').mockImplementation((options) => {
            const series = addLine(options);
            const setPoints = series.setPoints.bind(series);
            series.setPoints = (points) => {
                for (const p of points) indices.push(p.index);
                setPoints(points);
            };
            return series;
        });
        return { bars, indices, layer: createIndicatorLayer(chart) };
    };

    it('a long offset keeps its length whatever history is loaded', () => {
        // `displacement` 500 (trần) dài hơn cả 150 nến đã tải: đám mây vẫn đi trước đúng 499 nến,
        // như khi đã tải 600 nến; các điểm lệch ra trước nến đầu (đường trễ) bị bỏ.
        for (const count of [150, 600]) {
            const { bars, indices, layer } = recorded(count);
            layer.set([of('ichimoku', { params: { displacement: 500 } })]);
            expect(indices.length).toBeGreaterThan(0);
            expect(Math.max(...indices)).toBe(bars.length - 1 + 499);
            expect(Math.min(...indices)).toBeGreaterThanOrEqual(0);
            expect(() => layer.valuesAt(bars.length - 1)).not.toThrow();
        }
    });

    it('an offset past the cap uses the formula default', () => {
        const { bars, indices, layer } = recorded(150);
        // Quá trần thì dùng mặc định 26: đám mây đi trước 25 nến.
        layer.set([of('ichimoku', { params: { displacement: 1e12 } })]);
        expect(Math.max(...indices)).toBe(bars.length - 1 + 25);
    });
});
