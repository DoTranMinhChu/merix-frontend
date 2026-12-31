// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bar, Drawing, IChart, ILineSeries } from '@merix/chart';
import { sessionTime } from '@merix/market';
import type { ChartBarDto, ChartEventDto } from '@core/api/types';
import { errorMessage, useTranslations } from '@core/i18n';
import { resolveSize, transformBars } from './data/chartTypes';
import { clearDailyHistory, dailyHistory } from './data/merixBars';
import { drawingId, groupId } from './drawings/ids';
import { sessions } from './fakeChart';
import { failed, fakeUserHost, output, plot, ran, ready } from './indicators/fakeUserHost';
import type { IndicatorInstance } from './indicators/instance';
import { resolveInstance } from './indicators/resolve';
import { setUserHost } from './indicators/user';
import { DEFAULT_CHART_TYPE_PARAMS } from './workspace/storage';
import { mountChartCell, type CellInit, type CellState, type CellStatus } from './chartCell';

/** Khung hình engine xin vẽ: chỉ chạy khi ca cần (VPVR chỉ tính lúc vẽ). */
const frames = vi.hoisted(() => [] as FrameRequestCallback[]);
const drawFrames = () => frames.splice(0).forEach((cb) => cb(0));

// happy-dom không có canvas thật: bọc `createChart` để cấp canvas giả, khung tay, kích thước cố
// định, và theo dõi `setEvents` (engine không có hàm đọc lại sự kiện).
vi.mock('@merix/chart', async (importOriginal) => {
    const real = await importOriginal<typeof import('@merix/chart')>();
    const { fakeEngineOptions } = await import('./fakeChart');
    return {
        ...real,
        createChart: (el: HTMLElement, opts: Parameters<typeof real.createChart>[1]) => {
            const chart = real.createChart(el, {
                ...opts,
                ...fakeEngineOptions((cb) => {
                    frames.push(cb);
                    return 0;
                }),
            });
            vi.spyOn(chart, 'setEvents');
            vi.spyOn(chart, 'setDataSource');
            // Đường so sánh: đếm `setPoints` và `remove` của từng đường.
            const addLine = chart.addLineSeries.bind(chart);
            vi.spyOn(chart, 'addLineSeries').mockImplementation((options) => {
                const line = addLine(options);
                vi.spyOn(line, 'setPoints');
                vi.spyOn(line, 'remove');
                return line;
            });
            return chart;
        },
    };
});

/** Cùng các phiên nhưng giá lên xuống theo hình sin, để Renko và Kagi có hộp mà vẽ. */
const wave = (bars: ChartBarDto[]): ChartBarDto[] =>
    bars.map((b, i) => {
        const close = 100_000 + Math.round(8_000 * Math.sin(i / 5));
        return {
            ...b,
            open: close,
            high: close + 100,
            low: close - 100,
            close,
            openRaw: close,
            highRaw: close + 100,
            lowRaw: close - 100,
            closeRaw: close,
        };
    });

/** Nến của từng mã; mã không có thì 404 như backend. */
let data: Record<string, ChartBarDto[]>;
let eventItems: ChartEventDto[];
/** Mã mà lượt xin nến bị giữ lại tới khi test thả. */
let held: Set<string>;
const gates: { symbol: string; signal: AbortSignal | undefined; release: () => void }[] = [];
let failWith: number | null;
/** `priceBasis` mà API nến trả. */
let basis: string | null;

/** Như backend: các phiên trước `before`, lấy `limit` phiên mới nhất, kèm con trỏ trang sau. */
function respond(symbol: string, query: URLSearchParams): Response {
    if (failWith !== null)
        return Response.json(
            { code: failWith === 404 ? 'NOT_FOUND' : 'TIMEOUT' },
            { status: failWith },
        );
    const all = data[symbol];
    if (!all) return Response.json({ code: 'NOT_FOUND' }, { status: 404 });
    const before = query.get('before');
    const older = all.filter((b) => before === null || b.date < before);
    const bars = older.slice(-Number(query.get('limit')));
    return Response.json({
        symbol,
        level: 'STOCK',
        exchange: 'HOSE',
        unit: 'VND',
        priceBasis: basis,
        bars,
        nextBefore: bars.length < older.length ? bars[0]!.date : null,
    });
}

const barCalls = () =>
    vi
        .mocked(fetch)
        .mock.calls.filter(
            ([url]) => new URL(String(url), 'http://x').searchParams.get('kind') === 'bars',
        );

beforeEach(() => {
    frames.length = 0;
    clearDailyHistory();
    data = {
        FPT: sessions('2026-11-03', '2026-12-18', 100_500),
        HPG: sessions('2026-11-03', '2026-12-18', 20_500),
    };
    eventItems = [];
    held = new Set();
    gates.length = 0;
    failWith = null;
    basis = null;
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init?: RequestInit) => {
            const query = new URL(url, 'http://x').searchParams;
            const symbol = query.get('symbol')!;
            const events = query.get('kind') === 'events';
            // `events:<mã>` giữ lượt hỏi sự kiện, mã trần giữ lượt xin nến.
            if (held.has(events ? `events:${symbol}` : symbol))
                await new Promise<void>((release) =>
                    gates.push({ symbol, signal: init?.signal ?? undefined, release }),
                );
            if (events)
                return failWith === null && data[symbol]
                    ? Response.json({ items: eventItems })
                    : Response.json({ code: 'TIMEOUT' }, { status: failWith ?? 404 });
            return respond(symbol, query);
        }),
    );
});
afterEach(() => vi.unstubAllGlobals());

const state = (patch: Partial<CellState> = {}): CellInit => ({
    symbol: 'FPT',
    timeframe: '1D',
    seriesType: 'candlestick',
    range: '6M',
    indicators: [],
    // Như terminal: ô luôn nhận tham số của kiểu biến đổi.
    chartTypeParams: DEFAULT_CHART_TYPE_PARAMS,
    ...patch,
});

const mount = (patch: Partial<CellState> = {}, locale: 'vi' | 'en' = 'vi') =>
    mountChartCell(document.createElement('div'), {
        state: state(patch),
        locale,
        // Như terminal (`ChartCell.tsx`): bộ nạp kiểu biến đổi do bên gắn ô truyền vào.
        chartTypes: () => import('./data/chartTypes'),
        compare: () => import('./data/compare'),
    });

/** Các đường mà ô đã thêm vào engine (chỉ đường so sánh khi ô không có chỉ báo), kèm màu. */
const linesOf = (chart: IChart) =>
    vi.mocked(chart.addLineSeries).mock.results.map((result, i) => ({
        line: result.value as ILineSeries,
        color: vi.mocked(chart.addLineSeries).mock.calls[i]![0]?.style?.color,
    }));
const lastPoints = (line: ILineSeries) => vi.mocked(line.setPoints).mock.lastCall?.[0] ?? [];

const SMA: IndicatorInstance = { id: 'sma:a', defId: 'sma' };
const RSI: IndicatorInstance = { id: 'rsi:a', defId: 'rsi' };
const VOLUME: IndicatorInstance = { id: 'volume:a', defId: 'volume' };

const lastEvents = (chart: IChart) => vi.mocked(chart.setEvents).mock.calls.at(-1)?.[0] ?? [];

describe('mountChartCell', () => {
    it('switching symbol mid-load aborts the old page', async () => {
        held = new Set(['FPT', 'HPG']);
        const cell = mount();
        const statuses: CellStatus[] = [];
        cell.onStatus((s) => statuses.push(s));
        await vi.waitFor(() => expect(gates).toHaveLength(1));

        const switching = cell.setState({ symbol: 'HPG' });
        expect(gates[0]!.signal?.aborted).toBe(true);
        await vi.waitFor(() => expect(gates).toHaveLength(2));
        for (const gate of gates) gate.release();
        await switching;

        expect(cell.chart.bars().at(-1)!.close).toBe(20.5);
        expect(statuses.at(-1)).toMatchObject({ kind: 'ready', unit: 'VND' });
        cell.destroy();
    });

    it('a load shared with another cell is not aborted when one cell switches', async () => {
        held = new Set(['FPT']);
        const a = mount();
        const b = mount();
        const statuses: CellStatus[] = [];
        b.onStatus((s) => statuses.push(s));
        await vi.waitFor(() => expect(gates).toHaveLength(1));

        await a.setState({ symbol: 'HPG' });
        expect(gates[0]!.signal?.aborted).toBe(false);
        gates[0]!.release();
        await b.setState({});

        expect(b.chart.bars().at(-1)!.close).toBe(100.5);
        expect(statuses.at(-1)?.kind).toBe('ready');
        expect(barCalls()).toHaveLength(2);
    });

    it('the first frame does not pull the 1,500-session page while the view is far from the edge', async () => {
        data.FPT = sessions('2015-01-01', '2026-12-18', 100_500);
        const cell = mount();
        await cell.setState({});
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(barCalls()).toHaveLength(1);
        expect(cell.chart.bars()).toHaveLength(499);
        // Kéo tới gần mép trái thì mới tải trang sau.
        cell.chart.timeScale().setVisibleLogicalRange({ from: 10, to: 130 });
        await vi.waitFor(() => expect(barCalls()).toHaveLength(2));
        cell.destroy();
    });

    it('D→W→D fetches daily bars once', async () => {
        const cell = mount();
        await cell.setState({ timeframe: '1W' });
        await cell.setState({ timeframe: '1D' });
        expect(barCalls()).toHaveLength(1);
        expect(cell.chart.bars()).toHaveLength(data.FPT!.length);
    });

    it('event labels', async () => {
        eventItems = [
            { exDate: '2026-11-18', code: 'DIV', valuePerShare: 2000, ratio: null },
            { exDate: '2026-12-10', code: 'ISS', valuePerShare: null, ratio: 0.1 },
        ];
        const vi_ = mount();
        const en = mount({}, 'en');
        await vi.waitFor(() =>
            expect(lastEvents(vi_.chart).map((e) => e.label)).toEqual(['C', 'P']),
        );
        await vi.waitFor(() =>
            expect(lastEvents(en.chart).map((e) => e.label)).toEqual(['D', 'I']),
        );
        expect(lastEvents(vi_.chart)[0]!.time).toBe(sessionTime('2026-11-18'));
    });

    it('events re-shown when older bars arrive', async () => {
        // 700 phiên: trang đầu 499 nến (500 phiên), sự kiện nằm trong các phiên cũ nhất của trang 2.
        data.FPT = sessions('2024-03-01', '2026-12-18', 100_500).slice(-700);
        const oldest = data.FPT[10]!.date;
        eventItems = [{ exDate: oldest, code: 'DIV', valuePerShare: 1000, ratio: null }];
        held = new Set(['FPT']);
        const cell = mount();
        await vi.waitFor(() => expect(gates).toHaveLength(1));
        gates[0]!.release();
        await vi.waitFor(() => expect(cell.chart.bars()).toHaveLength(499));
        await vi.waitFor(() => expect(lastEvents(cell.chart)).toHaveLength(1));

        // Engine tự tải trang 2 khi khung đang thấy gần nến cũ nhất.
        const shown = vi.mocked(cell.chart.setEvents).mock.calls.length;
        cell.chart.timeScale().setVisibleLogicalRange({ from: 0, to: 100 });
        await vi.waitFor(() => expect(gates).toHaveLength(2));
        gates[1]!.release();
        await vi.waitFor(() => expect(cell.chart.bars()).toHaveLength(700));
        expect(vi.mocked(cell.chart.setEvents).mock.calls.length).toBeGreaterThan(shown);
        expect(lastEvents(cell.chart)[0]!.time).toBe(sessionTime(oldest));
    });

    it('events land on the bar at or before them on a custom timeframe', async () => {
        eventItems = [
            { exDate: '2026-11-02', code: 'DIV', valuePerShare: 1000, ratio: null },
            { exDate: '2026-12-10', code: 'ISS', valuePerShare: null, ratio: 0.1 },
            // Chưa tới ngày: không dồn vào nến cuối.
            { exDate: '2026-12-31', code: 'DIV', valuePerShare: 1000, ratio: null },
        ];
        const cell = mount({ timeframe: '3D' });
        await cell.setState({});
        // Các nhóm 3D: 16–18, 11–15, 08–10. Sự kiện 10/12 nằm trên nến 08/12.
        const at = sessionTime('2026-12-08');
        await vi.waitFor(() =>
            expect(lastEvents(cell.chart).map((e) => e.time)).toEqual([
                sessionTime('2026-11-02'),
                at,
                sessionTime('2026-12-31'),
            ]),
        );
        cell.destroy();
    });

    it('drawing context uses the base timeframe', async () => {
        const cell = mountChartCell(document.createElement('div'), {
            state: state({ timeframe: '2W' }),
            locale: 'vi',
            drawingId,
            groupId,
        });
        const drawings = cell.chart.drawings();
        const shape: Drawing = {
            id: 'x',
            kind: 'trendline',
            anchors: [
                { time: sessionTime('2026-12-01'), price: 100 },
                { time: sessionTime('2026-12-02'), price: 101 },
            ],
            style: {
                color: '#60A5FA',
                lineWidth: 1.5,
                lineStyle: 'solid',
                opacity: 1,
                fill: true,
                fontSize: 12,
            },
            locked: false,
            visible: true,
        };
        drawings.replaceAll([{ ...shape, timeframes: ['1W'] }]);
        expect(drawings.here()).toHaveLength(1);
        await cell.setState({ timeframe: '3D' });
        expect(drawings.here()).toHaveLength(0);
        cell.destroy();
    });

    it('readout', async () => {
        data.FPT!.at(-1)!.ohlcFilled = true;
        const cell = mount({ indicators: [SMA] });
        await cell.setState({});
        const bars = cell.chart.bars();

        const last = cell.readout(null);
        expect(last.bar?.time).toBe(bars.at(-1)!.time);
        expect(last.bar?.ohlcFilled).toBe(true);
        expect(last.prevClose).toBe(bars.at(-2)!.close);

        const i = 25;
        const expected = resolveInstance(SMA, bars).plots[0]!.values[i];
        expect(expected).not.toBeNull();
        expect(cell.readout(i).indicators).toEqual([
            expect.objectContaining({
                id: 'sma:a',
                values: [expect.objectContaining({ value: expected })],
            }),
        ]);
        expect(cell.readout(i).bar?.time).toBe(bars[i]!.time);
    });

    it('indicators mount from state and the readout lists them in order', async () => {
        const cell = mount({
            indicators: [VOLUME, RSI, SMA],
        });
        await cell.setState({});
        const bars = cell.chart.bars();
        expect(cell.chart.panes().map((p) => p.id)).toEqual(['main', 'volume', 'pane:rsi:a']);
        const readout = cell.readout(null);
        expect(readout.indicators.map((r) => [r.id, r.paneId])).toEqual([
            ['volume:a', 'volume'],
            ['rsi:a', 'pane:rsi:a'],
            ['sma:a', 'main'],
        ]);
        expect(readout.indicators[0]!.values[0]!.value).toBe(bars.at(-1)!.volume);
        expect(readout.indicators[2]!.values[0]!.value).toBe(
            resolveInstance(SMA, bars).plots[0]!.values.at(-1),
        );
        cell.destroy();
    });

    it('setState({ indicators }) rebuilds only what changed', async () => {
        const cell = mount({ indicators: [SMA, RSI] });
        await cell.setState({});
        const added = vi.spyOn(cell.chart, 'addLineSeries');
        const removedPanes = vi.spyOn(cell.chart, 'removePane');

        await cell.setState({ indicators: [SMA, { ...RSI, params: { length: 9 } }] });
        expect(added).toHaveBeenCalled();
        // Chỉ RSI dựng lại: mọi đường mới nằm trong khung của nó, SMA giữ nguyên.
        expect(added.mock.calls.map(([opts]) => opts?.paneId)).toEqual(
            added.mock.calls.map(() => 'pane:rsi:a'),
        );
        expect(removedPanes.mock.calls).toEqual([['pane:rsi:a']]);

        added.mockClear();
        await cell.setState({ indicators: [SMA] });
        expect(added).not.toHaveBeenCalled();
        expect(cell.chart.panes().map((p) => p.id)).toEqual(['main']);
        expect(cell.readout(null).indicators.map((r) => r.id)).toEqual(['sma:a']);
        cell.destroy();
    });

    it('status: loading then ready with the first and last session', async () => {
        const cell = mount();
        const statuses: CellStatus[] = [];
        cell.onStatus((s) => statuses.push(s));
        await cell.setState({});
        expect(statuses).toEqual([
            { kind: 'loading' },
            {
                kind: 'ready',
                first: '2026-11-03',
                last: '2026-12-18',
                unit: 'VND',
                symbol: 'FPT',
                priceBasis: null,
            },
        ]);
    });

    it('reload refetches bars once for cells sharing a symbol and reports the new basis', async () => {
        const a = mount();
        const b = mount();
        await Promise.all([a.setState({}), b.setState({})]);
        expect(barCalls()).toHaveLength(1);
        basis = '2026-12-09T14:20:31.123456Z';
        const statuses: CellStatus[] = [];
        a.onStatus((s) => statuses.push(s));
        await a.reload();
        await b.reload();
        expect(barCalls()).toHaveLength(2);
        expect(statuses.at(-1)).toMatchObject({ kind: 'ready', priceBasis: basis });
        a.destroy();
        b.destroy();
    });

    it('stamps uuid ids and keeps the drawing context', async () => {
        basis = '2026-12-09T14:20:31.123456Z';
        const cell = mountChartCell(document.createElement('div'), {
            state: state(),
            locale: 'vi',
            drawingId,
            groupId,
        });
        const drawings = cell.chart.drawings();
        const shape: Drawing = {
            id: 'x',
            kind: 'trendline',
            anchors: [
                { time: sessionTime('2026-12-01'), price: 100 },
                { time: sessionTime('2026-12-02'), price: 101 },
            ],
            style: {
                color: '#60A5FA',
                lineWidth: 1.5,
                lineStyle: 'solid',
                opacity: 1,
                fill: true,
                fontSize: 12,
            },
            locked: false,
            visible: true,
        };
        // Hình dán lên ô mang mã của ô: ngữ cảnh được đặt ngay lúc gắn.
        drawings.paste([shape, shape]);
        const [a, b] = drawings.all();
        expect(a!.id).toMatch(/^d-[0-9a-f-]{36}$/);
        expect(a!.symbols).toEqual(['FPT']);
        drawings.group([a!.id, b!.id]);
        expect(drawings.all()[0]!.groupId).toMatch(/^g-[0-9a-f-]{36}$/);

        const statuses: CellStatus[] = [];
        cell.onStatus((s) => statuses.push(s));
        await cell.setState({ symbol: 'HPG', timeframe: '1W' });
        expect(statuses.at(-1)).toMatchObject({
            kind: 'ready',
            symbol: 'HPG',
            priceBasis: '2026-12-09T14:20:31.123456Z',
        });
        drawings.replaceAll([{ ...shape, timeframes: ['1W'] }]);
        expect(drawings.here()).toHaveLength(1);
        expect(drawings.appliesTo(shape, { symbol: 'HPG', timeframe: '1W' })).toBe(true);
        drawings.paste([shape]);
        expect(drawings.all().at(-1)!.symbols).toEqual(['HPG']);
        await cell.setState({ timeframe: '1D' });
        expect(drawings.here()).toHaveLength(1);
        cell.destroy();
    });

    it('status: 404 is empty, 504 is an error from the main catalog', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const missing = mount({ symbol: 'NOPE' });
        const statuses: CellStatus[] = [];
        missing.onStatus((s) => statuses.push(s));
        await missing.setState({});
        expect(statuses.at(-1)).toEqual({ kind: 'empty' });

        failWith = 504;
        const failed = mount({ symbol: 'HPG' });
        let last: CellStatus | null = null;
        failed.onStatus((s) => (last = s));
        await failed.setState({});
        expect(last).toEqual({
            kind: 'error',
            message: errorMessage(useTranslations('vi'), { code: 'TIMEOUT' }),
        });
        // Sự kiện của NOPE và HPG hỏng theo: chỉ cảnh báo trên console.
        await vi.waitFor(() => expect(warn).toHaveBeenCalledTimes(2));
        warn.mockRestore();
    });

    it('destroy mid-load is silent and never reports an error', async () => {
        held = new Set(['FPT']);
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const cell = mount();
        const statuses: CellStatus[] = [];
        cell.onStatus((s) => statuses.push(s));
        await vi.waitFor(() => expect(gates).toHaveLength(1));
        cell.destroy();
        expect(gates[0]!.signal?.aborted).toBe(true);
        gates[0]!.release();
        await new Promise((resolve) => setTimeout(resolve, 0));
        expect(statuses).toEqual([{ kind: 'loading' }]);
        expect(error).not.toHaveBeenCalled();
        expect(warn).not.toHaveBeenCalled();
        error.mockRestore();
        warn.mockRestore();
    });

    it('setVisibleTimeRange', async () => {
        data.FPT = sessions('2026-01-01', '2026-12-18', 100_500);
        const cell = mount();
        await cell.setState({});
        cell.setVisibleTimeRange({
            from: sessionTime('2026-06-01'),
            to: sessionTime('2026-06-30'),
        });
        const bars = cell.chart.bars();
        const { from, to } = cell.chart.timeScale().visibleLogicalRange();
        const june = (i: number) =>
            [-1, 0, 1].some((d) =>
                new Date(bars[Math.round(i) + d]!.time + 7 * 3600_000)
                    .toISOString()
                    .startsWith('2026-06'),
            );
        expect(june(from)).toBe(true);
        expect(june(to)).toBe(true);
    });

    it('barIndexAt finds the last bar at or before a time without copying the bars', async () => {
        const cell = mount();
        await cell.setState({});
        const bars = cell.chart.bars();
        const copy = vi.spyOn(cell.chart, 'bars');
        expect(cell.barIndexAt(bars[0]!.time - 1)).toBe(-1);
        expect(cell.barIndexAt(bars[0]!.time)).toBe(0);
        // Giữa hai phiên (cuối tuần, nghỉ lễ): phiên trước đó.
        expect(cell.barIndexAt(bars[10]!.time + 1)).toBe(10);
        expect(cell.barIndexAt(bars.at(-1)!.time + 86_400_000)).toBe(bars.length - 1);
        for (const [i, bar] of bars.entries()) expect(cell.barIndexAt(bar.time)).toBe(i);
        cell.setVisibleTimeRange({ from: bars[5]!.time, to: bars[20]!.time });
        expect(cell.chart.timeScale().visibleLogicalRange()).toEqual({ from: 4.5, to: 20.5 });
        // Rê chuột và kéo liên kết chạy mỗi khung hình: không chép cả mảng nến.
        expect(copy).not.toHaveBeenCalled();
    });

    it('onVisibleRange reports times, not bar indices', async () => {
        const cell = mount();
        await cell.setState({});
        const ranges: { from: number; to: number }[] = [];
        cell.onVisibleRange((r) => ranges.push(r));
        cell.setVisibleTimeRange({
            from: sessionTime('2026-11-16'),
            to: sessionTime('2026-11-27'),
        });
        expect(ranges.at(-1)).toEqual({
            from: sessionTime('2026-11-16'),
            to: sessionTime('2026-11-27'),
        });
    });

    it('onVisibleRange reports only view changes the user makes', async () => {
        const cell = mount();
        const ranges: { from: number; to: number }[] = [];
        cell.onVisibleRange((r) => ranges.push(r));
        // Lần tải đầu (nến và mốc đã lưu), lần đổi mã, và lần đổi cỡ ô không phải thao tác người dùng.
        await cell.setState({});
        await cell.setState({ symbol: 'HPG' });
        cell.chart.timeScale().setWidth(500);
        expect(ranges).toEqual([]);
        // Kéo hay phóng (đặt khung trực tiếp) thì báo.
        cell.chart.timeScale().setVisibleLogicalRange({ from: 3, to: 10 });
        expect(ranges).toHaveLength(1);
        // Người dùng bấm mốc cũng là thao tác của người dùng.
        await cell.setState({ range: '1M' });
        expect(ranges).toHaveLength(2);
    });

    it('an older page on a newer price basis is not joined: the cell reloads on the new basis', async () => {
        data.FPT = sessions('2015-01-01', '2026-12-18', 100_500).slice(-3000);
        basis = '2026-12-01T14:20:31.123456Z';
        const cell = mount();
        const statuses: CellStatus[] = [];
        cell.onStatus((s) => statuses.push(s));
        await cell.setState({});
        // Trang đầu 500 phiên, rồi kéo về mép trái thì engine xin trang 1.500 phiên.
        cell.chart.timeScale().setVisibleLogicalRange({ from: 0, to: 100 });
        await vi.waitFor(() => expect(cell.chart.bars().length).toBeGreaterThan(1500));
        // Giá được tính lại (một nửa) trước khi người dùng xem cả lịch sử.
        const NEW = '2026-12-09T14:20:31.123456Z';
        basis = NEW;
        data.FPT = sessions('2015-01-01', '2026-12-18', 50_250).slice(-3000);
        await cell.setState({ range: 'ALL' });
        await vi.waitFor(() =>
            expect(statuses.at(-1)).toMatchObject({ kind: 'ready', priceBasis: NEW }),
        );
        await cell.setState({});
        expect(statuses.some((s) => s.kind === 'error')).toBe(false);
        expect(cell.chart.bars()).toHaveLength(3000);
        expect(new Set(cell.chart.bars().map((b) => b.close))).toEqual(new Set([50.25]));
        cell.destroy();
    });

    it('a reload while scrolled back keeps the visible time range', async () => {
        data.FPT = sessions('2015-01-01', '2026-12-18', 100_500).slice(-3000);
        const cell = mount();
        await cell.setState({});
        cell.chart.timeScale().setVisibleLogicalRange({ from: 0, to: 100 });
        await vi.waitFor(() => expect(cell.chart.bars().length).toBeGreaterThan(1500));
        // Người dùng đang xem một đoạn giữa lịch sử đã tải.
        cell.chart.timeScale().setVisibleLogicalRange({ from: 600.5, to: 700.5 });
        const timeAt = (i: number) => cell.chart.barAt(i)!.time;
        const before = { from: timeAt(601), to: timeAt(700), count: cell.chart.barCount() };
        data.FPT = sessions('2015-01-01', '2026-12-18', 50_250).slice(-3000);
        await cell.reload();
        expect(cell.chart.barCount()).toBe(before.count);
        expect(cell.chart.barAt(0)!.close).toBe(50.25);
        const { from, to } = cell.chart.timeScale().visibleLogicalRange();
        expect(timeAt(Math.ceil(from))).toBe(before.from);
        expect(timeAt(Math.floor(to))).toBe(before.to);
        cell.destroy();
    });

    it('range ALL resolves after full history', async () => {
        data.FPT = sessions('2024-03-01', '2026-12-18', 100_500).slice(-700);
        const cell = mount();
        await cell.setState({ range: 'ALL' });
        expect(barCalls()).toHaveLength(2);
        expect(cell.chart.bars()).toHaveLength(700);
    });

    it('scale survives reload and symbol change', async () => {
        const cell = mount({ scale: { mode: 'logarithmic', inverted: true, side: 'left' } });
        await cell.setState({});
        const scaleOf = () => ({
            mode: cell.chart.priceScaleMode(),
            inverted: cell.chart.priceScale().isInverted(),
            side: cell.chart.priceAxisPlacement(),
        });
        expect(scaleOf()).toEqual({ mode: 'logarithmic', inverted: true, side: 'left' });
        await cell.reload();
        expect(scaleOf()).toEqual({ mode: 'logarithmic', inverted: true, side: 'left' });
        await cell.setState({ symbol: 'HPG' });
        expect(scaleOf()).toEqual({ mode: 'logarithmic', inverted: true, side: 'left' });
        await cell.setState({ scale: { mode: 'percentage', inverted: false, side: 'right' } });
        expect(scaleOf()).toEqual({ mode: 'percentage', inverted: false, side: 'right' });
        cell.destroy();
    });

    it('a new symbol turns auto-scale back on in every pane; a timeframe or a reload does not', async () => {
        const cell = mount({ indicators: [RSI] });
        await cell.setState({});
        const scales = () => cell.chart.panes().map(({ id }) => cell.chart.paneScale(id)!);
        const auto = () => scales().map((scale) => scale.isAutoScaled());
        expect(scales()).toHaveLength(2);
        for (const scale of scales()) scale.scaleBy(1.5, 100);
        expect(auto()).toEqual([false, false]);
        await cell.setState({ timeframe: '1W' });
        await cell.reload();
        expect(auto()).toEqual([false, false]);

        await cell.setState({ symbol: 'HPG' });
        expect(auto()).toEqual([true, true]);
        drawFrames();
        const { min, max } = cell.chart.priceScale().visibleRange();
        expect(min).toBeLessThanOrEqual(20.4);
        expect(max).toBeLessThan(25);
        cell.destroy();
    });

    it('automatic decimals are the display precision, even for adjusted prices', async () => {
        const cell = mount();
        await cell.setState({});
        cell.applySettings({});
        expect(cell.chart.formatPrice(55.71754)).toBe('55.72');
        cell.applySettings({ precision: 4 });
        expect(cell.chart.formatPrice(55.71754)).toBe('55.7175');
        cell.applySettings({ precision: 0 });
        expect(cell.chart.formatPrice(55.71754)).toBe('56');
        // Lượt nạp sau không trả lại nhãn "đủ chữ số" của giá thô.
        cell.applySettings({});
        await cell.setState({ symbol: 'HPG' });
        expect(cell.chart.formatPrice(55.71754)).toBe('55.72');
        expect(cell.settingDefaults()).toMatchObject({
            upColor: cell.chart.candleStyle().upColor,
            watermark: false,
            events: true,
        });
        cell.destroy();
    });

    it('follows the page theme live: same bars, same view, chosen colours kept', async () => {
        const cell = mount();
        await cell.setState({});
        cell.applySettings({ upColor: '#112233' });
        const seen = () => ({
            bars: cell.chart.bars(),
            range: cell.chart.timeScale().visibleLogicalRange(),
            sources: vi.mocked(cell.chart.setDataSource).mock.calls.length,
        });
        const before = seen();
        const dark = cell.settingDefaults();
        const turn = (theme: string) => {
            document.documentElement.dataset['theme'] = theme;
            document.dispatchEvent(new CustomEvent('merix:theme', { detail: theme }));
        };
        turn('light');
        expect(cell.chart.theme()).toBe('light');
        expect(seen()).toEqual(before);
        const light = cell.settingDefaults();
        expect(light.downColor).not.toBe(dark.downColor);
        expect(cell.chart.candleStyle()).toMatchObject({
            upColor: '#112233',
            downColor: light.downColor,
        });
        // Bỏ màu đã chọn ở nền sáng thì về màu của nền sáng.
        cell.applySettings({});
        expect(cell.chart.candleStyle().upColor).toBe(light.upColor);
        const other = mount();
        expect(other.chart.theme()).toBe('light');
        turn('dark');
        expect(cell.settingDefaults()).toEqual(dark);
        cell.destroy();
        turn('light');
        expect(cell.chart.theme()).toBe('dark');
        other.destroy();
        delete document.documentElement.dataset['theme'];
    });

    it('settings apply and missing fields return to the cell defaults', async () => {
        eventItems = [{ exDate: '2026-11-18', code: 'DIV', valuePerShare: 2000, ratio: null }];
        const cell = mount();
        await cell.setState({});
        await vi.waitFor(() => expect(lastEvents(cell.chart)).toHaveLength(1));
        const { chart } = cell;
        const before = {
            candle: chart.candleStyle(),
            precision: chart.pricePrecision(),
            lastPrice: chart.lastPriceLineVisible(),
            prevClose: chart.previousCloseLineVisible(),
            range: chart.rangeLabelsVisible(),
            values: chart.indicatorValueLabels(),
            margin: chart.rightMargin(),
            grid: chart.gridVisible(),
            crosshair: chart.crosshairStyle().color,
            gridColor: chart.gridStyle().color,
        };
        const setWatermark = vi.spyOn(chart, 'setWatermark');
        const setGridStyle = vi.spyOn(chart, 'setGridStyle');
        // Thiếu là tắt tên mã mờ; thiếu màu lưới thì không đụng tới màu (lưới theo chủ đề).
        cell.applySettings({});
        expect(chart.watermarkVisible()).toBe(false);
        expect(setGridStyle).not.toHaveBeenCalled();
        cell.applySettings({
            upColor: '#123456',
            borderVisible: !before.candle.borderVisible,
            precision: 3,
            lastPriceLine: !before.lastPrice,
            previousCloseLine: !before.prevClose,
            highLowLabels: !before.range,
            indicatorValues: !before.values,
            rightMargin: 20,
            gridHorizontal: false,
            gridVertical: false,
            gridColor: '#222222',
            crosshairColor: '#333333',
            watermark: true,
            events: false,
        });
        expect(chart.candleStyle()).toMatchObject({
            upColor: '#123456',
            downColor: before.candle.downColor,
            borderVisible: !before.candle.borderVisible,
        });
        expect(chart.pricePrecision()).toBe(3);
        expect(chart.lastPriceLineVisible()).toBe(!before.lastPrice);
        expect(chart.previousCloseLineVisible()).toBe(!before.prevClose);
        expect(chart.rangeLabelsVisible()).toBe(!before.range);
        expect(chart.indicatorValueLabels()).toBe(!before.values);
        expect(chart.rightMargin()).toBe(20);
        expect(chart.gridVisible()).toEqual({ horizontal: false, vertical: false });
        expect(setGridStyle).toHaveBeenLastCalledWith({ color: '#222222' });
        expect(chart.crosshairStyle().color).toBe('#333333');
        expect(chart.watermarkVisible()).toBe(true);
        expect(setWatermark).toHaveBeenLastCalledWith({ symbol: 'FPT', timeframe: '1D' });
        expect(lastEvents(chart)).toEqual([]);

        cell.applySettings({});
        expect(chart.candleStyle()).toEqual(before.candle);
        expect(chart.pricePrecision()).toBe(2);
        expect(chart.lastPriceLineVisible()).toBe(before.lastPrice);
        expect(chart.previousCloseLineVisible()).toBe(before.prevClose);
        expect(chart.rangeLabelsVisible()).toBe(before.range);
        expect(chart.indicatorValueLabels()).toBe(before.values);
        expect(chart.rightMargin()).toBe(before.margin);
        expect(chart.gridVisible()).toEqual(before.grid);
        // Màu đã đổi thì trả về đúng màu mặc định của ô; lần sau không đụng nữa.
        expect(chart.gridStyle().color).toBe(before.gridColor);
        expect(setGridStyle).toHaveBeenCalledTimes(2);
        cell.applySettings({});
        expect(setGridStyle).toHaveBeenCalledTimes(2);
        expect(chart.crosshairStyle().color).toBe(before.crosshair);
        expect(chart.watermarkVisible()).toBe(false);
        expect(lastEvents(chart)).toHaveLength(1);
        // Đổi mã thì tên mờ theo mã mới.
        await cell.setState({ symbol: 'HPG' });
        expect(setWatermark).toHaveBeenLastCalledWith({ symbol: 'HPG', timeframe: '1D' });
        cell.destroy();
    });

    it('the watermark writes the timeframe the way the page does', async () => {
        const cell = mountChartCell(document.createElement('div'), {
            state: state({ timeframe: '6M' }),
            locale: 'vi',
            timeframeLabel: (tf) => `<${tf}>`,
        });
        const setWatermark = vi.spyOn(cell.chart, 'setWatermark');
        cell.applySettings({ watermark: true });
        expect(setWatermark).toHaveBeenLastCalledWith({ symbol: 'FPT', timeframe: '<6M>' });
        await cell.setState({ timeframe: '1W' });
        expect(setWatermark).toHaveBeenLastCalledWith({ symbol: 'FPT', timeframe: '<1W>' });
        cell.destroy();
    });

    it('goTo publishes the view once', async () => {
        data.FPT = sessions('2015-01-01', '2026-12-18', 100_500).slice(-3000);
        const cell = mount();
        await cell.setState({});
        const ranges: { from: number; to: number }[] = [];
        cell.onVisibleRange((r) => ranges.push(r));
        const target = sessionTime('2018-06-01');
        const result = await cell.goTo(target);
        expect(result.reached).toBe(true);
        expect(ranges).toHaveLength(1);
        expect(ranges[0]!.from).toBeLessThanOrEqual(target);
        expect(ranges[0]!.to).toBeGreaterThanOrEqual(target);
        cell.destroy();
    });

    it('goTo with a range shows that range and publishes it once, not the centred view first', async () => {
        data.FPT = sessions('2015-01-01', '2026-12-18', 100_500).slice(-3000);
        const cell = mount();
        await cell.setState({});
        const ranges: { from: number; to: number }[] = [];
        cell.onVisibleRange((r) => ranges.push(r));
        const range = { from: sessionTime('2018-06-01'), to: sessionTime('2018-08-31') };
        await cell.goTo(range.from, range);
        expect(cell.visibleTimeRange()).toEqual(range);
        expect(ranges).toEqual([range]);
        cell.destroy();
    });

    it('a range clicked while goTo with a range pages history wins over that range', async () => {
        data.FPT = sessions('2015-01-01', '2026-12-18', 100_500).slice(-3000);
        const cell = mount();
        await cell.setState({});
        const ranges: { from: number; to: number }[] = [];
        cell.onVisibleRange((r) => ranges.push(r));
        held = new Set(['FPT']);
        const shared = { from: sessionTime('2016-06-01'), to: sessionTime('2016-08-31') };
        const going = cell.goTo(shared.from, shared);
        await vi.waitFor(() => expect(gates).toHaveLength(1));
        const clicked = cell.setState({ range: '1M' });
        held = new Set();
        gates[0]!.release();
        await Promise.all([going, clicked]);
        const last = cell.chart.bars().at(-1)!.time;
        expect(cell.visibleTimeRange()!.to).toBe(last);
        expect(ranges).not.toContainEqual(shared);
        cell.destroy();
    });

    it('a range clicked while goTo pages history wins, and its view is the one published', async () => {
        data.FPT = sessions('2015-01-01', '2026-12-18', 100_500).slice(-3000);
        const cell = mount();
        await cell.setState({});
        const ranges: { from: number; to: number }[] = [];
        cell.onVisibleRange((r) => ranges.push(r));
        held = new Set(['FPT']);
        const going = cell.goTo(sessionTime('2016-06-01'));
        await vi.waitFor(() => expect(gates).toHaveLength(1));
        const clicked = cell.setState({ range: '1M' });
        held = new Set();
        gates[0]!.release();
        await Promise.all([going, clicked]);
        const last = cell.chart.bars().at(-1)!.time;
        const { to } = cell.chart.timeScale().visibleLogicalRange();
        expect(cell.chart.barAt(Math.min(Math.floor(to), cell.chart.barCount() - 1))!.time).toBe(
            last,
        );
        // Khung của lần "tới ngày" bị mốc thay không bao giờ được phát.
        expect(ranges.length).toBeGreaterThan(0);
        expect(ranges.every((r) => r.to === last)).toBe(true);
        cell.destroy();
    });

    it('a drag during load is kept and published', async () => {
        // 700 phiên, mốc ALL: lượt đặt khung thứ hai chờ trang 2 (giữ lại) trong lúc người dùng kéo.
        data.FPT = sessions('2024-03-01', '2026-12-18', 100_500).slice(-700);
        held = new Set(['FPT']);
        const cell = mount({ range: 'ALL' });
        const ranges: { from: number; to: number }[] = [];
        cell.onVisibleRange((r) => ranges.push(r));
        await vi.waitFor(() => expect(gates).toHaveLength(1));
        gates[0]!.release();
        await vi.waitFor(() => expect(gates).toHaveLength(2));
        await vi.waitFor(() => expect(cell.chart.barCount()).toBe(499));
        const timeAt = (i: number) => cell.chart.barAt(i)!.time;
        cell.chart.timeScale().setVisibleLogicalRange({ from: 300.5, to: 400.5 });
        const dragged = { from: timeAt(301), to: timeAt(400) };
        gates[1]!.release();
        await cell.setState({});
        expect(cell.chart.bars()).toHaveLength(700);
        const { from, to } = cell.chart.timeScale().visibleLogicalRange();
        expect({ from: timeAt(Math.ceil(from)), to: timeAt(Math.floor(to)) }).toEqual(dragged);
        expect(ranges).toEqual([dragged]);
        cell.destroy();
    });

    /** 700 phiên, mốc ALL: dừng ở lúc lượt đặt khung thứ hai chờ trang 2 (giữ lại). */
    const holdSecondFrame = async () => {
        data.FPT = sessions('2024-03-01', '2026-12-18', 100_500).slice(-700);
        held = new Set(['FPT']);
        const cell = mount({ range: 'ALL' });
        const ranges: { from: number; to: number }[] = [];
        cell.onVisibleRange((r) => ranges.push(r));
        await vi.waitFor(() => expect(gates).toHaveLength(1));
        gates[0]!.release();
        await vi.waitFor(() => expect(gates).toHaveLength(2));
        await vi.waitFor(() => expect(cell.chart.barCount()).toBe(499));
        return { cell, ranges };
    };

    it('reset view during load ends on the default view and does not restore the old range', async () => {
        const { cell, ranges } = await holdSecondFrame();
        cell.chart.timeScale().setVisibleLogicalRange({ from: 300.5, to: 400.5 });
        cell.resetView();
        gates[1]!.release();
        await cell.setState({});
        expect(cell.chart.bars()).toHaveLength(700);
        expect(cell.chart.isAtRealtime()).toBe(true);
        // Khung mặc định (khoảng nến chuẩn ở nến mới nhất), không phải mốc ALL phủ cả 700 nến.
        expect(cell.chart.timeScale().visibleLogicalRange().from).toBeGreaterThan(0);
        expect(ranges).toEqual([cell.visibleTimeRange()]);
        cell.destroy();
    });

    it('a right margin change during load is not a drag', async () => {
        const { cell, ranges } = await holdSecondFrame();
        cell.applySettings({ rightMargin: 20 });
        gates[1]!.release();
        await cell.setState({});
        expect(cell.chart.bars()).toHaveLength(700);
        expect(cell.chart.timeScale().visibleLogicalRange().from).toBeLessThanOrEqual(0);
        expect(ranges).toEqual([]);
        cell.destroy();
    });

    it('a drag after toLatest during load is kept and published when the load ends', async () => {
        const { cell, ranges } = await holdSecondFrame();
        cell.toLatest();
        const timeAt = (i: number) => cell.chart.barAt(i)!.time;
        cell.chart.timeScale().setVisibleLogicalRange({ from: 300.5, to: 400.5 });
        const dragged = { from: timeAt(301), to: timeAt(400) };
        gates[1]!.release();
        await cell.setState({});
        expect(cell.chart.bars()).toHaveLength(700);
        expect(cell.visibleTimeRange()).toEqual(dragged);
        expect(ranges).toEqual([dragged]);
        cell.destroy();
    });

    it('a click without a move during load does not stop the range framing', async () => {
        data.FPT = sessions('2024-03-01', '2026-12-18', 100_500).slice(-700);
        held = new Set(['FPT']);
        const el = document.createElement('div');
        const cell = mountChartCell(el, { state: state({ range: 'ALL' }), locale: 'vi' });
        const ranges: { from: number; to: number }[] = [];
        cell.onVisibleRange((r) => ranges.push(r));
        await vi.waitFor(() => expect(gates).toHaveLength(1));
        el.dispatchEvent(new Event('pointerdown'));
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
        gates[0]!.release();
        await vi.waitFor(() => expect(gates).toHaveLength(2));
        el.dispatchEvent(new Event('pointerdown'));
        gates[1]!.release();
        await cell.setState({});
        expect(cell.chart.bars()).toHaveLength(700);
        expect(cell.chart.timeScale().visibleLogicalRange().from).toBeLessThanOrEqual(0);
        expect(ranges).toEqual([]);
        cell.destroy();
    });

    it('heikin ashi keeps bar count and times', async () => {
        data.FPT = wave(data.FPT!);
        const cell = mount({ chartType: 'heikinAshi' });
        await cell.setState({});
        const bars = cell.chart.bars();
        expect(bars.map((b) => b.time)).toEqual(data.FPT.map((b) => sessionTime(b.date)));
        // Giá của nến vẽ là Heikin Ashi, không phải giá thật.
        expect(bars.at(-1)!.open).not.toBe(data.FPT.at(-1)!.open / 1000);
        expect(cell.chart.exactPrices()).toBe(false);
        cell.destroy();
    });

    it('renko loads history up front and stops paging', async () => {
        data.FPT = wave(sessions('2015-01-01', '2026-12-18', 100_500));
        const history = dailyHistory('FPT');
        const ensure = vi.spyOn(history, 'ensure');
        const cell = mount({ chartType: 'renko' });
        await cell.setState({});
        expect(ensure).toHaveBeenCalledWith(Infinity, 2000, expect.anything());
        const sources = vi.mocked(cell.chart.setDataSource).mock.calls;
        expect(sources.length).toBeGreaterThan(0);
        expect(sources.every(([s]) => s === null)).toBe(true);
        expect(cell.chart.bars().length).toBeGreaterThan(10);
        // Chạm đầu lịch sử: không nạp thêm trang nào.
        const calls = barCalls().length;
        cell.chart.timeScale().setVisibleLogicalRange({ from: 0, to: 20 });
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(barCalls()).toHaveLength(calls);
        cell.destroy();
    });

    it('real price label follows the real close', async () => {
        data.FPT = wave(data.FPT!);
        const cell = mount({ chartType: 'renko' });
        const real = vi.spyOn(cell.chart, 'setRealPrice');
        const previous = vi.spyOn(cell.chart, 'setPreviousClose');
        await cell.setState({});
        const last = data.FPT.at(-1)!;
        expect(real).toHaveBeenLastCalledWith({ open: last.open / 1000, close: last.close / 1000 });
        expect(previous).toHaveBeenLastCalledWith(data.FPT.at(-2)!.close / 1000);
        await cell.setState({ realPrices: false });
        expect(real).toHaveBeenLastCalledWith(null);
        await cell.setState({ realPrices: true });
        expect(real).toHaveBeenLastCalledWith({ open: last.open / 1000, close: last.close / 1000 });
        // Về nến thường: nhãn giá và đóng cửa trước là của chính nến vẽ.
        await cell.setState({ chartType: 'regular' });
        expect(real).toHaveBeenLastCalledWith(null);
        expect(cell.chart.exactPrices()).toBe(true);
        cell.destroy();
    });

    it('events are hidden on renko and shown on heikin ashi', async () => {
        data.FPT = wave(data.FPT!);
        eventItems = [{ exDate: '2026-12-10', code: 'DIV', valuePerShare: 1000, ratio: null }];
        held = new Set(['events:FPT']);
        const cell = mount({ chartType: 'renko' });
        await cell.setState({});
        // Thả lượt hỏi sự kiện, rồi chờ lần đặt dấu do nó gây ra: dấu vẫn rỗng.
        await vi.waitFor(() => expect(gates).toHaveLength(1));
        const shown = vi.mocked(cell.chart.setEvents).mock.calls;
        const before = shown.length;
        gates[0]!.release();
        await vi.waitFor(() => expect(shown.length).toBeGreaterThan(before));
        expect(lastEvents(cell.chart)).toEqual([]);
        await cell.setState({ chartType: 'heikinAshi' });
        await vi.waitFor(() =>
            expect(lastEvents(cell.chart).map((e) => e.time)).toEqual([sessionTime('2026-12-10')]),
        );
        cell.destroy();
    });

    it('back to regular pages again', async () => {
        data.FPT = wave(sessions('2015-01-01', '2026-12-18', 100_500));
        const cell = mount({ chartType: 'renko' });
        await cell.setState({});
        await cell.setState({ chartType: 'regular' });
        expect(vi.mocked(cell.chart.setDataSource).mock.calls.at(-1)![0]).not.toBeNull();
        expect(cell.chart.bars()).toHaveLength(499);
        cell.chart.timeScale().setVisibleLogicalRange({ from: 0, to: 100 });
        await vi.waitFor(() => expect(cell.chart.bars().length).toBeGreaterThan(499));
        cell.destroy();
    });

    it('readout.real is the source bar at or before the drawn bar', async () => {
        data.FPT = wave(sessions('2026-01-01', '2026-12-18', 100_500));
        const cell = mount({ chartType: 'renko' });
        await cell.setState({});
        const drawn = cell.chart.bars();
        const real = data.FPT.map((b) => ({ time: sessionTime(b.date), close: b.close / 1000 }));
        expect(drawn.length).toBeGreaterThan(5);
        const i = Math.floor(drawn.length / 2);
        const readout = cell.readout(i);
        expect(readout.bar!.time).toBe(drawn[i]!.time);
        const at = real.findLastIndex((b) => b.time <= drawn[i]!.time);
        expect(readout.real!.time).toBe(real[at]!.time);
        expect(readout.real!.close).toBe(real[at]!.close);
        expect(readout.real!.raw.close).toBe(real[at]!.close);
        expect(readout.prevClose).toBe(real[at - 1]!.close);
        // Nến vẽ mới nhất là thị trường hôm nay: nến thật cuối, như Chg của BI.
        const last = cell.readout(null);
        expect(last.real!.time).toBe(real.at(-1)!.time);
        expect(last.prevClose).toBe(real.at(-2)!.close);
        // Nến thường: `real` là chính nến vẽ.
        await cell.setState({ chartType: 'regular' });
        expect(cell.readout(3).real).toEqual(cell.readout(3).bar);
        cell.destroy();
    });

    it('a transformed load frames the range without the drag restore', async () => {
        data.FPT = wave(sessions('2024-03-01', '2026-12-18', 100_500).slice(-700));
        const cell = mount({ chartType: 'heikinAshi', range: 'ALL' });
        const ranges: { from: number; to: number }[] = [];
        cell.onVisibleRange((r) => ranges.push(r));
        await cell.setState({});
        expect(cell.chart.bars()).toHaveLength(700);
        expect(cell.chart.timeScale().visibleLogicalRange().from).toBeLessThanOrEqual(0);
        expect(ranges).toEqual([]);
        // Không còn lượt theo dõi kéo nào treo lại: lần kéo sau khi nạp được phát ngay.
        cell.chart.timeScale().setVisibleLogicalRange({ from: 300.5, to: 400.5 });
        expect(ranges).toHaveLength(1);
        cell.destroy();
    });

    it('the chart types chunk and the history load start together', async () => {
        data.FPT = wave(data.FPT!);
        held = new Set(['FPT']);
        let resolveChunk!: () => void;
        const chunk = vi.fn(
            () =>
                new Promise<typeof import('./data/chartTypes')>((resolve) => {
                    resolveChunk = () => resolve(import('./data/chartTypes'));
                }),
        );
        const cell = mountChartCell(document.createElement('div'), {
            state: state({ chartType: 'renko' }),
            locale: 'vi',
            chartTypes: chunk,
        });
        // Chưa lượt nào xong mà cả hai đã bắt đầu.
        await vi.waitFor(() => expect(gates).toHaveLength(1));
        expect(chunk).toHaveBeenCalledTimes(1);
        resolveChunk();
        gates[0]!.release();
        await cell.setState({});
        expect(cell.chart.barCount()).toBeGreaterThan(0);
        cell.destroy();
    });

    it('an empty transformed chart leaves no real price or previous close behind', async () => {
        data.FPT = wave(data.FPT!);
        const cell = mount({ chartType: 'renko' });
        const real = vi.spyOn(cell.chart, 'setRealPrice');
        const previous = vi.spyOn(cell.chart, 'setPreviousClose');
        await cell.setState({});
        expect(real.mock.lastCall![0]).not.toBeNull();
        expect(previous.mock.lastCall![0]).not.toBeNull();
        await cell.setState({
            chartTypeParams: {
                ...DEFAULT_CHART_TYPE_PARAMS,
                renkoBox: { kind: 'fixed', value: 1e9 },
            },
        });
        expect(real).toHaveBeenLastCalledWith(null);
        expect(previous).toHaveBeenLastCalledWith(null);
        cell.destroy();
    });

    it('a box too fine for the prices says so; one that draws nothing says that', async () => {
        data.FPT = wave(data.FPT!);
        const box = (value: number) => ({
            ...DEFAULT_CHART_TYPE_PARAMS,
            renkoBox: { kind: 'fixed' as const, value },
        });
        const cell = mount({ chartType: 'renko', chartTypeParams: box(1e-9) });
        const statuses: CellStatus[] = [];
        cell.onStatus((s) => statuses.push(s));
        await cell.setState({});
        expect(statuses.at(-1)).toEqual({ kind: 'empty', reason: 'tooFine' });
        expect(cell.chart.barCount()).toBe(0);
        await cell.setState({ chartTypeParams: box(1e9) });
        expect(statuses.at(-1)).toEqual({ kind: 'empty', reason: 'nothing' });
        cell.destroy();
    });

    it('a failed load leaves no real price label behind', async () => {
        data.FPT = wave(data.FPT!);
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const cell = mount({ chartType: 'renko' });
        const real = vi.spyOn(cell.chart, 'setRealPrice');
        await cell.setState({});
        expect(real.mock.lastCall![0]).not.toBeNull();
        failWith = 504;
        await cell.reload();
        expect(real).toHaveBeenLastCalledWith(null);
        expect(cell.chart.exactPrices()).toBe(true);
        expect(cell.readout(null).real).toBeNull();
        cell.destroy();
        warn.mockRestore();
    });

    it('a new box size rebuilds the bricks', async () => {
        data.FPT = wave(sessions('2026-01-01', '2026-12-18', 100_500));
        const box = (value: number) => ({
            ...DEFAULT_CHART_TYPE_PARAMS,
            renkoBox: { kind: 'fixed' as const, value },
        });
        const cell = mount({ chartType: 'renko', chartTypeParams: box(1) });
        await cell.setState({});
        const fine = cell.chart.bars().length;
        await cell.setState({ chartTypeParams: box(4) });
        expect(cell.chart.bars().length).toBeGreaterThan(0);
        expect(cell.chart.bars().length).toBeLessThan(fine);
        cell.destroy();
    });

    it('a reload while Home pages history frames by the range instead of keeping a half-done view', async () => {
        data.FPT = sessions('2015-01-01', '2026-12-18', 100_500).slice(-3000);
        const cell = mount();
        await cell.setState({});
        const first = cell.chart.barCount();
        held = new Set(['FPT']);
        const home = cell.toStart();
        await vi.waitFor(() => expect(gates).toHaveLength(1));
        gates[0]!.release();
        await vi.waitFor(() => expect(gates).toHaveLength(2));
        expect(cell.chart.barCount()).toBeGreaterThan(first);

        const reloading = cell.reload();
        await vi.waitFor(() => expect(gates).toHaveLength(3));
        held = new Set();
        for (const gate of gates.slice(1)) gate.release();
        await Promise.all([home, reloading]);
        // Lượt "đầu tiên" dở dang không phải khung người dùng chọn: nạp lại theo mốc, trang đầu.
        expect(cell.chart.barCount()).toBe(first);
        expect(cell.chart.isAtRealtime()).toBe(true);
        cell.destroy();
    });

    it('marks the first chart frame once per page', async () => {
        vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
            cb(0);
            return 0;
        });
        performance.clearMarks('merix:first-chart-frame');
        await Promise.all([mount().setState({}), mount({ symbol: 'HPG' }).setState({})]);
        expect(performance.getEntriesByName('merix:first-chart-frame')).toHaveLength(1);
    });
});

describe('compare', () => {
    // Chunk so sánh nạp lần đầu ô có mã so sánh: nạp sẵn, kẻo ca đầu tiên quá hạn 1 giây của
    // `vi.waitFor` khi cả bộ chạy song song.
    beforeAll(() => import('./data/compare'));
    const callsFor = (symbol: string) =>
        barCalls().filter(
            ([url]) => new URL(String(url), 'http://x').searchParams.get('symbol') === symbol,
        );

    it("first comparison line starts at the other symbol's first session", async () => {
        // Mã mới niêm yết: ít phiên hơn mã chính.
        data.NEW = sessions('2026-12-01', '2026-12-18', 30_000).map((b, i) => ({
            ...b,
            close: 30_000 + i * 500,
        }));
        const cell = mount({ compare: [{ symbol: 'NEW' }] });
        await cell.setState({});
        await vi.waitFor(() => expect(linesOf(cell.chart)).toHaveLength(1));
        const { line } = linesOf(cell.chart)[0]!;
        await vi.waitFor(() => expect(lastPoints(line).length).toBeGreaterThan(0));
        const points = lastPoints(line);
        const first = cell.barIndexAt(sessionTime('2026-12-01'));
        expect(cell.chart.barAt(first)!.time).toBe(sessionTime('2026-12-01'));
        expect(points[0]!.index).toBe(first);
        expect(points).toHaveLength(cell.chart.barCount() - first);
        // Không có điểm 0 hay NaN trước phiên đầu của mã so sánh.
        for (const point of points)
            expect(Number.isFinite(point.value) && point.value! > 0).toBe(true);
        // Đường bắt đầu ngay ở giá của nến chính (mép trái nằm trước phiên đầu của mã mới).
        expect(points[0]!.value).toBeCloseTo(cell.chart.barAt(first)!.close, 9);
        const row = cell.readout(null).compare[0]!;
        expect(row).toMatchObject({ symbol: 'NEW', hidden: false, error: false, close: 36.5 });
        expect(row.percent).toBeCloseTo((36.5 / 30 - 1) * 100, 9);
        cell.destroy();
    });

    it('paging the main symbol pages the comparison', async () => {
        data.FPT = sessions('2024-03-01', '2026-12-18', 100_500).slice(-700);
        data.HPG = sessions('2024-03-01', '2026-12-18', 20_500).slice(-700);
        const cell = mount({ compare: [{ symbol: 'HPG' }] });
        await cell.setState({});
        await vi.waitFor(() => expect(linesOf(cell.chart)).toHaveLength(1));
        const { line } = linesOf(cell.chart)[0]!;
        await vi.waitFor(() => expect(lastPoints(line)[0]?.index).toBe(0));
        expect(callsFor('HPG')).toHaveLength(1);

        cell.chart.timeScale().setVisibleLogicalRange({ from: 0, to: 100 });
        await vi.waitFor(() => expect(cell.chart.bars()).toHaveLength(700));
        await vi.waitFor(() => expect(callsFor('HPG')).toHaveLength(2));
        // Sau trang cũ, đường phủ cả các nến vừa nối vào đầu.
        await vi.waitFor(() => expect(lastPoints(line)).toHaveLength(700));
        expect(lastPoints(line)[0]!.index).toBe(0);
        cell.destroy();
    });

    it('hidden removes the line but keeps the reading', async () => {
        const cell = mount({ compare: [{ symbol: 'HPG' }] });
        await cell.setState({});
        await vi.waitFor(() => expect(linesOf(cell.chart)).toHaveLength(1));
        const { line } = linesOf(cell.chart)[0]!;
        await vi.waitFor(() => expect(lastPoints(line).length).toBeGreaterThan(0));

        await cell.setState({ compare: [{ symbol: 'HPG', hidden: true }] });
        expect(line.remove).toHaveBeenCalled();
        expect(cell.readout(null).compare).toEqual([
            expect.objectContaining({ symbol: 'HPG', hidden: true, error: false, close: 20.5 }),
        ]);
        // Hiện lại thì có đường mới.
        await cell.setState({ compare: [{ symbol: 'HPG' }] });
        await vi.waitFor(() => expect(linesOf(cell.chart)).toHaveLength(2));
        cell.destroy();
    });

    it('one failing symbol does not stop the others', async () => {
        const cell = mount({ compare: [{ symbol: 'NOPE' }, { symbol: 'HPG' }] });
        const statuses: ReadonlyMap<string, string>[] = [];
        cell.onCompareStatus((s) => statuses.push(new Map(s)));
        await cell.setState({});
        await vi.waitFor(() =>
            expect(Object.fromEntries(statuses.at(-1) ?? [])).toEqual({
                NOPE: 'error',
                HPG: 'ready',
            }),
        );
        await vi.waitFor(() => expect(linesOf(cell.chart)).toHaveLength(1));
        await vi.waitFor(() =>
            expect(lastPoints(linesOf(cell.chart)[0]!.line).length).toBeGreaterThan(0),
        );
        const rows = cell.readout(null).compare;
        expect(rows.map((row) => [row.symbol, row.error])).toEqual([
            ['NOPE', true],
            ['HPG', false],
        ]);
        expect(rows[0]).toMatchObject({ close: null, percent: null });
        // Hai màu khác nhau, theo thứ tự thêm.
        expect(rows[0]!.color).not.toBe(rows[1]!.color);
        expect(linesOf(cell.chart)[0]!.color).toBe(rows[1]!.color);
        cell.destroy();
    });

    it('a failed comparison is fetched again only on reload, a new timeframe or a press', async () => {
        const el = document.createElement('div');
        const cell = mountChartCell(el, {
            state: state({ compare: [{ symbol: 'NOPE' }] }),
            locale: 'vi',
            compare: () => import('./data/compare'),
        });
        const failed = () => cell.readout(null).compare[0]?.error === true;
        const quiet = () => new Promise((resolve) => setTimeout(resolve, 50));
        await cell.setState({});
        await vi.waitFor(() => expect(failed()).toBe(true));
        let calls = callsFor('NOPE').length;
        // Mỗi bước phát lại là một lần đổi dữ liệu: không bước nào hỏi lại mã đã hỏng.
        cell.startReplay(5);
        for (let i = 6; i < 16; i++) cell.replayTo(i);
        cell.stopReplay();
        await quiet();
        expect(callsFor('NOPE')).toHaveLength(calls);

        for (const retry of [
            () => cell.reload(),
            () => cell.setState({ timeframe: '1W' }),
            () => el.dispatchEvent(new Event('pointerdown')),
        ]) {
            await retry();
            await vi.waitFor(() => expect(callsFor('NOPE').length).toBeGreaterThan(calls));
            await vi.waitFor(() => expect(failed()).toBe(true));
            await quiet();
            calls = callsFor('NOPE').length;
        }
        cell.destroy();
    });

    it('same symbol as the cell is not drawn', async () => {
        const cell = mount({ compare: [{ symbol: 'FPT' }, { symbol: 'HPG' }] });
        await cell.setState({});
        await vi.waitFor(() => expect(cell.readout(null).compare[0]?.close).toBe(20.5));
        expect(cell.readout(null).compare.map((row) => row.symbol)).toEqual(['HPG']);
        expect(linesOf(cell.chart)).toHaveLength(1);
        // Ô đổi sang mã khác thì mục ấy lại được vẽ.
        await cell.setState({ symbol: 'HPG' });
        await vi.waitFor(() =>
            expect(cell.readout(null).compare.map((row) => row.symbol)).toEqual(['FPT']),
        );
        cell.destroy();
    });

    it('redraws at most once per frame', async () => {
        const frames: FrameRequestCallback[] = [];
        vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
        vi.stubGlobal('cancelAnimationFrame', () => {});
        const flush = () => frames.splice(0).forEach((cb) => cb(0));
        data.FPT = sessions('2026-01-01', '2026-12-18', 100_500);
        data.HPG = sessions('2026-01-01', '2026-12-18', 20_500);
        const cell = mount({ compare: [{ symbol: 'HPG' }] });
        await cell.setState({});
        await vi.waitFor(() => {
            flush();
            expect(linesOf(cell.chart)).toHaveLength(1);
            expect(linesOf(cell.chart)[0]!.line.setPoints).toHaveBeenCalled();
        });
        flush();
        const { line } = linesOf(cell.chart)[0]!;
        vi.mocked(line.setPoints).mockClear();
        for (let i = 0; i < 10; i++)
            cell.chart.timeScale().setVisibleLogicalRange({ from: 20 + i, to: 120 + i });
        expect(line.setPoints).not.toHaveBeenCalled();
        flush();
        expect(line.setPoints).toHaveBeenCalledTimes(1);
        // Điểm đầu khung nhìn (nến 29) là gốc: đường gặp giá đóng cửa của nến chính ở đó.
        expect(lastPoints(line).find((p) => p.index === 29)?.value).toBeCloseTo(100.5, 9);
        // Không đổi khoảng nhìn thì không vẽ lại.
        flush();
        expect(line.setPoints).toHaveBeenCalledTimes(1);
        cell.destroy();
    });

    it('an emptied list stops reporting on pan', async () => {
        const frames: FrameRequestCallback[] = [];
        vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
        vi.stubGlobal('cancelAnimationFrame', () => {});
        const flush = () => frames.splice(0).forEach((cb) => cb(0));
        data.FPT = sessions('2026-01-01', '2026-12-18', 100_500);
        const cell = mount({ compare: [{ symbol: 'HPG' }] });
        let reports = 0;
        cell.onCompareStatus(() => reports++);
        await cell.setState({});
        await vi.waitFor(() => {
            flush();
            expect(linesOf(cell.chart)[0]?.line.setPoints).toHaveBeenCalled();
        });
        await cell.setState({ compare: [] });
        expect(linesOf(cell.chart)[0]!.line.remove).toHaveBeenCalled();
        flush();
        const before = reports;
        for (let i = 0; i < 5; i++) {
            cell.chart.timeScale().setVisibleLogicalRange({ from: 20 + i, to: 120 + i });
            flush();
        }
        expect(reports).toBe(before);
        cell.destroy();
    });

    it('a refresh keeps the comparison line until the new history arrives', async () => {
        const cell = mount({ compare: [{ symbol: 'HPG' }] });
        await cell.setState({});
        await vi.waitFor(() => expect(linesOf(cell.chart)).toHaveLength(1));
        const { line } = linesOf(cell.chart)[0]!;
        await vi.waitFor(() => expect(lastPoints(line).length).toBeGreaterThan(0));
        // Tự làm mới: bỏ mọi lịch sử, lượt xin nến của mã so sánh còn treo.
        clearDailyHistory();
        held = new Set(['HPG']);
        await cell.reload();
        await vi.waitFor(() => expect(gates.some((g) => g.symbol === 'HPG')).toBe(true));
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(lastPoints(line).length).toBeGreaterThan(0);
        expect(cell.readout(null).compare[0]?.close).toBe(20.5);
        for (const gate of gates) gate.release();
        cell.destroy();
    });

    it('compare rows stay, without numbers, while the main symbol reloads', async () => {
        data.VCB = sessions('2026-11-03', '2026-12-18', 90_000);
        const cell = mount({ compare: [{ symbol: 'HPG' }] });
        await cell.setState({});
        await vi.waitFor(() => expect(cell.readout(null).compare[0]?.close).toBe(20.5));
        held = new Set(['VCB']);
        const switching = cell.setState({ symbol: 'VCB' });
        await vi.waitFor(() => expect(cell.chart.barCount()).toBe(0));
        expect(cell.readout(null).compare).toEqual([
            expect.objectContaining({ symbol: 'HPG', close: null, percent: null, error: false }),
        ]);
        for (const gate of gates) gate.release();
        await switching;
        cell.destroy();
    });
});

describe('user indicators', () => {
    const MINE: IndicatorInstance = { id: 'lib:42:a', defId: 'lib:42' };
    const closes = (bars: readonly Bar[]) =>
        ran(
            output({
                plots: [
                    plot(
                        'Line',
                        bars.map((bar) => bar.close),
                    ),
                ],
            }),
        );
    const host = () => {
        const fake = fakeUserHost({ 'lib:42': ready() });
        setUserHost(fake.host);
        return fake;
    };
    afterEach(() => setUserHost(null));

    it('a result asked for on another timeframe is not used', async () => {
        // Cả lịch sử nằm trong một tuần, nên nến tuần duy nhất trùng ngày với nến ngày đầu tiên.
        data.FPT = sessions('2026-12-14', '2026-12-18', 100_500, 1000);
        const { runs } = host();
        const cell = mount({ timeframe: '1W', indicators: [MINE] });
        await cell.setState({});
        const week = runs.at(-1)!;
        expect(week.bars).toHaveLength(1);
        await cell.setState({ timeframe: '1D' });
        const day = runs.at(-1)!;
        expect(day.bars[0]!.time).toBe(week.bars[0]!.time);
        await week.answer(closes(week.bars));
        expect(cell.layer.valuesAt(0)[0]).toMatchObject({
            values: [{ value: null }],
            pending: true,
        });
        await day.answer(closes(day.bars));
        expect(cell.layer.valuesAt(0)[0]!.values[0]!.value).toBe(day.bars[0]!.close);
        cell.destroy();
    });

    it('stepping a replay back never shows a result that knew later sessions', async () => {
        data.FPT = wave(sessions('2026-01-01', '2026-12-18', 100_500));
        const { runs } = host();
        const cell = mount({ chartType: 'kagi', indicators: [MINE] });
        await cell.setState({});
        const last = () => cell.chart.bars().at(-1)!;
        cell.startReplay(20);
        // Phiên kế chỉ kéo dài đường đang vẽ: cùng số nến, cùng ngày, khác giá.
        let at = 20;
        for (; ; at++) {
            const [before, count] = [last(), cell.chart.barCount()];
            cell.replayTo(at + 1);
            const same = count === cell.chart.barCount() && before.time === last().time;
            if (same && before.close !== last().close) break;
        }
        const read = () => cell.layer.valuesAt(cell.chart.barCount() - 1)[0]!.values[0]!.value;
        const later = runs.at(-1)!;
        await later.answer(closes(later.bars));
        expect(read()).toBe(last().close);

        cell.replayTo(at);
        expect(last().close).not.toBe(later.bars.at(-1)!.close);
        expect(read()).toBeNull();
        const now = runs.at(-1)!;
        await now.answer(closes(now.bars));
        expect(read()).toBe(last().close);

        // Lượt chạy của phiên sau tới trễ, sau khi đã lùi.
        cell.replayTo(at + 1);
        const late = runs.at(-1)!;
        cell.replayTo(at);
        await late.answer(closes(late.bars));
        expect(read()).toBeNull();
        cell.destroy();
    });

    it('starting a replay hides the result of the whole history', async () => {
        data.FPT = wave(sessions('2026-01-01', '2026-12-18', 100_500));
        const { runs } = host();
        const cell = mount({ chartType: 'kagi', indicators: [MINE] });
        await cell.setState({});
        const full = cell.chart.bars();
        // Phiên bắt đầu mà đường cuối đã có, chỉ chưa kéo dài hết.
        let at = 0;
        cell.startReplay(cell.replayTotal() - 1);
        for (at = cell.replayTotal() - 1; at > 0; at--) {
            cell.replayTo(at);
            const now = cell.chart.bars();
            if (now.length !== full.length) throw new Error('the last line never moves');
            if (now.at(-1)!.close !== full.at(-1)!.close) break;
        }
        cell.stopReplay();
        await runs.at(-1)!.answer(closes(full));
        expect(cell.layer.valuesAt(full.length - 1)[0]!.values[0]!.value).not.toBeNull();
        cell.startReplay(at);
        expect(cell.chart.barCount()).toBe(full.length);
        expect(cell.layer.valuesAt(full.length - 1)[0]!.values[0]!.value).toBeNull();
        cell.destroy();
    });

    it('barsRef keeps the last daily session on 3D and during replay', async () => {
        basis = '2026-12-09T14:20:31.123456Z';
        const { runs } = host();
        const cell = mount({ timeframe: '3D', indicators: [MINE] });
        expect(cell.barsRef()).toBeNull();
        await cell.setState({});
        const ref = {
            symbol: 'FPT',
            timeframe: '3D',
            lastSession: '2026-12-18',
            priceBasis: basis,
            plain: true,
        };
        expect(cell.barsRef()).toEqual(ref);
        expect(runs.at(-1)!.ref).toEqual(ref);
        cell.startReplay(2);
        expect(cell.chart.barCount()).toBe(3);
        expect(cell.barsRef()).toEqual(ref);
        expect(runs.at(-1)!.ref).toEqual(ref);
        cell.destroy();
    });

    it('a transformed type is not plain', async () => {
        data.FPT = wave(sessions('2026-01-01', '2026-12-18', 100_500));
        const cell = mount({ chartType: 'renko' });
        await cell.setState({});
        expect(cell.barsRef()).toMatchObject({ plain: false, lastSession: '2026-12-18' });
        // Trong lúc đổi, nến trên màn hình vẫn là nến cũ.
        const regular = cell.setState({ chartType: 'regular' });
        expect(cell.barsRef()!.plain).toBe(false);
        await regular;
        expect(cell.barsRef()!.plain).toBe(true);
        const weekly = cell.setState({ timeframe: '1W' });
        expect(cell.barsRef()!.timeframe).toBe('1D');
        await weekly;
        expect(cell.barsRef()!.timeframe).toBe('1W');
        cell.destroy();
    });

    it('changed bars reload once, not in a loop', async () => {
        const { runs } = host();
        const cell = mount({ indicators: [MINE] });
        await cell.setState({});
        expect(barCalls()).toHaveLength(1);
        const mismatch = async () => {
            const asked = runs.length;
            await runs.at(-1)!.answer(failed('barsChanged'));
            await cell.setState({});
            return runs.length - asked;
        };
        expect(await mismatch()).toBeGreaterThan(0);
        expect(barCalls()).toHaveLength(2);
        // Vẫn lệch với nến vừa tải lại: để chú giải nói, không tải mãi.
        await mismatch();
        expect(barCalls()).toHaveLength(2);
        expect(cell.layer.valuesAt(0)[0]!.failure).toBe('barsChanged');
        const now = Date.now();
        const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 61_000);
        try {
            await cell.reload();
            expect(barCalls()).toHaveLength(3);
            await mismatch();
            expect(barCalls()).toHaveLength(4);
        } finally {
            clock.mockRestore();
        }
        cell.destroy();
    });
});

describe('replay', () => {
    /** Giá đổi theo phiên, để chỉ báo trên mảng cắt có số khác nhau. */
    const wavy = (bars: ChartBarDto[]) =>
        bars.map((bar, i) => {
            const close = 100_000 + ((i * 7) % 11) * 300;
            return { ...bar, open: close, high: close + 200, low: close - 200, close };
        });
    const VPVR: IndicatorInstance = { id: 'vpvr:a', defId: 'vpvr' };

    it('replay shows only the bars up to the cursor', async () => {
        data.FPT = wavy(data.FPT!);
        const index = 25;
        data.CUT = data.FPT.slice(0, index + 1);
        const cell = mount({ indicators: [SMA, VPVR] });
        const cut = mount({ symbol: 'CUT', indicators: [SMA] });
        await Promise.all([cell.setState({}), cut.setState({})]);
        const total = cell.chart.barCount();

        cell.startReplay(index);
        expect(cell.isReplaying()).toBe(true);
        expect(cell.replayTotal()).toBe(total);
        expect(cell.chart.barCount()).toBe(index + 1);
        expect(cell.layer.valuesAt(index)[0]).toEqual(cut.layer.valuesAt(index)[0]);
        expect(cell.layer.valuesAt(index)[0]!.values[0]!.value).toEqual(expect.any(Number));
        expect(cell.readout(null).bar?.time).toBe(cut.readout(null).bar?.time);

        // VPVR tính lúc vẽ, trên các nến đang thấy trong số `index + 1` nến.
        drawFrames();
        const range = cell.chart.timeScale().visibleLogicalRange();
        const from = Math.max(0, Math.floor(range.from));
        const to = Math.min(index, Math.ceil(range.to));
        const volume = data.FPT.slice(from, to + 1).reduce((sum, bar) => sum + bar.volume!, 0);
        expect(cell.chart.volumeProfile()!.total).toBeCloseTo(volume, 3);

        // Tiến một nến, rồi tua: luôn đúng số nến tới con trỏ.
        cell.replayTo(index + 1);
        expect(cell.chart.barCount()).toBe(index + 2);
        cell.replayTo(5);
        expect(cell.chart.barCount()).toBe(6);
        cell.replayTo(Number.NaN);
        expect(cell.chart.barCount()).toBe(6);
        cell.replayTo(total + 50);
        expect(cell.chart.barCount()).toBe(total);
        cell.destroy();
        cut.destroy();
    });

    it('events after the cursor are hidden', async () => {
        const [a, b] = [data.FPT![10]!.date, data.FPT![20]!.date];
        eventItems = [
            { exDate: a, code: 'DIV', valuePerShare: 1000, ratio: null },
            { exDate: b, code: 'ISS', valuePerShare: null, ratio: 0.1 },
        ];
        const cell = mount();
        await cell.setState({});
        await vi.waitFor(() => expect(lastEvents(cell.chart)).toHaveLength(2));

        cell.startReplay(15);
        expect(lastEvents(cell.chart).map((e) => e.time)).toEqual([sessionTime(a)]);
        cell.replayTo(20);
        expect(lastEvents(cell.chart).map((e) => e.time)).toEqual([sessionTime(a), sessionTime(b)]);
        cell.replayTo(9);
        expect(lastEvents(cell.chart)).toEqual([]);
        cell.stopReplay();
        expect(lastEvents(cell.chart)).toHaveLength(2);
        cell.destroy();
    });

    it('reload waits for the end of replay', async () => {
        const cell = mount();
        await cell.setState({});
        const calls = barCalls().length;

        cell.startReplay(10);
        await cell.reload();
        await cell.reload();
        expect(barCalls()).toHaveLength(calls);
        expect(cell.chart.barCount()).toBe(11);

        cell.stopReplay();
        await cell.setState({});
        expect(barCalls()).toHaveLength(calls + 1);
        expect(cell.chart.barCount()).toBe(data.FPT!.length);
        cell.destroy();
    });

    it('symbol change stops replay', async () => {
        const cell = mount();
        await cell.setState({});
        cell.startReplay(10);
        await cell.setState({ symbol: 'HPG' });
        expect(cell.isReplaying()).toBe(false);
        expect(cell.chart.barCount()).toBe(data.HPG!.length);
        expect(cell.chart.bars().at(-1)!.close).toBe(20.5);

        // Kiểu biến đổi cũng vậy: nến của kiểu khác không phải nến đang phát.
        cell.startReplay(10);
        await cell.setState({ chartType: 'heikinAshi' });
        expect(cell.isReplaying()).toBe(false);
        expect(cell.chart.barCount()).toBe(data.HPG!.length);
        cell.destroy();
    });

    it('stop restores every bar and keeps the view', async () => {
        const cell = mount();
        await cell.setState({});
        const total = cell.chart.barCount();
        cell.startReplay(20);
        cell.chart.timeScale().setVisibleLogicalRange({ from: 2.5, to: 9.5 });
        // Các bước của phát lại không phải người dùng kéo: ô liên kết không bị kéo theo.
        const ranges: unknown[] = [];
        cell.onVisibleRange((r) => ranges.push(r));

        cell.replayTo(12);
        expect(cell.chart.timeScale().visibleLogicalRange()).toEqual({ from: 2.5, to: 9.5 });
        cell.stopReplay();
        expect(cell.isReplaying()).toBe(false);
        expect(cell.chart.barCount()).toBe(total);
        expect(cell.chart.timeScale().visibleLogicalRange()).toEqual({ from: 2.5, to: 9.5 });
        expect(ranges).toEqual([]);
        // Tải lùi gắn lại.
        expect(cell.chart.historyState()).not.toBeNull();
        cell.destroy();
    });

    /** Để các lời hứa đang chờ (trang vừa thả, lượt đặt khung) chạy hết. */
    const settle = async () => {
        for (let i = 0; i < 20; i++) await new Promise<void>((r) => setTimeout(r, 0));
    };
    /** Khung giữ theo chỉ số: nến ở mép trái và số nến của khung (tải lùi đánh số lại nến). */
    const viewOf = (cell: ReturnType<typeof mount>) => {
        const { from, to } = cell.chart.timeScale().visibleLogicalRange();
        return { first: cell.visibleTimeRange()?.from, span: to - from };
    };

    it('a range preset paging when the replay starts does not move the replay view', async () => {
        data.FPT = sessions('2024-03-01', '2026-12-18', 100_500).slice(-700);
        held = new Set(['FPT']);
        const cell = mount({ range: 'ALL' });
        await vi.waitFor(() => expect(gates).toHaveLength(1));
        gates[0]!.release();
        // Lượt đặt khung "Tất cả" đang chờ trang thứ hai.
        await vi.waitFor(() => expect(gates).toHaveLength(2));
        cell.startReplay(100);
        const view = cell.chart.timeScale().visibleLogicalRange();
        const ranges: unknown[] = [];
        cell.onVisibleRange((r) => ranges.push(r));

        gates[1]!.release();
        await settle();
        expect(cell.chart.barCount()).toBe(101);
        expect(cell.chart.timeScale().visibleLogicalRange()).toEqual(view);
        expect(ranges).toEqual([]);

        const calls = barCalls().length;
        const shown = viewOf(cell);
        held = new Set();
        cell.stopReplay();
        await settle();
        expect(barCalls().length - calls).toBeLessThanOrEqual(1);
        expect(viewOf(cell)).toEqual(shown);
        cell.destroy();
    });

    it('a goTo paging when the replay starts does not move the replay view', async () => {
        data.FPT = sessions('2024-03-01', '2026-12-18', 100_500).slice(-700);
        const cell = mount();
        await cell.setState({});
        held = new Set(['FPT']);
        const going = cell.goTo(sessionTime(data.FPT[10]!.date));
        await vi.waitFor(() => expect(gates).toHaveLength(1));
        cell.startReplay(300);
        const view = cell.chart.timeScale().visibleLogicalRange();
        const ranges: unknown[] = [];
        cell.onVisibleRange((r) => ranges.push(r));

        gates[0]!.release();
        await going;
        await settle();
        expect(cell.chart.barCount()).toBe(301);
        expect(cell.chart.timeScale().visibleLogicalRange()).toEqual(view);
        expect(ranges).toEqual([]);

        const calls = barCalls().length;
        const shown = viewOf(cell);
        held = new Set();
        cell.stopReplay();
        await settle();
        expect(barCalls().length - calls).toBeLessThanOrEqual(1);
        expect(viewOf(cell)).toEqual(shown);
        cell.destroy();
    });

    it('a replay started as a reload turns ready keeps that load off the replay chart', async () => {
        const cell = mount();
        await cell.setState({});
        held = new Set(['FPT']);
        const reloading = cell.reload();
        await vi.waitFor(() => expect(gates).toHaveLength(1));
        const attach = vi.spyOn(cell.chart, 'setDataSource');
        const ranges: unknown[] = [];
        let view: unknown = null;
        // Như lần chọn nến đang chờ: áp ngay trong lời báo `ready` (báo đồng bộ).
        const off = cell.onStatus((s) => {
            if (s.kind !== 'ready' || cell.isReplaying()) return;
            cell.startReplay(10);
            view = cell.chart.timeScale().visibleLogicalRange();
            cell.onVisibleRange((r) => ranges.push(r));
        });
        gates[0]!.release();
        await reloading;
        await settle();
        off();
        expect(cell.isReplaying()).toBe(true);
        expect(attach.mock.calls.filter(([source]) => source !== null)).toEqual([]);
        expect(cell.chart.timeScale().visibleLogicalRange()).toEqual(view);
        expect(ranges).toEqual([]);
        cell.destroy();
    });

    it('a replay started as a reload turns ready re-attaches that load on exit, without refetching', async () => {
        const cell = mount();
        await cell.setState({});
        held = new Set(['FPT']);
        const reloading = cell.reload();
        await vi.waitFor(() => expect(gates).toHaveLength(1));
        const off = cell.onStatus((s) => {
            if (s.kind === 'ready' && !cell.isReplaying()) cell.startReplay(10);
        });
        gates[0]!.release();
        await reloading;
        await settle();
        off();
        held = new Set();
        expect(cell.isReplaying()).toBe(true);
        const calls = barCalls().length;
        const attach = vi.spyOn(cell.chart, 'setDataSource');
        cell.stopReplay();
        await cell.setState({});
        await settle();
        expect(barCalls()).toHaveLength(calls);
        expect(attach.mock.calls.some(([source]) => source !== null)).toBe(true);
        cell.destroy();
    });

    it('a parameter the chart type does not read neither rebuilds the chart nor ends the replay', async () => {
        data.FPT = wave(data.FPT!);
        const cell = mount({ chartType: 'kagi' });
        await cell.setState({});
        const kinds: string[] = [];
        cell.onStatus((s) => kinds.push(s.kind));
        cell.startReplay(10);
        const params = (patch: Partial<typeof DEFAULT_CHART_TYPE_PARAMS>) => ({
            chartTypeParams: { ...DEFAULT_CHART_TYPE_PARAMS, ...patch },
        });
        // Hộp Renko, như của một mẫu hay liên kết: Kagi không đọc nó.
        await cell.setState(params({ renkoBox: { kind: 'fixed', value: 3 } }));
        expect(cell.isReplaying()).toBe(true);
        expect(kinds).not.toContain('loading');
        // Tham số Kagi đọc thì vẫn dựng lại.
        await cell.setState(params({ kagiReversal: { kind: 'percent', value: 5 } }));
        expect(cell.isReplaying()).toBe(false);
        expect(kinds).toContain('loading');
        cell.destroy();
    });

    it('a custom-day comparison never reads a session after the main bar it sits on', async () => {
        // HPG có phiên mà FPT nghỉ.
        const all = sessions('2026-09-01', '2026-12-18', 100_500);
        data.FPT = all.filter((_, i) => i !== all.length - 4);
        data.HPG = all.map((b, i) => ({ ...b, close: 20_000 + i * 10 }));
        const cell = mount({ timeframe: '3D', compare: [{ symbol: 'HPG' }] });
        await cell.setState({});
        await vi.waitFor(() => expect(cell.readout(null).compare[0]?.close).not.toBeNull());
        const hpgBefore = (time: number) =>
            data.HPG!.findLast((b) => sessionTime(b.date) < time)!.close / 1000;
        const total = cell.chart.barCount();
        for (const at of [total - 4, total - 8, total - 12]) {
            const next = cell.chart.barAt(at + 1)!.time;
            expect(cell.readout(at).compare[0]!.close).toBe(hpgBefore(next));
            cell.startReplay(at);
            await vi.waitFor(() =>
                expect(cell.readout(null).compare[0]!.close).toBe(hpgBefore(next)),
            );
            cell.stopReplay();
        }
        cell.destroy();
    });

    it('a comparison halted on the first session of a group reads that group, not the one before', async () => {
        const all = sessions('2026-11-03', '2026-12-18', 100_500);
        data.FPT = all;
        // Nhóm 3D cuối là 16–18/12.
        data.HPG = all
            .map((b, i) => ({ ...b, close: 20_000 + i * 10 }))
            .filter((b) => b.date !== '2026-12-16');
        const cell = mount({ timeframe: '3D', compare: [{ symbol: 'HPG' }] });
        await cell.setState({});
        await vi.waitFor(() =>
            expect(cell.readout(null).compare[0]?.close).toBe(data.HPG!.at(-1)!.close / 1000),
        );
        cell.destroy();
    });

    it('replay on a transformed chart cuts the drawn bars and the real price at the cursor', async () => {
        data.FPT = wave(data.FPT!);
        const cell = mount({ chartType: 'heikinAshi' });
        const realPrice = vi.spyOn(cell.chart, 'setRealPrice');
        await cell.setState({});
        const drawn = cell.chart.bars();
        const price = (bar: ChartBarDto) => ({ open: bar.open / 1000, close: bar.close / 1000 });

        cell.startReplay(10);
        expect(cell.chart.bars()).toEqual(drawn.slice(0, 11));
        expect(realPrice).toHaveBeenLastCalledWith(price(data.FPT[10]!));
        expect(cell.readout(null).real?.time).toBe(sessionTime(data.FPT[10]!.date));
        cell.replayTo(11);
        expect(realPrice).toHaveBeenLastCalledWith(price(data.FPT[11]!));

        // Lần nạp lại đã hoãn chạy qua `loadBars` khi thoát; kiểu biến đổi không gắn nguồn nào.
        const kinds: string[] = [];
        cell.onStatus((s) => kinds.push(s.kind));
        await cell.reload();
        cell.stopReplay();
        await cell.setState({});
        expect(kinds.filter((k) => k === 'loading')).toHaveLength(1);
        expect(cell.chart.bars()).toEqual(drawn);
        expect(vi.mocked(cell.chart.setDataSource).mock.calls.every(([s]) => s === null)).toBe(
            true,
        );
        expect(realPrice).toHaveBeenLastCalledWith(price(data.FPT.at(-1)!));
        cell.destroy();
    });

    it('kagi replay steps over sessions and rebuilds the lines from them alone', async () => {
        data.FPT = wave(sessions('2026-01-01', '2026-12-18', 100_500));
        const cell = mount({ chartType: 'kagi' });
        const realPrice = vi.spyOn(cell.chart, 'setRealPrice');
        await cell.setState({});
        const ohlc = (bars: readonly Bar[]) =>
            bars.map(({ time, open, high, low, close }) => ({ time, open, high, low, close }));
        const full = ohlc(cell.chart.bars());
        const real = dailyHistory('FPT').bars();
        // Mức đảo chiều chốt từ cả lịch sử, như lúc bắt đầu phát lại.
        const reversal = resolveSize(DEFAULT_CHART_TYPE_PARAMS.kagiReversal, real);
        const sized = {
            ...DEFAULT_CHART_TYPE_PARAMS,
            kagiReversal: { kind: 'fixed' as const, value: reversal },
        };
        const upTo = (count: number) =>
            ohlc(transformBars(real.slice(0, count), 'kagi', sized) as Bar[]);
        const sameTime = (bar: { time: number }) => full.find((b) => b.time === bar.time);
        // Một phiên mà đường đang hình thành còn bị các phiên sau kéo dài thêm.
        const i = real.findIndex((_, j) => {
            const forming = upTo(j + 1).at(-1)!;
            return j > 10 && JSON.stringify(forming) !== JSON.stringify(sameTime(forming));
        });
        expect(i).toBeGreaterThan(10);

        cell.startReplay(i);
        expect(cell.replayTotal()).toBe(real.length);
        const last = ohlc(cell.chart.bars()).at(-1)!;
        expect(last).toEqual(upTo(i + 1).at(-1));
        expect(last).not.toEqual(sameTime(last));
        // Nhãn giá thực, đóng cửa trước và `readout.real` theo phiên ở con trỏ.
        expect(realPrice).toHaveBeenLastCalledWith({ open: real[i]!.open, close: real[i]!.close });
        expect(cell.readout(null).real?.time).toBe(real[i]!.time);
        expect(cell.readout(null).prevClose).toBe(real[i - 1]!.close);
        // Bấm lên nến vẽ: phiên thật cuối không sau nến ấy.
        const { x } = cell.chart.paneRect('main');
        const lastX = x + cell.chart.timeScale().indexToX(cell.chart.barCount() - 1);
        expect(cell.indexAtX(lastX)).toBe(real.findIndex((b) => b.time === last.time));
        expect(cell.replayTimeAt(i)).toBe(real[i]!.time);
        expect(cell.replayIndexAt(real[i]!.time)).toBe(i);

        // Tiến một phiên: thêm nhiều nhất một đường.
        const before = cell.chart.barCount();
        cell.replayTo(i + 1);
        expect(ohlc(cell.chart.bars())).toEqual(upTo(i + 2));
        expect(cell.chart.barCount() - before).toBeLessThanOrEqual(1);
        // Lùi và tua tính lại từ đầu.
        cell.replayTo(i - 1);
        expect(ohlc(cell.chart.bars())).toEqual(upTo(i));
        cell.replayTo(5);
        expect(ohlc(cell.chart.bars())).toEqual(upTo(6));
        cell.replayTo(real.length + 50);
        expect(ohlc(cell.chart.bars())).toEqual(upTo(real.length));

        cell.replayTo(i);
        cell.stopReplay();
        expect(ohlc(cell.chart.bars())).toEqual(full);
        expect(realPrice).toHaveBeenLastCalledWith({
            open: real.at(-1)!.open,
            close: real.at(-1)!.close,
        });
        cell.destroy();
    });

    it('comparison points and readings stop at the cursor and come back on exit', async () => {
        data.FPT = sessions('2026-01-01', '2026-12-18', 100_500);
        // Giá mã so sánh đổi mỗi phiên: giá ở con trỏ khác giá mới nhất.
        data.HPG = sessions('2026-01-01', '2026-12-18', 20_000).map((b, i) => ({
            ...b,
            close: 20_000 + i * 10,
        }));
        // Lớp so sánh thật, theo dõi `cutAfter`.
        const cuts: (number | null)[] = [];
        const cell = mountChartCell(document.createElement('div'), {
            state: state({ compare: [{ symbol: 'HPG' }] }),
            locale: 'vi',
            compare: () =>
                import('./data/compare').then((mod) => ({
                    ...mod,
                    createCompareLayer: (...args: Parameters<typeof mod.createCompareLayer>) => {
                        const made = mod.createCompareLayer(...args);
                        const cutAfter = made.cutAfter.bind(made);
                        made.cutAfter = (last) => (cuts.push(last), cutAfter(last));
                        return made;
                    },
                })),
        });
        await cell.setState({});
        await vi.waitFor(() => expect(linesOf(cell.chart)).toHaveLength(1));
        const { line } = linesOf(cell.chart)[0]!;
        const total = cell.chart.barCount();
        await vi.waitFor(() => expect(lastPoints(line).at(-1)?.index).toBe(total - 1));
        const closeAt = (i: number) => data.HPG![i]!.close / 1000;

        cell.startReplay(30);
        expect(cuts).toEqual([30]);
        await vi.waitFor(() => expect(lastPoints(line).at(-1)?.index).toBe(30));
        expect(lastPoints(line).every((p) => p.index <= 30)).toBe(true);
        expect(cell.readout(null).compare[0]!.close).toBe(closeAt(30));
        // Chỉ số sau con trỏ kẹp về nến ở con trỏ: không đọc được giá sau nó.
        expect(cell.readout(total - 1).compare[0]!.close).toBe(closeAt(30));
        cell.replayTo(31);
        await vi.waitFor(() => expect(lastPoints(line).at(-1)?.index).toBe(31));
        expect(cell.readout(null).compare[0]!.close).toBe(closeAt(31));

        cell.stopReplay();
        expect(cuts).toEqual([30, 31, null]);
        await vi.waitFor(() => expect(lastPoints(line).at(-1)?.index).toBe(total - 1));
        expect(cell.readout(null).compare[0]!.close).toBe(closeAt(total - 1));
        cell.destroy();
    });

    it('a comparison whose chunk loads during the replay is cut at the cursor at once', async () => {
        data.FPT = sessions('2026-01-01', '2026-12-18', 100_500);
        data.HPG = sessions('2026-01-01', '2026-12-18', 20_000);
        const cuts: (number | null)[] = [];
        let release!: () => void;
        const gate = new Promise<void>((resolve) => (release = resolve));
        const cell = mountChartCell(document.createElement('div'), {
            state: state(),
            locale: 'vi',
            // Chunk so sánh chờ tới khi test thả, để nó nạp xong giữa lúc phát lại.
            compare: () =>
                gate
                    .then(() => import('./data/compare'))
                    .then((mod) => ({
                        ...mod,
                        createCompareLayer: (
                            ...args: Parameters<typeof mod.createCompareLayer>
                        ) => {
                            const made = mod.createCompareLayer(...args);
                            const cutAfter = made.cutAfter.bind(made);
                            made.cutAfter = (last) => (cuts.push(last), cutAfter(last));
                            return made;
                        },
                    })),
        });
        await cell.setState({});
        cell.startReplay(30);
        await cell.setState({ compare: [{ symbol: 'HPG' }] });
        expect(cuts).toEqual([]);

        release();
        // Cắt ngay khi lớp vừa dựng, trước cả lần vẽ đầu của đường.
        await vi.waitFor(() => expect(cuts).toEqual([30]));
        await vi.waitFor(() => expect(linesOf(cell.chart)).toHaveLength(1));
        const { line } = linesOf(cell.chart)[0]!;
        await vi.waitFor(() => expect(lastPoints(line).at(-1)?.index).toBe(30));
        expect(lastPoints(line).every((p) => p.index <= 30)).toBe(true);
        cell.destroy();
    });

    it('comparison points after the replay cursor are empty', async () => {
        data.FPT = wave(sessions('2026-01-01', '2026-12-18', 100_500));
        // Giá mã so sánh đổi mỗi phiên: giá sau con trỏ khác mọi giá trước nó.
        data.HPG = sessions('2026-01-01', '2026-12-18', 20_000).map((b, i) => ({
            ...b,
            close: 20_000 + i * 10,
        }));
        const cell = mount({ chartType: 'renko', compare: [{ symbol: 'HPG' }] });
        await cell.setState({});
        await vi.waitFor(() => expect(linesOf(cell.chart)).toHaveLength(1));
        const { line } = linesOf(cell.chart)[0]!;
        await vi.waitFor(() =>
            expect(lastPoints(line).at(-1)?.index).toBe(cell.chart.barCount() - 1),
        );
        const real = dailyHistory('FPT').bars();
        const hpg = data.HPG.map((b) => ({ time: sessionTime(b.date), close: b.close / 1000 }));
        /** Giá của HPG ở phiên cuối không sau `time`. */
        const hpgAt = (time: number) => hpg.findLast((b) => b.time <= time)!.close;
        // Phiên giữa lịch sử, Renko bước theo phiên thật.
        const i = Math.floor(real.length / 2);

        cell.startReplay(i);
        const cursor = real[i]!.time;
        const drawn = cell.chart.barCount();
        await vi.waitFor(() => expect(lastPoints(line).at(-1)?.index).toBe(drawn - 1));
        // Mỗi điểm nằm trên một viên đã vẽ, và viên ấy không sau phiên ở con trỏ (viên thứ hai trở
        // đi của cùng một phiên có thời gian cộng thêm từng mili giây).
        for (const point of lastPoints(line))
            expect(cell.chart.barAt(point.index)!.time).toBeLessThan(real[i + 1]!.time);
        const readings = [...Array(drawn).keys()].map((at) => cell.readout(at).compare[0]!.close);
        expect(readings.every((close) => close !== null && close <= hpgAt(cursor))).toBe(true);
        // Chỉ số sau con trỏ kẹp về viên cuối đã vẽ: không đọc được giá sau phiên ở con trỏ.
        expect(cell.readout(drawn + 50).compare[0]!.close).toBe(readings.at(-1));

        cell.stopReplay();
        await vi.waitFor(() =>
            expect(lastPoints(line).at(-1)?.index).toBe(cell.chart.barCount() - 1),
        );
        expect(cell.readout(null).compare[0]!.close).toBeGreaterThan(hpgAt(cursor));
        cell.destroy();
    });

    it('a chart type change while a reload waits runs one load, on fresh bars', async () => {
        const cell = mount();
        await cell.setState({});
        cell.startReplay(10);
        await cell.reload();
        // Phiên mới tới trong lúc phát lại: lần tự làm mới đã hoãn phải lấy được nó.
        data.FPT = [...data.FPT!, ...sessions('2026-12-21', '2026-12-21', 100_500)];
        const kinds: string[] = [];
        cell.onStatus((s) => kinds.push(s.kind));

        await cell.setState({ chartType: 'heikinAshi' });
        expect(cell.isReplaying()).toBe(false);
        expect(kinds.filter((k) => k === 'loading')).toHaveLength(1);
        expect(cell.chart.barCount()).toBe(data.FPT.length);
        cell.destroy();
    });

    it('a symbol change during replay never re-attaches the old symbol', async () => {
        const cell = mount();
        await cell.setState({});
        cell.startReplay(10);
        const attach = vi.spyOn(cell.chart, 'setDataSource');
        await cell.setState({ symbol: 'HPG' });
        const symbols = attach.mock.calls.flatMap(([source, base]) =>
            source === null ? [] : [base?.instrumentId],
        );
        expect(symbols).toEqual(['HPG']);
        cell.destroy();
    });

    it('indexAtX reads the bar under a point, clamped to the bars there are', async () => {
        const cell = mount();
        await cell.setState({});
        const { x } = cell.chart.paneRect('main');
        const at = (i: number) => x + cell.chart.timeScale().indexToX(i);
        expect(cell.indexAtX(at(7) + 1)).toBe(7);
        expect(cell.indexAtX(-1e6)).toBe(0);
        expect(cell.indexAtX(1e6)).toBe(cell.chart.barCount() - 1);
        cell.destroy();
    });
});
