// @vitest-environment happy-dom
// Dựa trên broker_intelligence `frontend/test/indicators-drawn.test.tsx` và
// `frontend/test/volume-profile.test.ts` (`750b1eb`); đã sửa: dựng chart thật trên canvas giả như
// `quick.test.ts`, mỗi phiên bản một khung, chiều cao báo sau khi kéo xong (PF1), thang riêng ẩn
// cho chỉ báo dao động trong khung giá (PF9).
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    createChart,
    type Bar,
    type ChartTheme,
    type IChart,
    type LinePoint,
    type SeriesMarker,
} from '@merix/chart';
import { sessionTime } from '@merix/market';
import type { RunOutcome } from '@merix/formula';
import { STARTERS } from '../editor/starter';
import { toColumns } from '../formula/columns';
import { createEngine } from '../formula/engine';
import type { SafeOutput, UserInfo } from '../formula/protocol';
import { failed, fakeUserHost, level, output, plot, ran, ready } from './fakeUserHost';
import type { IndicatorInstance } from './instance';
import { createIndicatorLayer, paneIdOf, type IndicatorLayer } from './layer';
import type { BuiltinId } from './registry';
import { defaultColour } from '../theme';
import { setUserHost } from './user';

// Bọc `run` để một test giả lỗi lúc chạy (như vượt ngân sách) hay đếm số lần chạy; mặc định vẫn
// chạy thật.
const failing = vi.hoisted(() => ({ on: false, runs: 0 }));
vi.mock('@merix/formula', async (importOriginal) => {
    const real = await importOriginal<typeof import('@merix/formula')>();
    return {
        ...real,
        run: (...args: Parameters<typeof real.run>): RunOutcome => {
            failing.runs += 1;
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
            {
                id: rsi.id,
                paneId: 'main',
                values: [],
                hidden: true,
                error: false,
                pending: false,
                failure: null,
            },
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

it('a line drawn back in time, and Volume, name no plot for an alert', () => {
    const { chart } = makeChart();
    const layer = createIndicatorLayer(chart);
    layer.set([of('ichimoku'), of('volume')]);
    const [ichimoku, volume] = layer.valuesAt(100);
    // Lagging không có giá trị ở phiên mới nhất: cảnh báo trên nó không bao giờ báo.
    expect(ichimoku!.values.map(({ title, plotId }) => plotId !== undefined && title)).toEqual([
        'Conversion',
        'Base',
        false,
        'Lead 1',
        'Lead 2',
    ]);
    expect(volume!.values.map(({ plotId }) => plotId)).toEqual([undefined]);
});

describe('user indicators', () => {
    // Lớp chưa gỡ vẫn nghe host, nên sẽ chạy công thức trên host giả của test sau.
    const open: IndicatorLayer[] = [];
    afterEach(() => {
        for (const layer of open.splice(0)) layer.dispose();
        setUserHost(null);
    });

    const MINE: IndicatorInstance = { id: 'custom:a:t', defId: 'custom:a' };
    const LIB: IndicatorInstance = { id: 'lib:42:t', defId: 'lib:42' };

    interface Line {
        paneId: string | undefined;
        color: string | undefined;
        points: readonly LinePoint[];
        markers: readonly SeriesMarker[];
        removed: boolean;
    }
    /** Lớp trên `bars`, host giả, và mọi series lớp đã tạo cùng thứ đang vẽ trên đó. */
    function setup(infos: Record<string, UserInfo> = { 'custom:a': ready() }, bars = barsOf(50)) {
        const fake = fakeUserHost(infos);
        setUserHost(fake.host);
        const { chart, candles } = makeChart(bars);
        const lines: Line[] = [];
        const add = chart.addLineSeries.bind(chart);
        vi.spyOn(chart, 'addLineSeries').mockImplementation((options) => {
            const line: Line = {
                paneId: options?.paneId,
                color: options?.style?.color,
                points: [],
                markers: [],
                removed: false,
            };
            lines.push(line);
            const series = add(options);
            return {
                ...series,
                setPoints: (points) => ((line.points = points), series.setPoints(points)),
                setMarkers: (markers) => ((line.markers = markers), series.setMarkers(markers)),
                remove: () => ((line.removed = true), series.remove()),
            };
        });
        const layer = createIndicatorLayer(chart);
        open.push(layer);
        const show = (next: readonly Bar[]) => {
            candles.setData(next);
            layer.recompute();
        };
        /** Số điểm của mỗi đường đang có trên biểu đồ. */
        const drawn = () => lines.filter((l) => !l.removed).map((l) => l.points.length);
        return { ...fake, chart, candles, lines, layer, show, drawn, bars };
    }
    const closes = (bars: readonly Bar[]) =>
        ran(
            output({
                plots: [
                    plot(
                        'Line',
                        bars.map((b) => b.close),
                    ),
                ],
            }),
        );

    it('draws a user indicator when its result arrives', async () => {
        const inputs = [
            { name: 'length', type: { kind: 'int' }, defaultValue: 20, span: { start: 0, end: 0 } },
        ] as ReturnType<typeof ready>['inputs'];
        const { layer, runs, drawn, bars } = setup({ 'custom:a': ready({ inputs }) });
        const heard = vi.fn();
        layer.onAsync(heard);
        layer.set([{ ...MINE, params: { length: 9, gone: 1 } }]);

        // Series có sẵn theo mẫu, nhưng số của lần chạy mẫu không bao giờ được vẽ hay đọc.
        expect(drawn()).toEqual([0]);
        expect(layer.valuesAt(0)[0]).toEqual({
            id: MINE.id,
            paneId: 'main',
            values: [{ title: 'Line', color: '#112233', value: null, plotId: 'Line' }],
            hidden: false,
            error: false,
            pending: true,
            failure: null,
        });
        expect(runs).toHaveLength(1);
        expect(runs[0]).toMatchObject({ defId: 'custom:a', params: { length: 9 } });
        expect(runs[0]!.bars).toHaveLength(50);
        expect(heard).not.toHaveBeenCalled();

        await runs[0]!.answer(closes(bars));
        expect(drawn()).toEqual([50]);
        expect(layer.valuesAt(49)[0]).toMatchObject({
            values: [{ color: '#112233', value: bars[49]!.close }],
            pending: false,
        });
        expect(heard).toHaveBeenCalledOnce();
    });

    it('a late result for old bars is dropped', async () => {
        const { layer, runs, show, drawn, bars } = setup();
        const other = barsOf(50, sessionTime('2020-01-02'));
        layer.set([MINE]);
        show(other);
        expect(runs).toHaveLength(2);

        await runs[0]!.answer(closes(bars));
        expect(drawn()).toEqual([0]);
        expect(layer.valuesAt(0)[0]!.pending).toBe(true);

        await runs[1]!.answer(closes(other));
        expect(drawn()).toEqual([50]);
        expect(layer.valuesAt(0)[0]!.pending).toBe(false);
    });

    it('replay going back clears points at once', async () => {
        const { layer, runs, show, drawn, bars } = setup();
        layer.set([MINE]);
        await runs[0]!.answer(closes(bars));
        show(bars);
        expect(drawn()).toEqual([50]);

        show(bars.slice(0, 20));
        expect(drawn()).toEqual([0]);
        expect(layer.valuesAt(19)[0]!.values[0]!.value).toBeNull();
        // Kết quả của lượt đủ 50 nến tới sau: có giá sau con trỏ, không được vẽ.
        await runs[1]!.answer(closes(bars));
        expect(drawn()).toEqual([0]);
        await runs[2]!.answer(closes(bars.slice(0, 20)));
        expect(drawn()).toEqual([20]);
    });

    it('an appended bar keeps the old line until the new result', async () => {
        const { layer, runs, candles, drawn } = setup();
        const all = barsOf(51);
        layer.set([MINE]);
        await runs[0]!.answer(closes(all.slice(0, 50)));

        candles.update(all[50]!);
        layer.recompute();
        expect(drawn()).toEqual([50]);
        expect(layer.valuesAt(50)[0]).toMatchObject({ values: [{ value: null }], pending: true });
        await runs[1]!.answer(closes(all));
        expect(drawn()).toEqual([51]);
    });

    it('a formula slower than the bars still draws, and never goes back to an older result', async () => {
        const { layer, runs, show, drawn } = setup({ 'custom:a': ready() }, barsOf(10));
        const all = barsOf(13);
        layer.set([MINE]);
        for (const count of [11, 12, 13]) show(all.slice(0, count));
        expect(runs).toHaveLength(4);

        // Không lượt nào kịp trước nến kế: kết quả cũ vẫn đúng trên phần đầu của nến đang có.
        await runs[0]!.answer(closes(all.slice(0, 10)));
        expect(drawn()).toEqual([10]);
        expect(layer.valuesAt(0)[0]!.pending).toBe(true);
        await runs[2]!.answer(closes(all.slice(0, 12)));
        expect(drawn()).toEqual([12]);
        await runs[1]!.answer(closes(all.slice(0, 11)));
        expect(drawn()).toEqual([12]);
        await runs[3]!.answer(closes(all));
        expect(drawn()).toEqual([13]);
        expect(layer.valuesAt(0)[0]!.pending).toBe(false);
    });

    it('removing it before the result draws nothing', async () => {
        const { layer, runs, lines, bars } = setup();
        const heard = vi.fn();
        layer.onAsync(heard);
        layer.set([MINE]);
        layer.set([]);
        await runs[0]!.answer(closes(bars));
        expect(lines.map((line) => [line.points.length, line.removed])).toEqual([[0, true]]);
        expect(heard).not.toHaveBeenCalled();

        // Ẩn rồi hiện: lượt chạy trước khi ẩn không thuộc về dòng vừa hiện.
        layer.set([MINE]);
        layer.set([{ ...MINE, hidden: true }]);
        expect(layer.valuesAt(0)[0]).toMatchObject({ hidden: true, pending: false, values: [] });
        layer.set([MINE]);
        await runs[1]!.answer(closes(bars));
        expect(lines.at(-1)!.points).toEqual([]);

        layer.dispose();
        await runs[2]!.answer(closes(bars));
        expect(lines.every((line) => line.removed && line.points.length === 0)).toBe(true);
    });

    it('a failure reports its reason and other indicators still draw', async () => {
        const { layer, runs, show, bars, drawn } = setup({
            'custom:a': ready(),
            'lib:42': ready(),
        });
        const heard = vi.fn();
        layer.onAsync(heard);
        layer.set([MINE, of('sma'), LIB]);
        await runs[0]!.answer(closes(bars));
        show(bars);
        await runs[2]!.answer(failed('timeout'));
        await runs[1]!.answer(closes(bars));
        const read = () => layer.valuesAt(49).map((r) => [r.error, r.failure, r.values.length]);
        expect(read()).toEqual([
            [true, 'timeout', 0],
            [false, null, 1],
            [false, null, 1],
        ]);
        expect(heard).toHaveBeenCalledTimes(3);
        expect(drawn()).toEqual([50, 50]);

        // Lượt sau chạy được thì đường trở lại.
        show(bars);
        await runs[4]!.answer(closes(bars));
        expect(read()[0]).toEqual([false, null, 1]);
        expect(drawn().sort()).toEqual([50, 50, 50]);
    });

    it('a superseded run is not an error, a rejected one is', async () => {
        const { layer, runs, show, bars } = setup();
        layer.set([MINE]);
        show(bars);
        await runs[0]!.answer(failed('superseded'));
        expect(layer.valuesAt(0)[0]).toMatchObject({ error: false, failure: null, pending: true });
        await runs[1]!.reject();
        expect(layer.valuesAt(0)[0]).toMatchObject({ error: true, failure: 'crashed' });
    });

    it('an indicator that cannot load keeps its place and says why', async () => {
        const list = [{ ...LIB, pane: 'own' as const, height: 0.3 }, of('rsi')];
        const { layer, runs, change, chart, bars } = setup({});
        const heard = vi.fn();
        layer.onAsync(heard);
        layer.set(list);
        const read = () => layer.valuesAt(0)[0];
        expect(read()).toMatchObject({ id: LIB.id, paneId: 'main', pending: true, error: false });

        change('lib:42', { state: 'failed', rev: 0, name: null, reason: 'offline' });
        expect(read()).toMatchObject({ pending: false, error: true, failure: 'offline' });
        change('lib:42', { state: 'failed', rev: 0, name: null, reason: 'removed' });
        expect(read()).toMatchObject({ failure: 'removed' });
        expect(heard).toHaveBeenCalledTimes(2);
        expect(runs).toHaveLength(0);
        expect(paneIds(chart)).toEqual(['main', paneIdOf('rsi:t')]);

        // Nạp được (cùng `rev`): về đúng khung, chiều cao và thứ tự đã lưu.
        change('lib:42', ready({ rev: 0, overlay: false }));
        expect(paneIds(chart)).toEqual(['main', paneIdOf(LIB.id), paneIdOf('rsi:t')]);
        expect(chart.paneHeights()[paneIdOf(LIB.id)]).toBeCloseTo(0.3);
        await runs[0]!.answer(closes(bars));
        expect(read()).toMatchObject({ error: false, failure: null, pending: false });
    });

    it('shapes become markers', async () => {
        const shape = (patch: Partial<SafeOutput['shapes'][number]>) => ({
            title: 'Buy',
            shape: 'arrowUp' as const,
            location: 'belowBar' as const,
            size: 'small' as const,
            color: '#00ff00',
            pane: 'main',
            points: [{ index: 3, price: null, text: 'B' }],
            ...patch,
        });
        const shapes = [
            shape({}),
            shape({
                location: 'aboveBar',
                color: null,
                points: [{ index: 4, price: null, text: null }],
            }),
            shape({ location: 'atPrice', points: [{ index: 5, price: 7, text: null }] }),
            shape({ location: 'top' }),
        ];
        const only = output({ shapes });
        const both = output({ shapes, plots: [plot('A', [1]), plot('B', [1])] });
        const { layer, runs, lines, bars, chart, change, show } = setup({
            'custom:a': ready({ sample: only }),
            'lib:42': ready({ sample: both, overlay: false }),
        });
        layer.set([MINE, LIB]);
        // Chưa chạy xong thì dấu của lần chạy mẫu không được hiện.
        expect(lines.map((line) => line.markers)).toEqual([[], [], []]);

        await runs[0]!.answer(ran(only));
        expect(lines[0]!.points).toEqual([]);
        // Dấu không nêu giá thì đứng cạnh nến: engine chỉ biết giá, không biết nến.
        const base = { shape: 'arrowUp', size: 'small', color: '#00ff00' };
        expect(lines[0]!.markers).toEqual([
            { ...base, index: 3, price: bars[3]!.low, location: 'belowBar', text: 'B' },
            {
                ...base,
                index: 4,
                price: bars[4]!.high,
                location: 'aboveBar',
                text: '',
                color: '#3d8bfd',
            },
            { ...base, index: 5, price: 7, location: 'atPrice', text: '' },
            { ...base, index: 3, price: null, location: 'top', text: 'B' },
        ]);

        // Khung riêng không có nến: dấu theo đường đầu tiên, chỗ đường trống thì ghim vào mép khung.
        const values = bars.map((_, i) => (i === 4 ? null : i * 2));
        await runs[1]!.answer(ran({ ...both, plots: [plot('A', values), plot('B', values)] }));
        const line = lines.filter((each) => each.paneId === paneIdOf(LIB.id));
        expect(line.map((each) => each.markers.length)).toEqual([4, 0]);
        expect(line[0]!.markers.map((m) => [m.location, m.price])).toEqual([
            ['belowBar', 6],
            ['top', null],
            ['atPrice', 7],
            ['top', null],
        ]);
        expect(paneIds(chart)).toEqual(['main', paneIdOf(LIB.id)]);

        show(bars.slice(0, 10));
        expect(lines.map((each) => each.markers)).toEqual([[], [], []]);
        change('custom:a', { state: 'loading', rev: 2, name: null });
        expect(lines[0]!.removed).toBe(true);
    });

    it('markers of the starter formula land on the bars', async () => {
        const engine = createEngine();
        const bundle = { key: 'k', source: STARTERS.vi, imports: [], library: [] };
        const info = engine.describe(bundle);
        if (!info.ok) throw new Error(info.reason);
        const { layer, runs, lines, bars } = setup({
            'custom:a': ready({ inputs: info.inputs, sample: info.sample }),
        });
        layer.set([MINE]);
        const reply = engine.run(bundle, runs[0]!.params, toColumns(bars));
        await runs[0]!.answer(reply);
        const { markers } = lines[0]!;
        expect(markers.length).toBeGreaterThan(0);
        for (const m of markers) expect(m.price).toBe(bars[m.index]!.high);
    });

    it('rev change rebuilds only that indicator', async () => {
        const { layer, runs, lines, change, bars } = setup({
            'custom:a': ready(),
            'lib:42': ready(),
        });
        layer.set([MINE, LIB, of('sma')]);
        await runs[0]!.answer(closes(bars));
        await runs[1]!.answer(closes(bars));
        expect(lines).toHaveLength(3);

        change('custom:a', ready({ rev: 2 }));
        expect(lines.map((line) => line.removed)).toEqual([true, false, false, false]);
        expect(runs).toHaveLength(3);
        expect(runs[2]!.defId).toBe('custom:a');

        // Tin không đổi gì đáng dựng lại (có bản mới, tên đổi) thì không chạy lại công thức.
        change(
            'custom:a',
            ready({ rev: 2, name: 'Other', newer: { versionId: 9, version: '2.0.0' } }),
        );
        change('lib:7', ready());
        expect(lines).toHaveLength(4);
        expect(runs).toHaveLength(3);
    });

    it('a new host starts over', async () => {
        const { layer, runs, bars, drawn } = setup();
        layer.set([MINE]);
        const next = fakeUserHost({ 'custom:a': ready() });
        setUserHost(next.host);
        expect(next.runs).toHaveLength(1);
        await runs[0]!.answer(closes(bars));
        expect(drawn()).toEqual([0]);
        await next.runs[0]!.answer(closes(bars));
        expect(drawn()).toEqual([50]);
    });

    it('restyling keeps the line without running again, new parameters run again', async () => {
        const inputs = [
            { name: 'length', type: { kind: 'int' }, defaultValue: 20, span: { start: 0, end: 0 } },
        ] as ReturnType<typeof ready>['inputs'];
        const { layer, runs, drawn, lines, bars, chart } = setup({ 'custom:a': ready({ inputs }) });
        layer.set([MINE]);
        await runs[0]!.answer(closes(bars));

        layer.set([{ ...MINE, plots: { '1:Line': { color: '#abcdef' } }, pane: 'own' }]);
        expect(runs).toHaveLength(1);
        expect(drawn()).toEqual([50]);
        expect(lines.at(-1)!.color).toBe('#abcdef');
        expect(paneIds(chart)).toEqual(['main', paneIdOf(MINE.id)]);

        layer.set([{ ...MINE, params: { length: 5 } }]);
        expect(runs).toHaveLength(2);
        expect(runs[1]!.params).toEqual({ length: 5 });
        expect(drawn()).toEqual([0]);
    });

    it('a result that does not look like the sample is drawn as it is', async () => {
        const sample = output({ plots: [plot('Line', [1], '#111111')], levels: [level(70)] });
        const { layer, runs, lines, bars } = setup({ 'custom:a': ready({ sample }) });
        layer.set([MINE]);
        const values = bars.map((b) => b.close);
        await runs[0]!.answer(
            ran(output({ plots: [plot('A', values, '#222222'), plot('B', values, '#333333')] })),
        );
        const now = lines.filter((line) => !line.removed);
        expect(now.map((line) => [line.color, line.points.length])).toEqual([
            ['#222222', 50],
            ['#333333', 50],
        ]);
    });

    it('names and styles stay on their line when a parameter turns another line off', async () => {
        // Chạy bằng engine thật: nhánh `if` không chạy thì đường của nó không có trong kết quả. Tên
        // tiếng Việt vì `plotId` của engine chỉ giữ a-z0-9: cả ba đường dưới đây chung một gốc.
        const engine = createEngine();
        const source =
            'indicator("X")\ninput show = bool(true)\nif show {\n    plot(close, "Đỏ")\n}\n' +
            'plot(volume, "Đà")\nplot(high, "Đà")';
        const bundle = { key: 'k', source, imports: [], library: [] };
        const info = engine.describe(bundle);
        if (!info.ok) throw new Error(info.reason);
        const { layer, runs, lines, bars } = setup({
            'custom:a': ready({ inputs: info.inputs, sample: info.sample }),
        });
        const plots = {
            '1:Đỏ': { color: '#ff0000' },
            '1:Đà': { color: '#00ff00' },
            '2:Đà': { color: '#0000ff' },
        };
        const read = () => layer.valuesAt(49)[0]!.values;
        const run = async (at: number) =>
            runs[at]!.answer(engine.run(bundle, runs[at]!.params, toColumns(bars)));

        layer.set([{ ...MINE, params: { show: false }, plots }]);
        await run(0);
        expect(read()).toEqual([
            { title: 'Đà', color: '#00ff00', value: bars[49]!.volume, plotId: 'plot' },
            { title: 'Đà', color: '#0000ff', value: bars[49]!.high, plotId: 'plot-2' },
        ]);
        expect(lines.filter((line) => !line.removed).map((line) => line.color)).toEqual([
            '#00ff00',
            '#0000ff',
        ]);

        layer.set([{ ...MINE, plots }]);
        await run(1);
        expect(read().map(({ title, color }) => [title, color])).toEqual([
            ['Đỏ', '#ff0000'],
            ['Đà', '#00ff00'],
            ['Đà', '#0000ff'],
        ]);
    });

    it('a last bar that moves keeps the old line until the new result', async () => {
        const { layer, runs, show, drawn, bars } = setup();
        layer.set([MINE]);
        await runs[0]!.answer(closes(bars));
        const moved = (close: number) => [...bars.slice(0, -1), { ...bars[49]!, high: 999, close }];

        show(moved(200));
        expect(drawn()).toEqual([50]);
        show(moved(201));
        // Lượt trễ một nhịp vẫn vẽ: nến đang chạy không làm chỉ báo biến mất mãi.
        await runs[1]!.answer(closes(moved(200)));
        expect(layer.valuesAt(49)[0]).toMatchObject({ values: [{ value: 200 }], pending: true });
        await runs[2]!.answer(closes(moved(201)));
        expect(layer.valuesAt(49)[0]).toMatchObject({ values: [{ value: 201 }], pending: false });

        // Nến đã đóng mà khác giá thì là dữ liệu khác.
        show(bars.map((bar, i) => (i === 48 ? { ...bar, low: 1, close: 1 } : bar)));
        expect(drawn()).toEqual([0]);
    });

    it('forget drops the line and every result still on its way', async () => {
        const { layer, runs, show, drawn, bars } = setup();
        layer.set([MINE]);
        await runs[0]!.answer(closes(bars));
        show(bars);
        layer.forget();
        show(bars);
        expect(drawn()).toEqual([0]);
        await runs[1]!.answer(closes(bars));
        expect(drawn()).toEqual([0]);
        await runs[2]!.answer(closes(bars));
        expect(drawn()).toEqual([50]);
    });

    it('an emptied chart is not waiting, and takes no result asked for before', async () => {
        const { layer, runs, show, drawn, bars } = setup();
        layer.set([MINE]);
        show([]);
        expect(layer.valuesAt(0)[0]).toMatchObject({ pending: false, failure: null });
        // Mã mới có nến trùng giờ và giá với mã cũ: kết quả của mã cũ vẫn không phải của nó.
        show(bars);
        await runs[0]!.answer(closes(bars));
        expect(drawn()).toEqual([0]);
        expect(layer.valuesAt(0)[0]!.pending).toBe(true);
        await runs[1]!.answer(closes(bars));
        expect(drawn()).toEqual([50]);
    });

    it('the bar reference reaches the host with every run', () => {
        const { runs, bars } = setup();
        const { chart, candles } = makeChart(bars);
        let lastSession = '2026-01-05';
        const ref = () => ({
            symbol: 'FPT',
            timeframe: '1D',
            lastSession,
            priceBasis: null,
            plain: true,
        });
        const layer = createIndicatorLayer(chart, ref);
        open.push(layer);
        layer.set([MINE]);
        lastSession = '2026-01-06';
        candles.setData(barsOf(51));
        layer.recompute();
        expect(runs.map((each) => each.ref?.lastSession)).toEqual(['2026-01-05', '2026-01-06']);
        // Trang không cho biết nến là của mã nào thì nói rõ là không có.
        const plain = createIndicatorLayer(makeChart(bars).chart);
        open.push(plain);
        plain.set([MINE]);
        expect(runs.at(-1)!.ref).toBeNull();
    });

    it('two charts never share a slot, one indicator always uses the same one', () => {
        const { layer, runs, show, bars } = setup();
        layer.set([MINE]);
        show(bars);
        const second = createIndicatorLayer(makeChart(bars).chart);
        second.set([MINE, { ...MINE, id: 'custom:a:u' }]);
        const slots = runs.map((each) => each.slot);
        expect(slots[0]).toEqual(expect.any(String));
        expect(slots[1]).toBe(slots[0]);
        expect(new Set(slots).size).toBe(3);
        second.dispose();
    });

    it('does not run on a chart without bars', async () => {
        const { layer, runs, show, drawn } = setup({ 'custom:a': ready() }, []);
        layer.set([MINE]);
        expect(runs).toHaveLength(0);
        expect(layer.valuesAt(0)[0]!.pending).toBe(false);
        const bars = barsOf(5);
        show(bars);
        await runs[0]!.answer(closes(bars));
        expect(drawn()).toEqual([5]);
    });

    it('a line without a colour follows the page theme, without another run', async () => {
        const { chart, layer, runs, bars } = setup();
        layer.set([MINE, of('sma')]);
        const values = bars.map((b) => b.close);
        await runs[0]!.answer(ran(output({ plots: [plot('Line', values, null)] })));
        const colours = (from = layer) =>
            from.valuesAt(40).map((each) => each.values.map(({ color }) => color));
        const dark = colours();
        const asked = runs.length;
        const turn = (theme: ChartTheme) => {
            document.documentElement.dataset['theme'] = theme;
            chart.setTheme(theme);
            document.dispatchEvent(new CustomEvent('merix:theme'));
        };
        try {
            turn('light');
            const light = colours();
            expect(light[0]).toEqual([defaultColour()]);
            expect(light[0]).not.toEqual(dark[0]);
            // Màu do công thức nêu thì giữ.
            expect(light[1]).toEqual(dark[1]);
            expect(runs).toHaveLength(asked);
            // Tải lại trang ở nền sáng cho đúng những màu ấy.
            const again = createIndicatorLayer(makeChart(bars).chart);
            open.push(again);
            again.set([MINE, of('sma')]);
            await runs.at(-1)!.answer(ran(output({ plots: [plot('Line', values, null)] })));
            expect(colours(again)).toEqual(light);
            turn('dark');
            expect(colours()).toEqual(dark);
        } finally {
            delete document.documentElement.dataset['theme'];
        }
    });

    it('a reading carries the last real output, for the style tab', async () => {
        const { layer, runs, bars } = setup();
        layer.set([MINE]);
        expect(layer.valuesAt(0)[0]!.output).toBeUndefined();
        const reply = closes(bars);
        await runs[0]!.answer(reply);
        expect(layer.valuesAt(0)[0]!.output).toBe(reply.output);
    });

    it('no sync call into the formula runtime for user indicators', () => {
        const { layer, show, bars } = setup({ 'custom:a': ready(), 'lib:42': ready() });
        const before = failing.runs;
        layer.set([MINE, LIB]);
        show(bars);
        layer.valuesAt(0);
        expect(failing.runs).toBe(before);
    });

    it('reads a hidden indicator again when told, so the host keeps it', () => {
        const { layer, host, change } = setup({ 'custom:a': ready(), 'lib:42': ready() });
        layer.set([{ ...MINE, hidden: true }]);
        const read = vi.spyOn(host, 'info');
        // Host thả chỉ báo mà không ai đọc lại trong lúc được báo.
        change('custom:a', ready({ rev: 2 }));
        expect(read).toHaveBeenCalledWith('custom:a');
        read.mockClear();
        change('lib:42', ready({ rev: 2 }));
        expect(read).not.toHaveBeenCalled();
    });
});
