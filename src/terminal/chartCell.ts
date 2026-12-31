/**
 * Một ô biểu đồ: nến tải lùi từng trang (`merixBars.ts`), chỉ báo (`indicators/layer.ts`), dấu sự
 * kiện, và trạng thái tải để bên ngoài hiện thành chữ. Kiểu biến đổi nạp sẵn lịch sử rồi vẽ nến
 * biến đổi trên nến thật.
 */
import {
    createChart,
    themeStyles,
    type CrosshairPosition,
    type IChart,
    type NavigationResult,
} from '@merix/chart';
import { baseTimeframe, sessionTime } from '@merix/market';
import type { ChartEventDto } from '@core/api/types';
import { errorMessage, useTranslations, type Locale } from '@core/i18n';
import type { BarsRef } from './formula/protocol';
import {
    asMerix,
    createMerixDataSource,
    dailyHistory,
    forgetDailyHistory,
    BASIS_CHANGED,
    dayOf,
    fetchEvents,
    FIRST_PAGE_SESSIONS,
    PAGE_SIZE,
    sessionsPerBar,
    TRANSFORMED_BARS,
    type DailyHistory,
    type MerixBar,
} from './data/merixBars';
import {
    createIndicatorLayer,
    type IndicatorLayer,
    type IndicatorReading,
} from './indicators/layer';
import type {
    ChartDataType,
    ChartSettings,
    ChartSettingsDefaults,
    ChartSlot,
    ChartTypeParams,
    SlotScale,
} from './workspace/storage';
import { createFraming, type Keep } from './chartFraming';
import { createReplay, lastAtOrBefore, type DrawnShape } from './chartReplay';
import type { CompareLayer, CompareStatus } from './data/compare';
import { currentTheme, onTheme } from './theme';

type ViewKey = 'chartType' | 'chartTypeParams' | 'realPrices' | 'scale' | 'compare';
export type CellState = Pick<
    ChartSlot,
    'symbol' | 'timeframe' | 'seriesType' | 'range' | 'indicators' | ViewKey
>;
/** Trường xem có thể thiếu: trang mã không truyền, dùng mặc định của ô. */
export type CellInit = Omit<CellState, ViewKey> & Partial<Pick<CellState, ViewKey>>;
export type CellStatus =
    | { kind: 'loading' }
    // Ngày là của nến đầu và cuối đang có; `unit` là đơn vị giá của API; `symbol` và `priceBasis`
    // là của nến đang hiện, để hình vẽ gắn đúng mã, đúng giá.
    | {
          kind: 'ready';
          first: string;
          last: string;
          unit: 'VND' | 'POINT';
          symbol: string;
          priceBasis: string | null;
      }
    // `reason`: kiểu biến đổi có nến thật mà không vẽ được (hộp quá nhỏ, tham số không ra nến nào).
    | { kind: 'empty'; reason?: 'tooFine' | 'nothing' }
    | { kind: 'error'; message: string };
export interface CellReadout {
    bar: MerixBar | null;
    /**
     * Nến thật mà nến vẽ đại diện: nến thật cuối có `time <=` nến vẽ; dưới nến vẽ mới nhất là nến
     * thật cuối. Kiểu `regular` thì là chính `bar`.
     */
    real: MerixBar | null;
    prevClose: number | null;
    indicators: readonly IndicatorReading[];
    /** Theo thứ tự danh sách, trừ mục trùng mã của ô. */
    compare: readonly CompareReading[];
}
export interface CompareReading {
    readonly symbol: string;
    readonly color: string;
    /** null trước phiên đầu của mã so sánh hay khi lỗi. */
    readonly close: number | null;
    /** Phần trăm so với lúc bắt đầu khung nhìn. */
    readonly percent: number | null;
    readonly hidden: boolean;
    readonly error: boolean;
}
export interface ChartCell {
    readonly chart: IChart;
    readonly layer: IndicatorLayer;
    /** Khoảng nến đang vẽ, cho công thức do máy chủ tính; null khi chưa có nến. */
    barsRef(): BarsRef | null;
    setState(patch: Partial<CellState>): Promise<void>;
    /**
     * Tải lại khi giá đã được tính lại (`priceBasis` mới); mã so sánh đã hỏng cũng được hỏi lại.
     */
    reload(): Promise<void>;
    /** null = nến cuối. */
    readout(index: number | null): CellReadout;
    /** Chỉ số nến cuối có `time <= time`; -1 khi không có. Đường nóng: không chép mảng nến. */
    barIndexAt(time: number): number;
    onStatus(cb: (s: CellStatus) => void): () => void;
    /**
     * Gọi ngay rồi mỗi lần đổi. Cũng gọi sau mỗi lần vẽ lại đường (tối đa một lần mỗi khung hình),
     * vì phần trăm trong `readout` tính từ đầu khung nhìn.
     */
    onCompareStatus(cb: (s: ReadonlyMap<string, CompareStatus>) => void): () => void;
    onCrosshair(cb: (time: number | null, index: number | null) => void): () => void;
    /** Chữ thập ngón tay để lại (toạ độ khung biểu đồ); `null` khi bỏ ghim. */
    onCrosshairPin(cb: (at: CrosshairPosition | null) => void): () => void;
    onVisibleRange(cb: (range: { from: number; to: number }) => void): () => void;
    /** Thời gian hai nến mép; `null` khi chưa có nến. */
    visibleTimeRange(): { from: number; to: number } | null;
    /** Gọi ngay rồi mỗi lần đổi. */
    onView(cb: (view: { atRealtime: boolean; autoScaled: boolean }) => void): () => void;
    showLinkedCrosshair(time: number | null): void;
    setVisibleTimeRange(range: { from: number; to: number }): void;
    applySettings(settings: ChartSettings): void;
    /** Giá trị mà trường cài đặt bị bỏ quay về. */
    settingDefaults(): ChartSettingsDefaults;
    /**
     * Tới ngày (tải lùi nếu cần), rồi phát khung nhìn cho ô liên kết đúng một lần. Có `range` thì
     * đặt đúng khoảng ấy sau khi tới nơi, và chỉ khoảng ấy được phát.
     */
    goTo(time: number, range?: { from: number; to: number }): Promise<NavigationResult>;
    toLatest(): void;
    /** Khoảng mặc định ở nến mới nhất, thang giá tự khớp. */
    resetView(): void;
    toStart(): Promise<void>;
    /**
     * Chụp mảng nến đang vẽ, ngừng tải lùi, chỉ vẽ nến `0..index`. Ô chưa `ready` thì không làm gì;
     * đang phát lại thì như `replayTo`.
     */
    startReplay(index: number): void;
    /** `index` từ 0, kẹp trong mảng đã chụp. */
    replayTo(index: number): void;
    /** Vẽ lại đủ nến, gắn lại tải lùi, giữ khoảng nhìn theo chỉ số; nạp lại đã hoãn thì chạy. */
    stopReplay(): void;
    /** Khi đang phát lại, `reload` hoãn tới lúc thoát. */
    isReplaying(): boolean;
    /**
     * Số bước: phiên thật với kiểu không giữ thời gian (Renko, Kagi, P&F, Line Break), không thì
     * nến vẽ. Chỉ số của các hàm phát lại theo bước này.
     */
    replayTotal(): number;
    /** Thời gian của bước `index`; null khi không có. */
    replayTimeAt(index: number): number | null;
    /** Bước cuối có `time <= time`; -1 khi không có. */
    replayIndexAt(time: number): number;
    /** Bước dưới toạ độ màn hình `clientX`; -1 khi chưa có nến. */
    indexAtX(clientX: number): number;
    destroy(): void;
}

const EVENT_COLOR = '#f2b705';
/** Máy chủ thấy nến khác: tự tải lại nhiều nhất một lần trong khoảng này. */
const CHANGED_BARS_MS = 60_000;
const FIRST_FRAME = 'merix:first-chart-frame';
/** Số lẻ khi cài đặt để "Tự động". */
const DISPLAY_PRECISION = 2;
/** Trang mã không truyền thang giá. */
const DEFAULT_SCALE: SlotScale = { mode: 'linear', inverted: false, side: 'right' };

interface CellShape extends DrawnShape<MerixBar> {
    /** Nến vẽ giữ thời gian của nến thật: chỉ khi ấy mới đặt được dấu sự kiện. */
    readonly keepsTime: boolean;
}
/** Nến đang vẽ là nến thật. */
const PLAIN: CellShape = { real: null, keepsTime: true, drawnUpTo: null };
/** Phải khớp với tham số mà `transformBars` đọc. */
const SHAPE_PARAMS: Readonly<
    Record<Exclude<ChartDataType, 'regular'>, readonly (keyof ChartTypeParams)[]>
> = {
    heikinAshi: [],
    renko: ['renkoBox'],
    kagi: ['kagiReversal'],
    pointAndFigure: ['pnfBox', 'pnfReversal'],
    lineBreak: ['lineBreakLines'],
};
/**
 * Kiểu biến đổi và các tham số chính nó đọc; nến thường là ''. Đổi khoá thì dựng lại và thoát phát
 * lại; đổi tham số mà kiểu đang vẽ không đọc thì không.
 */
export const shapeKey = ({
    chartType,
    chartTypeParams,
}: Pick<CellInit, 'chartType' | 'chartTypeParams'>) =>
    chartType && chartType !== 'regular'
        ? JSON.stringify([chartType, ...SHAPE_PARAMS[chartType].map((k) => chartTypeParams?.[k])])
        : '';
/** Huỷ khi đổi mã hay gỡ ô không phải lỗi để báo. */
const isAbort = (error: unknown) =>
    (error as { name?: unknown } | null | undefined)?.name === 'AbortError';

export function mountChartCell(
    el: HTMLElement,
    opts: {
        state: CellInit;
        locale: Locale;
        /**
         * Truyền vào thay vì import: trang mã cũng dùng ô này mà không được kéo
         * `src/terminal/drawings/` vào gói.
         */
        drawingId?: () => string;
        groupId?: () => string;
        /**
         * Truyền `() => import(...)` thay vì đặt `import()` ở đây: nó sẽ kéo helper nạp trước của
         * Vite vào gói trang mã. Không có thì ô luôn vẽ nến thường.
         */
        chartTypes?: () => Promise<typeof import('./data/chartTypes')>;
        /** Truyền vào vì cùng lý do như `chartTypes`. */
        compare?: () => Promise<typeof import('./data/compare')>;
        /** Tên ngắn của khung trên tên mã mờ; thiếu thì ghi nguyên khung. */
        timeframeLabel?: (timeframe: ChartSlot['timeframe']) => string;
    },
): ChartCell {
    const t = useTranslations(opts.locale);
    let state: CellInit = opts.state;

    const chart = createChart(el, {
        theme: currentTheme(),
        locale: opts.locale === 'vi' ? 'vi-VN' : 'en-US',
        timeZone: 'Asia/Ho_Chi_Minh',
        autoSize: true,
        ...(opts.drawingId && { drawingId: opts.drawingId }),
        ...(opts.groupId && { groupId: opts.groupId }),
    });
    const series = chart.addCandlestickSeries();
    chart.setSeriesType(state.seriesType);
    const setDrawingContext = () =>
        chart
            .drawings()
            .setContext({ symbol: state.symbol, timeframe: baseTimeframe(state.timeframe) });
    setDrawingContext();

    let status: CellStatus = { kind: 'loading' };
    const statusListeners = new Set<(s: CellStatus) => void>();
    const emit = (next: CellStatus) => {
        status = next;
        for (const cb of statusListeners) cb(next);
    };
    const codeOf = (error: unknown) =>
        (error as { code?: string } | null | undefined)?.code ?? 'UNKNOWN';
    let history: DailyHistory = dailyHistory(state.symbol);
    const ready = () => {
        // Kiểu biến đổi: ngày của nến thật, vì viên Renko cuối có thể từ nhiều phiên trước.
        const bars = shape.real ?? chart.bars();
        if (bars.length === 0) return;
        emit({
            kind: 'ready',
            first: dayOf(bars[0]!.time),
            last: dayOf(bars[bars.length - 1]!.time),
            unit: history.unit ?? 'VND',
            symbol: history.symbol,
            priceBasis: history.priceBasis,
        });
    };

    // Đọc ngay sau `createChart`, để trường cài đặt bị bỏ quay về giá trị của engine.
    const defaults = {
        borderVisible: chart.candleStyle().borderVisible,
        lastPriceLine: chart.lastPriceLineVisible(),
        previousCloseLine: chart.previousCloseLineVisible(),
        rangeLabels: chart.rangeLabelsVisible(),
        indicatorValues: chart.indicatorValueLabels(),
        rightMargin: chart.rightMargin(),
        grid: chart.gridVisible(),
    };
    const colours = () => {
        const { candle, grid, crosshair } = themeStyles(chart.theme());
        const { upColor, downColor, wickUpColor, wickDownColor } = candle;
        return {
            upColor,
            downColor,
            wickUpColor,
            wickDownColor,
            gridColor: grid.color,
            crosshairColor: crosshair.color,
        };
    };
    // null tới lần `applySettings` đầu; trang mã không gọi.
    let settings: ChartSettings | null = null;
    // Engine coi mọi lần đặt màu lưới là "đã chọn" và thôi đổi theo chủ đề, nên chỉ đặt khi người
    // dùng đã chọn.
    let gridColorSet = false;
    const showWatermark = () =>
        chart.setWatermark({
            symbol: state.symbol,
            timeframe: opts.timeframeLabel?.(state.timeframe) ?? state.timeframe,
        });
    const applyScale = () => {
        const scale = state.scale ?? DEFAULT_SCALE;
        chart.setPriceScaleMode(scale.mode);
        chart.priceScale().setInverted(scale.inverted);
        chart.setPriceAxisPlacement(scale.side);
    };
    applyScale();

    /** Lượt nạp mà nến trên màn hình thuộc về: `state` và `history` đổi trước, nến mới tới sau. */
    let drawn: { history: DailyHistory; timeframe: ChartSlot['timeframe']; plain: boolean } | null =
        null;
    const barsRef = (): BarsRef | null => {
        const last = drawn?.history.bars().at(-1);
        if (!drawn || !last || chart.barCount() === 0) return null;
        const { history: source, timeframe, plain } = drawn;
        return {
            symbol: source.symbol,
            timeframe,
            lastSession: dayOf(last.time),
            priceBasis: source.priceBasis,
            plain,
        };
    };
    const layer = createIndicatorLayer(chart, barsRef);
    // Tải lại xong mà vẫn lệch thì để chú giải nói, tránh tải mãi.
    let changedAt = -Infinity;
    layer.onAsync(() => {
        if (!layer.valuesAt(0).some((each) => each.failure === 'barsChanged')) return;
        const now = Date.now();
        if (now - changedAt < CHANGED_BARS_MS) return;
        changedAt = now;
        void reloadBars();
    });
    /** Tìm nhị phân qua `barAt`: nến xếp theo thời gian. */
    const barIndexAt = (time: number): number =>
        lastAtOrBefore(chart.barCount(), (i) => chart.barAt(i)!.time, time);

    let dead = false;
    let shape = PLAIN;
    /** Gắn (lại) nguồn tải lùi của lượt nạp gần nhất; null khi lượt ấy chưa có nến. */
    let resume: (() => void) | null = null;
    /** Đổi mỗi khi một lượt nạp mới bắt đầu: lượt cũ thấy số khác thì dừng. */
    let ticket = 0;
    const view = createFraming(chart, {
        barIndexAt,
        isReplaying: () => replay.isOn(),
        loadId: () => ticket,
    });
    const replay = createReplay(chart, series, {
        shape: () => shape,
        barIndexAt,
        silently: (run) => view.silently(run),
        showReal: () => showReal(),
        forgetIndicators: () => layer.forget(),
        cutCompare: (last) => compare?.cutAfter(last),
    });
    let events: ChartEventDto[] = [];
    // Sự kiện nằm trên nến cuối có `time <= ngày sự kiện`, đúng với mọi khung. Trước nến đầu hay
    // sau phiên cuối thì giữ nguyên ngày: engine bỏ mốc ngoài dải nến.
    const showEvents = () => {
        if (!shape.keepsTime) return chart.setEvents([]);
        const lastSession = history.bars().at(-1)?.time ?? -Infinity;
        // Đang phát lại: sự kiện từ nến kế sau con trỏ là tương lai, không hiện.
        const next = replay.nextTime();
        chart.setEvents(
            (settings?.events === false ? [] : events).flatMap((each) => {
                const day = sessionTime(each.exDate);
                if (day >= next) return [];
                const at = day > lastSession ? -1 : barIndexAt(day);
                return {
                    time: at < 0 ? day : chart.barAt(at)!.time,
                    label: t(`chart.event.${each.code}`),
                    color: EVENT_COLOR,
                };
            }),
        );
    };
    const loadEvents = () => {
        const symbol = state.symbol;
        events = [];
        fetchEvents(symbol)
            .then((items) => {
                if (dead || state.symbol !== symbol) return;
                events = items;
                showEvents();
            })
            // Dấu sự kiện là phần phụ: thiếu thì biểu đồ vẫn đủ.
            .catch((error: unknown) => console.warn(`Chart events ${symbol}:`, error));
    };

    // Thay dữ liệu hay nối trang cũ thì chỉ số nến đổi: tính lại chỉ báo, đặt lại dấu sự kiện.
    const offData = chart.subscribeDataChange(() => {
        layer.recompute();
        showEvents();
        if (status.kind === 'ready') ready();
    });
    // Engine ngừng tải lùi sau một trang hỏng tới khi được bảo thử lại: lần bấm hay cuộn kế tiếp là
    // lời bảo ấy.
    let historyFailed = false;
    const offHistory = chart.subscribeHistoryState((h) => {
        const error = h.error && !isAbort(h.error) ? h.error : null;
        // Trang cũ hơn theo giá đã tính lại: không phải lỗi, tải lại để mọi nến và hình vẽ theo một
        // basis.
        if (error && codeOf(error) === BASIS_CHANGED) {
            historyFailed = false;
            void reloadBars();
            return;
        }
        if (error) emit({ kind: 'error', message: errorMessage(t, { code: codeOf(error) }) });
        else if (historyFailed) ready();
        historyFailed = error !== null;
    });
    const retry = (event: Event) => {
        if (chart.historyState()?.error) chart.retryHistory();
        // Mã so sánh hỏng chỉ hỏi lại khi bấm, không khi cuộn (phát liên tục).
        if (event.type === 'pointerdown') compare?.retry();
    };
    const listening = new AbortController();
    el.addEventListener('pointerdown', retry, { signal: listening.signal });
    el.addEventListener('wheel', retry, { signal: listening.signal, passive: true });
    const offTheme = onTheme((theme) => chart.setTheme(theme));
    layer.set(state.indicators);
    loadEvents();

    // Nạp lần đầu ô có mã so sánh.
    let compare: CompareLayer | null = null;
    let compareLoading = false;
    let compareStatus: ReadonlyMap<string, CompareStatus> = new Map();
    const compareListeners = new Set<(s: ReadonlyMap<string, CompareStatus>) => void>();
    const syncCompare = () => {
        const list = state.compare ?? [];
        if (compare) return compare.set(list, state.symbol, state.timeframe);
        if (list.length === 0 || !opts.compare || compareLoading) return;
        compareLoading = true;
        opts.compare().then(
            (mod) => {
                if (dead) return;
                compare = mod.createCompareLayer(chart, (s) => {
                    compareStatus = s;
                    for (const cb of compareListeners) cb(s);
                });
                // Thêm mã so sánh giữa lúc phát lại: cắt ngay theo con trỏ.
                if (replay.isOn()) compare.cutAfter(chart.barCount() - 1);
                syncCompare();
            },
            // Chunk không tải được: lần đổi danh sách sau thử lại.
            (error: unknown) => {
                compareLoading = false;
                console.warn('Compare chunk:', error);
            },
        );
    };
    syncCompare();

    let controller: AbortController | null = null;
    /**
     * Hình vẽ, nhãn giá thực và đường đóng cửa trước đọc nến thật dưới nến vẽ. Kiểu `regular` thì
     * trả về nến vẽ.
     */
    const showReal = () => {
        const shown = realShown();
        chart.setSourceBars(shown);
        // Đã `applySettings` thì in theo số lẻ đã chọn; trang mã giữ đủ chữ số của giá.
        chart.setExactPrices(settings === null && shape.real === null);
        const last = shown?.at(-1);
        chart.setRealPrice(
            last && state.realPrices !== false ? { open: last.open, close: last.close } : null,
        );
        chart.setPreviousClose(shown?.at(-2)?.close ?? null);
    };
    /** Đang phát lại thì cắt ở con trỏ, để nhãn giá thực không lộ giá sau đó. */
    const realShown = (): readonly MerixBar[] | null => {
        const shown = replay.shown();
        return shown === null ? shape.real : (shape.real?.slice(0, shown) ?? null);
    };
    /**
     * Tải trang đầu bằng một nguồn mới, rồi cho engine tải lùi tiếp. `keep`: nạp lại đủ số nến đang
     * có và giữ khung đang xem thay vì đặt theo mốc.
     */
    async function loadBars(clear: boolean, keep: Keep | null): Promise<void> {
        const mine = ++ticket;
        const previous = controller;
        const current = new AbortController();
        controller = current;
        chart.setDataSource(null);
        resume = null;
        if (clear) {
            // Nến của mã cũ không được đứng dưới tên mã mới trong lúc chờ.
            series.setData([]);
            // Khoảng giá đặt tay là của mã cũ: giữ lại thì nến mã mới nằm ngoài khung.
            for (const { id } of chart.panes()) chart.setAutoScale(id, true);
        }
        historyFailed = false;
        emit({ kind: 'loading' });
        const { symbol } = state;
        const { timeframe } = state;
        const perBar = sessionsPerBar(timeframe);
        const base = { instrumentId: symbol, timeframe };
        history = dailyHistory(symbol);
        // Nguồn xin thêm một nến cho nhóm cũ nhất bị bỏ: trừ nến ấy để lượt đầu không quá
        // `FIRST_PAGE_SESSIONS` phiên. Khung rất dài có nến dài hơn cả trang đầu: vẫn xin ít nhất
        // một nến.
        const count = Math.max(1, Math.floor(FIRST_PAGE_SESSIONS / perBar) - 1);
        // Kiểu biến đổi cần cả tham số và bộ nạp `chartTypes`; trang mã không có nên luôn là nến
        // thường.
        const { chartType = 'regular', chartTypeParams } = state;
        const daily = history;
        // Kiểu biến đổi nạp đủ lịch sử một lần nên không có nguồn tải lùi.
        let source: ReturnType<typeof createMerixDataSource> | null = null;
        const first =
            chartType !== 'regular' && chartTypeParams && opts.chartTypes
                ? // Chunk và lịch sử nạp song song; huỷ thì rơi vào nhánh `isAbort` bên dưới.
                  Promise.all([
                      opts.chartTypes(),
                      daily.ensure(Infinity, TRANSFORMED_BARS * perBar, current.signal),
                  ]).then(([mod]) => mod.shapeHistory(daily, timeframe, chartType, chartTypeParams))
                : (source = createMerixDataSource(daily, timeframe, current.signal))
                      .loadHistory({
                          ...base,
                          to: Infinity,
                          count: keep ? Math.max(keep.count, count) : count,
                      })
                      .then((bars) => ({
                          bars,
                          real: null,
                          keepsTime: true,
                          drawnUpTo: null,
                          reason: undefined,
                      }));
        // Huỷ lượt cũ sau khi lượt mới đã xếp hàng: cùng mã thì lượt mới chờ chung trang đang bay
        // nên trang ấy không bị huỷ; khác mã thì lượt cũ hết người chờ và bị huỷ.
        previous?.abort();
        let loaded: Awaited<typeof first>;
        try {
            loaded = await first;
            if (mine !== ticket) return;
            // Trước `setData`: lần đổi dữ liệu đặt lại dấu sự kiện theo `keepsTime` mới.
            shape = {
                real: loaded.real,
                keepsTime: loaded.keepsTime,
                drawnUpTo: loaded.drawnUpTo,
            };
            showReal();
            // `keep` là tải lại cùng mã, khung và kiểu nến: đường đang vẽ ở lại tới khi có kết quả
            // mới.
            if (!keep) layer.forget();
            drawn = { history: daily, timeframe, plain: source !== null };
            // Engine ném lỗi với nến hỏng: phải báo, không để trạng thái "đang tải" treo mãi.
            series.setData(loaded.bars);
        } catch (error) {
            if (mine !== ticket || isAbort(error)) return;
            if (codeOf(error) === BASIS_CHANGED) {
                void reloadBars(keep);
                return;
            }
            // Không để nhãn giá thực và đường đóng cửa trước của lần nạp cũ đứng lại.
            shape = PLAIN;
            showReal();
            series.setData([]);
            // Mã không có trên API nến (404) cũng là "chưa có dữ liệu giá".
            const code = codeOf(error);
            emit(
                code === 'NOT_FOUND'
                    ? { kind: 'empty' }
                    : { kind: 'error', message: errorMessage(t, { code }) },
            );
            return;
        }
        if (chart.bars().length === 0) {
            // Biểu đồ rỗng: không giữ giá thực, đóng cửa trước.
            shape = PLAIN;
            showReal();
            emit({ kind: 'empty', reason: loaded.reason });
            return;
        }
        // Mốc cho phép đo khung đầu tiên, một lần mỗi trang dù có tám ô.
        requestAnimationFrame(() => {
            if (performance.getEntriesByName(FIRST_FRAME).length === 0)
                performance.mark(FIRST_FRAME);
        });
        const pageSize = Math.ceil(PAGE_SIZE / perBar);
        // Có trước `ready`: phát lại có thể bắt đầu trong lúc báo `ready`, và lúc thoát phải gắn
        // lại nguồn này thay vì tải lại lịch sử.
        resume = source ? () => chart.setDataSource(source, base, pageSize) : () => {};
        ready();
        // Người nghe `ready` có thể vừa bắt đầu phát lại: lượt này dừng ở đây.
        if (mine !== ticket) return;
        const attach = () => resume?.();
        if (keep) {
            // Cùng mã, cùng khung, đủ số nến cũ: canh theo nến mới nhất.
            const shift = chart.barCount() - keep.count;
            chart
                .timeScale()
                .setVisibleLogicalRange({ from: keep.from + shift, to: keep.to + shift });
            if (source) attach();
            return;
        }
        if (!source) return view.frame(state.range);
        // Đặt khung trước khi gắn nguồn: `setData` vừa phủ cả trang đầu lên khung, gắn nguồn lúc ấy
        // thì engine thấy khung chạm mép trái và xin ngay trang kế.
        await view.frame(state.range);
        if (mine !== ticket) return;
        attach();
        await view.framePaging(state.range);
    }
    const load = async (clear: boolean, keep: Keep | null = null) => {
        view.loadStarted();
        const done = loadBars(clear, keep);
        const mine = ticket;
        try {
            await done;
        } finally {
            if (mine === ticket) view.loadEnded();
        }
    };
    let loading = load(false);
    /** Bỏ lịch sử ngày đang dùng (ô khác cùng mã đã bỏ thì thôi) và tải lại từ trang đầu. */
    function reloadBars(keep = view.userView()): Promise<void> {
        if (replay.deferReload()) return Promise.resolve();
        forgetDailyHistory(history);
        loading = load(false, keep);
        return loading;
    }

    /** `reattach = false`: người gọi tự nạp lại ngay, không gắn lại nguồn cũ. */
    function stopReplay(reattach = true): void {
        const stopped = replay.stop();
        if (!stopped) return;
        if (reattach) {
            if (stopped.reload) void reloadBars();
            else resume?.();
            // Lần nạp đã hoãn nhập vào lượt của người gọi: chỉ cần bỏ lịch sử ngày cũ.
        } else if (stopped.reload) forgetDailyHistory(history);
    }

    return {
        chart,
        layer,
        barsRef,
        async setState(patch) {
            const before = state;
            state = { ...state, ...patch };
            const reloads =
                state.symbol !== before.symbol ||
                state.timeframe !== before.timeframe ||
                shapeKey(state) !== shapeKey(before);
            // Lượt nạp lại nằm ngay dưới đây: không gắn lại nguồn cũ.
            if (reloads) stopReplay(false);
            if (state.seriesType !== before.seriesType) chart.setSeriesType(state.seriesType);
            // Gọi trước `await` để chú giải đọc ngay dòng mới.
            if (patch.indicators) layer.set(state.indicators);
            if (patch.scale) applyScale();
            const newSymbol = state.symbol !== before.symbol;
            if (patch.compare || newSymbol || state.timeframe !== before.timeframe) syncCompare();
            if (newSymbol) loadEvents();
            if (settings && (newSymbol || state.timeframe !== before.timeframe)) showWatermark();
            if (newSymbol || state.timeframe !== before.timeframe) {
                setDrawingContext();
                loading = load(newSymbol);
                return loading;
            }
            if (patch.range !== undefined) view.presetChosen();
            // Dựng lại, khung nhìn về mặc định của mốc.
            if (shapeKey(state) !== shapeKey(before)) {
                loading = load(false);
                return loading;
            }
            if (state.realPrices !== before.realPrices) showReal();
            await loading;
            // Bấm lại mốc đang chọn vẫn đặt lại khung.
            if (patch.range !== undefined) await view.frame(state.range);
        },
        reload: () => {
            compare?.retry();
            return reloadBars();
        },
        readout(index) {
            // Đường nóng khi rê chuột: đọc từng nến, không chép cả mảng như `bars()`.
            const count = chart.barCount();
            // Đang nạp mã chính: dòng so sánh vẫn còn, không có số.
            if (count === 0)
                return {
                    bar: null,
                    real: null,
                    prevClose: null,
                    indicators: [],
                    compare: compare?.readout(-1) ?? [],
                };
            const i =
                index === null ? count - 1 : Math.min(Math.max(Math.round(index), 0), count - 1);
            const bar = asMerix(chart.barAt(i)!);
            const rows = compare?.readout(i) ?? [];
            const source = shape.real;
            if (source === null)
                return {
                    bar,
                    real: bar,
                    prevClose: chart.barAt(i - 1)?.close ?? null,
                    indicators: layer.valuesAt(i),
                    compare: rows,
                };
            // Dưới nến vẽ mới nhất là nến thật cuối; đang phát lại thì là phiên ở con trỏ.
            const at =
                i < count - 1
                    ? lastAtOrBefore(source.length, (j) => source[j]!.time, bar.time)
                    : (replay.shown() ?? source.length) - 1;
            return {
                bar,
                real: source[at] ?? null,
                prevClose: source[at - 1]?.close ?? null,
                indicators: layer.valuesAt(i),
                compare: rows,
            };
        },
        onStatus(cb) {
            statusListeners.add(cb);
            cb(status);
            return () => void statusListeners.delete(cb);
        },
        onCompareStatus(cb) {
            compareListeners.add(cb);
            cb(compareStatus);
            return () => void compareListeners.delete(cb);
        },
        onCrosshair(cb) {
            return chart.subscribeCrosshairMove((p) => cb(p?.time ?? null, p?.index ?? null));
        },
        onCrosshairPin(cb) {
            return chart.subscribeCrosshairPin(cb);
        },
        visibleTimeRange: view.timeRange,
        onVisibleRange: view.onVisibleRange,
        onView(cb) {
            let seen = '';
            const tell = () => {
                // Chỉ khi một trong hai đổi: thang giá báo mỗi lần tự khớp khi kéo.
                const atRealtime = chart.barCount() === 0 || chart.isAtRealtime();
                const autoScaled = chart.priceScale().isAutoScaled();
                const now = `${atRealtime}:${autoScaled}`;
                if (now === seen) return;
                seen = now;
                cb({ atRealtime, autoScaled });
            };
            const offs = [chart.timeScale().onChange(tell), chart.priceScale().onChange(tell)];
            tell();
            return () => offs.forEach((off) => off());
        },
        applySettings(next) {
            settings = next;
            const d = { ...defaults, ...colours() };
            chart.setCandleStyle({
                upColor: next.upColor ?? d.upColor,
                downColor: next.downColor ?? d.downColor,
                wickUpColor: next.wickUpColor ?? d.wickUpColor,
                wickDownColor: next.wickDownColor ?? d.wickDownColor,
                borderVisible: next.borderVisible ?? d.borderVisible,
            });
            chart.setPricePrecision(next.precision ?? DISPLAY_PRECISION);
            chart.setExactPrices(false);
            chart.setLastPriceLine(next.lastPriceLine ?? d.lastPriceLine);
            chart.setPreviousCloseLine(next.previousCloseLine ?? d.previousCloseLine);
            chart.setRangeLabels(next.highLowLabels ?? d.rangeLabels);
            chart.setIndicatorValueLabels(next.indicatorValues ?? d.indicatorValues);
            chart.setRightMargin(next.rightMargin ?? d.rightMargin);
            chart.setGridVisible({
                horizontal: next.gridHorizontal ?? d.grid.horizontal,
                vertical: next.gridVertical ?? d.grid.vertical,
            });
            if (next.gridColor !== undefined || gridColorSet)
                chart.setGridStyle({ color: next.gridColor ?? d.gridColor });
            gridColorSet = next.gridColor !== undefined;
            chart.setCrosshairStyle({ color: next.crosshairColor ?? d.crosshairColor });
            chart.setWatermarkVisible(next.watermark ?? false);
            showWatermark();
            showEvents();
        },
        settingDefaults: () => ({
            ...colours(),
            borderVisible: defaults.borderVisible,
            lastPriceLine: defaults.lastPriceLine,
            previousCloseLine: defaults.previousCloseLine,
            highLowLabels: defaults.rangeLabels,
            indicatorValues: defaults.indicatorValues,
            rightMargin: defaults.rightMargin,
            gridHorizontal: defaults.grid.horizontal,
            gridVertical: defaults.grid.vertical,
            watermark: false,
            events: true,
        }),
        goTo: (time, range) => view.goTo(time, range, loading),
        toLatest: view.toLatest,
        resetView: view.resetView,
        toStart: view.toStart,
        startReplay(index) {
            if (replay.isOn()) return replay.to(index);
            if (status.kind !== 'ready' || !Number.isFinite(index)) return;
            // Lượt nạp còn chạy dừng ở đây; thoát thì gắn lại nguồn của lượt ấy.
            if (view.abandonLoad()) ticket++;
            replay.start(index);
        },
        replayTo: replay.to,
        stopReplay: () => stopReplay(),
        isReplaying: replay.isOn,
        replayTotal: replay.total,
        replayTimeAt: replay.timeAt,
        replayIndexAt: replay.indexAt,
        indexAtX(clientX) {
            const count = chart.barCount();
            if (count === 0) return -1;
            const x = clientX - el.getBoundingClientRect().left - chart.paneRect('main').x;
            const i = Math.round(chart.timeScale().xToIndex(x));
            const at = Number.isFinite(i) ? Math.min(Math.max(i, 0), count - 1) : count - 1;
            // Kiểu phát lại theo phiên: phiên thật cuối không sau nến vẽ dưới con trỏ.
            return Math.max(0, replay.indexAt(chart.barAt(at)!.time));
        },
        showLinkedCrosshair(time) {
            chart.setLinkedCrosshair(time);
        },
        barIndexAt,
        setVisibleTimeRange: view.showTimeRange,
        destroy() {
            dead = true;
            ticket++;
            controller?.abort();
            statusListeners.clear();
            compareListeners.clear();
            compare?.dispose();
            view.dispose();
            offData();
            offHistory();
            offTheme();
            listening.abort();
            layer.dispose();
            chart.setDataSource(null);
            chart.destroy();
        },
    };
}
