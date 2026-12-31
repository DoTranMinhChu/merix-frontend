/**
 * Một ô biểu đồ, dùng chung cho trang mã (`/asset/[symbol]`) và trang lọc mã (`/scan`):
 * engine `@merix/chart`, nến tải lùi từng trang từ lịch sử ngày dùng chung (`merixBars.ts`), chỉ
 * báo (lớp `indicators/layer.ts`), dấu sự kiện doanh nghiệp, và trạng thái tải để bên ngoài hiện
 * thành chữ. Kiểu biến đổi (Heikin Ashi, Renko…) nạp sẵn lịch sử rồi vẽ nến biến đổi trên nến thật.
 * Mã so sánh vẽ bằng lớp nạp chậm `data/compare.ts` (chỉ terminal truyền bộ nạp).
 */
import {
    createChart,
    themeStyles,
    type Bar,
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
import type { CompareLayer, CompareStatus } from './data/compare';
import { currentTheme, onTheme } from './theme';

type ViewKey = 'chartType' | 'chartTypeParams' | 'realPrices' | 'scale' | 'compare';
export type CellState = Pick<
    ChartSlot,
    'symbol' | 'timeframe' | 'seriesType' | 'range' | 'indicators' | ViewKey
>;
/** Trạng thái lúc gắn: trang mã không có các trường xem của terminal, thiếu là mặc định của ô. */
export type CellInit = Omit<CellState, ViewKey> & Partial<Pick<CellState, ViewKey>>;
export type CellStatus =
    | { kind: 'loading' }
    // YYYY-MM-DD của nến đầu và cuối đang có; `unit` là đơn vị giá của API (đồng hay điểm);
    // `symbol` và `priceBasis` là của nến đang hiện, để tài liệu hình vẽ gắn đúng mã, đúng giá.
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
     * Nến thật mà nến vẽ đại diện: nến thật cuối có `time <=` nến vẽ; nến vẽ mới nhất là nến thật
     * cuối (thị trường hôm nay, như BI). Kiểu `regular` thì là chính `bar`.
     */
    real: MerixBar | null;
    /** Giá đóng cửa của nến thật liền trước `real`. */
    prevClose: number | null;
    /** Theo thứ tự danh sách chỉ báo của ô. */
    indicators: readonly IndicatorReading[];
    /** Mỗi mã so sánh được vẽ (trừ mục trùng mã của ô), theo thứ tự danh sách. */
    compare: readonly CompareReading[];
}
export interface CompareReading {
    readonly symbol: string;
    readonly color: string;
    /** Giá đóng cửa của chính mã so sánh ở nến đang đọc; null trước phiên đầu của nó hay khi lỗi. */
    readonly close: number | null;
    /** Phần trăm so với lúc bắt đầu khung nhìn. */
    readonly percent: number | null;
    readonly hidden: boolean;
    readonly error: boolean;
}
export interface ChartCell {
    readonly chart: IChart;
    readonly layer: IndicatorLayer;
    /** Nến đang vẽ là khoảng nào, cho công thức do máy chủ tính; null khi chưa có nến. */
    barsRef(): BarsRef | null;
    setState(patch: Partial<CellState>): Promise<void>;
    /**
     * Tải lại nến của mã hiện tại từ API (giá đã được tính lại, `priceBasis` mới); mã so sánh đã hỏng
     * cũng được hỏi lại.
     */
    reload(): Promise<void>;
    /** null = nến cuối. */
    readout(index: number | null): CellReadout;
    /** Chỉ số nến cuối có `time <= time`; -1 khi không có. Không chép mảng nến (đường nóng). */
    barIndexAt(time: number): number;
    onStatus(cb: (s: CellStatus) => void): () => void;
    /**
     * Gọi ngay rồi mỗi lần đổi: trạng thái tải của từng mã so sánh. Cũng gọi sau mỗi lần vẽ lại đường
     * (tối đa một lần mỗi khung hình), vì phần trăm trong `readout` tính từ đầu khung nhìn.
     */
    onCompareStatus(cb: (s: ReadonlyMap<string, CompareStatus>) => void): () => void;
    onCrosshair(cb: (time: number | null, index: number | null) => void): () => void;
    /** Chữ thập ngón tay để lại (toạ độ khung biểu đồ); `null` khi bỏ ghim. */
    onCrosshairPin(cb: (at: CrosshairPosition | null) => void): () => void;
    onVisibleRange(cb: (range: { from: number; to: number }) => void): () => void;
    /** Thời gian hai nến mép đang hiện; `null` khi chưa có nến. */
    visibleTimeRange(): { from: number; to: number } | null;
    /** Gọi ngay rồi mỗi lần đổi: nến mới nhất có ở mép phải không, thang giá có đang tự khớp không. */
    onView(cb: (view: { atRealtime: boolean; autoScaled: boolean }) => void): () => void;
    showLinkedCrosshair(time: number | null): void;
    setVisibleTimeRange(range: { from: number; to: number }): void;
    /** Cài đặt biểu đồ của trang; trường thiếu về giá trị engine có lúc ô vừa tạo. */
    applySettings(settings: ChartSettings): void;
    /** Giá trị mà trường cài đặt bị bỏ quay về, cho hộp cài đặt biểu đồ. */
    settingDefaults(): ChartSettingsDefaults;
    /**
     * Tới ngày (tải lùi nếu cần), rồi phát khung nhìn cho ô liên kết đúng một lần. Có `range` thì
     * tới nơi xong đặt đúng khoảng ấy, và chỉ khoảng ấy được phát.
     */
    goTo(time: number, range?: { from: number; to: number }): Promise<NavigationResult>;
    toLatest(): void;
    /** "Đặt lại khung nhìn": khoảng mặc định ở nến mới nhất, thang giá tự khớp. */
    resetView(): void;
    toStart(): Promise<void>;
    /**
     * Phát lại tới nến `index` (chỉ số từ 0): chụp mảng nến đang vẽ, ngừng tải lùi, chỉ vẽ nến
     * `0..index`. Ô chưa `ready` thì không làm gì; đang phát lại thì như `replayTo`.
     */
    startReplay(index: number): void;
    /** Con trỏ phát lại tới nến `index` (chỉ số từ 0, kẹp trong mảng đã chụp). */
    replayTo(index: number): void;
    /** Vẽ lại đủ nến, gắn lại tải lùi, giữ khoảng nhìn theo chỉ số; nạp lại đã hoãn thì chạy. */
    stopReplay(): void;
    /** Đang phát lại: `reload` hoãn tới khi thoát. */
    isReplaying(): boolean;
    /**
     * Số bước phát lại: phiên thật với kiểu không giữ thời gian (Renko, Kagi, P&F, Line Break),
     * không thì nến vẽ (đã chụp khi đang phát lại). Chỉ số của các hàm phát lại theo bước này.
     */
    replayTotal(): number;
    /** Thời gian của bước `index`; null khi không có. */
    replayTimeAt(index: number): number | null;
    /** Bước cuối có `time <= time`; -1 khi không có. */
    replayIndexAt(time: number): number;
    /** Bước dưới toạ độ màn hình `clientX` (phiên cuối không sau nến vẽ ấy); -1 khi chưa có nến. */
    indexAtX(clientX: number): number;
    destroy(): void;
}

/** Khung người dùng đang xem (chỉ số nến logic) và số nến lúc ấy, để nạp lại giữ nguyên. */
interface Keep {
    count: number;
    from: number;
    to: number;
}

/** Màu tham chiếu của MERIX, cho dấu sự kiện. */
const EVENT_COLOR = '#f2b705';
/** Máy chủ thấy nến khác: tự tải lại nhiều nhất một lần trong khoảng này. */
const CHANGED_BARS_MS = 60_000;
const FIRST_FRAME = 'merix:first-chart-frame';
/** Số lẻ "Tự động" của terminal: như mọi chỗ khác của trang (giá hiển thị hai số lẻ). */
const DISPLAY_PRECISION = 2;
/** Trang mã không truyền thang giá. */
const DEFAULT_SCALE: SlotScale = { mode: 'linear', inverted: false, side: 'right' };

type TimeRange = { from: number; to: number };
/** Các lần đổi khung trong lúc lượt đặt khung thứ hai chờ engine tải trang (theo thời gian nến). */
interface Flight {
    moves: number;
    before: TimeRange | null;
    last: TimeRange | null;
}
/** Tham số mà từng kiểu biến đổi đọc (`transformBars`). */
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
 * Kiểu biến đổi và các tham số chính nó đọc; nến thường (hay thiếu kiểu) là ''. Đổi khoá thì dựng
 * lại và thoát phát lại (`ChartCell.tsx` cũng theo khoá này); đổi tham số mà kiểu đang vẽ không đọc
 * (mẫu, liên kết mang hộp Renko lên biểu đồ Kagi) thì không.
 */
export const shapeKey = ({
    chartType,
    chartTypeParams,
}: Pick<CellInit, 'chartType' | 'chartTypeParams'>) =>
    chartType && chartType !== 'regular'
        ? JSON.stringify([chartType, ...SHAPE_PARAMS[chartType].map((k) => chartTypeParams?.[k])])
        : '';
/** Chỉ số cuối có `timeAt(i) <= time` trong dãy tăng dần (tìm nhị phân); -1 khi không có. */
function lastAtOrBefore(count: number, timeAt: (i: number) => number, time: number): number {
    let found = -1;
    for (let lo = 0, hi = count - 1; lo <= hi;) {
        const mid = (lo + hi) >> 1;
        if (timeAt(mid) <= time) {
            found = mid;
            lo = mid + 1;
        } else hi = mid - 1;
    }
    return found;
}

/** Huỷ khi đổi mã hay gỡ ô là việc của chính ô, không phải lỗi để báo. */
const isAbort = (error: unknown) =>
    (error as { name?: unknown } | null | undefined)?.name === 'AbortError';

export function mountChartCell(
    el: HTMLElement,
    opts: {
        state: CellInit;
        locale: Locale;
        /**
         * Mã hình và mã nhóm mới (`drawings/ids.ts`). Terminal truyền vào thay vì file này import:
         * trang mã cũng dùng ô này mà không được kéo `src/terminal/drawings/` vào gói.
         */
        drawingId?: () => string;
        groupId?: () => string;
        /**
         * Nạp `data/chartTypes.ts` cho kiểu biến đổi. Terminal truyền `() => import(...)`: `import()`
         * nằm ở đây sẽ kéo helper nạp trước của Vite (~0,7 kB) vào gói trang mã, nơi không có kiểu
         * biến đổi. Không có thì ô luôn vẽ nến thường.
         */
        chartTypes?: () => Promise<typeof import('./data/chartTypes')>;
        /** Nạp `data/compare.ts` khi ô có mã so sánh, cùng lý do như `chartTypes`. */
        compare?: () => Promise<typeof import('./data/compare')>;
        /** Tên ngắn của khung trên tên mã mờ, như thanh trên (`6Th`); thiếu thì ghi nguyên khung. */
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
        // Kiểu biến đổi: ngày của nến thật (viên Renko cuối có thể từ nhiều phiên trước).
        const bars = real ?? chart.bars();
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

    // Mặc định của ô: giá trị engine ngay sau `createChart`, để trường cài đặt bị bỏ quay về đó.
    const defaults = {
        borderVisible: chart.candleStyle().borderVisible,
        lastPriceLine: chart.lastPriceLineVisible(),
        previousCloseLine: chart.previousCloseLineVisible(),
        rangeLabels: chart.rangeLabelsVisible(),
        indicatorValues: chart.indicatorValueLabels(),
        rightMargin: chart.rightMargin(),
        grid: chart.gridVisible(),
    };
    /** Màu mặc định của ô, theo nền đang mở. */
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
    // null tới lần `applySettings` đầu: trang mã không gọi, nên không có tên mã mờ như trước.
    let settings: ChartSettings | null = null;
    // Màu lưới chỉ đặt khi người dùng chọn (hay trả về sau khi đã chọn): engine coi mọi lần đặt
    // màu là "đã chọn", và thôi cho lưới theo chủ đề.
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
    // Tải lại xong mà vẫn lệch thì để chú giải nói, kẻo tải mãi.
    let changedAt = -Infinity;
    layer.onAsync(() => {
        if (!layer.valuesAt(0).some((each) => each.failure === 'barsChanged')) return;
        const now = Date.now();
        if (now - changedAt < CHANGED_BARS_MS) return;
        changedAt = now;
        void reloadBars();
    });
    /** Nến cuối có `time <= time` (nến xếp theo thời gian): tìm nhị phân qua `barAt`. */
    const barIndexAt = (time: number): number =>
        lastAtOrBefore(chart.barCount(), (i) => chart.barAt(i)!.time, time);

    let dead = false;
    /** Mảng nến chụp lúc bắt đầu phát lại; null khi không phát lại. */
    let captured: readonly Bar[] | null = null;
    /** Có lần nạp lại xin trong lúc phát lại (tự làm mới, đổi basis): chạy một lần khi thoát. */
    let deferred = false;
    /** Số bước đang hiện khi phát lại (xem `replayUnits`). */
    let cursor = 0;
    /** Nến vẽ khi chỉ biết `count` phiên thật đầu (`shapeHistory`); null: phát lại cắt nến vẽ. */
    let drawnUpTo: ((count: number) => Bar[]) | null = null;
    /** Gắn (lại) nguồn tải lùi của lượt nạp gần nhất; null khi lượt ấy chưa có nến. */
    let resume: (() => void) | null = null;
    let events: ChartEventDto[] = [];
    /** Nến thật đã gộp theo khung dưới một kiểu biến đổi; null với kiểu `regular`. */
    let real: readonly MerixBar[] | null = null;
    /** Nến vẽ giữ thời gian của nến thật (`KEEPS_TIME`): chỉ khi ấy mới đặt được dấu sự kiện. */
    let keepsTime = true;
    // Sự kiện nằm trên nến cuối có `time <= ngày sự kiện`, đúng với mọi khung. Trước nến đầu (trang
    // cũ chưa tải) hay sau phiên cuối (chưa tới ngày) thì giữ nguyên ngày: engine bỏ mốc ngoài dải nến.
    const showEvents = () => {
        if (!keepsTime) return chart.setEvents([]);
        const lastSession = history.bars().at(-1)?.time ?? -Infinity;
        // Đang phát lại: sự kiện từ nến kế sau con trỏ trở đi là tương lai, không hiện.
        const next = (captured && replayUnits()?.[cursor]?.time) ?? Infinity;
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
            // Dấu sự kiện là phần phụ: thiếu thì biểu đồ vẫn đủ, chỉ ghi lại cho người phát triển.
            .catch((error: unknown) => console.warn(`Chart events ${symbol}:`, error));
    };

    // Mỗi lần thay dữ liệu hay nối trang cũ, chỉ số nến đổi: tính lại chỉ báo, đặt lại dấu sự kiện.
    const offData = chart.subscribeDataChange(() => {
        layer.recompute();
        showEvents();
        if (status.kind === 'ready') ready();
    });
    // Engine ngừng tải lùi sau một trang hỏng cho tới khi được bảo thử lại: lần bấm hay cuộn kế
    // tiếp trên biểu đồ là lời bảo ấy. Trạng thái về `ready` khi hết lỗi (thử lại, trang tới).
    let historyFailed = false;
    const offHistory = chart.subscribeHistoryState((h) => {
        const error = h.error && !isAbort(h.error) ? h.error : null;
        // Trang cũ hơn (cuộn lùi, mốc thời gian) theo giá đã tính lại: không phải lỗi, tải lại để
        // mọi nến và hình vẽ theo một basis.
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
        // Mã so sánh hỏng chỉ hỏi lại khi được bảo: lần bấm, không phải lần cuộn (phát liên tục).
        if (event.type === 'pointerdown') compare?.retry();
    };
    const listening = new AbortController();
    el.addEventListener('pointerdown', retry, { signal: listening.signal });
    el.addEventListener('wheel', retry, { signal: listening.signal, passive: true });
    const offTheme = onTheme((theme) => chart.setTheme(theme));
    layer.set(state.indicators);
    loadEvents();

    // So sánh mã: lớp nạp chậm lần đầu ô có mã so sánh; trang mã không truyền bộ nạp.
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
                compare = mod.createCompareLayer(
                    chart,
                    (s) => {
                        compareStatus = s;
                        for (const cb of compareListeners) cb(s);
                    },
                    () => history.bars(),
                );
                // Thêm mã so sánh giữa lúc phát lại: cắt ngay theo con trỏ.
                if (captured) hideCompareAfterCursor(chart.barCount() - 1);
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

    let ticket = 0;
    let controller: AbortController | null = null;
    /** Số lượt đặt khung theo mốc đang chờ engine tải trang cũ hơn. */
    let framing = 0;
    const frame = async () => {
        framing++;
        try {
            await chart.applyRangePreset(state.range);
        } finally {
            framing--;
        }
    };
    /**
     * Nến thật dưới nến vẽ: hình vẽ đọc giá thật, nhãn giá thực (khi bật `realPrices`) và đường đóng
     * cửa trước theo nến thật. Kiểu `regular` thì trả mọi thứ về nến vẽ.
     */
    const showReal = () => {
        const shown = realShown();
        chart.setSourceBars(shown);
        // Terminal (đã `applySettings`) in đúng số lẻ đã chọn; trang mã giữ đủ chữ số của giá.
        chart.setExactPrices(settings === null && real === null);
        const last = shown?.at(-1);
        chart.setRealPrice(
            last && state.realPrices !== false ? { open: last.open, close: last.close } : null,
        );
        chart.setPreviousClose(shown?.at(-2)?.close ?? null);
    };
    /** Nến thật tới nến vẽ cuối: đang phát lại thì nhãn giá thực không lộ giá sau con trỏ. */
    const realShown = (): readonly MerixBar[] | null => {
        // Heikin Ashi một nến vẽ mỗi phiên, kiểu khác bước theo phiên: con trỏ là số phiên.
        return real && captured ? real.slice(0, cursor) : real;
    };
    /**
     * Tải trang đầu của mã và khung hiện tại bằng một nguồn mới, rồi cho engine tải lùi tiếp.
     * `keep`: nạp lại đủ số nến đang có và giữ khung người dùng đang xem thay vì đặt theo mốc.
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
        // `FIRST_PAGE_SESSIONS` phiên (trước đây 1D xin 501).
        // Khung rất dài (`52W`, `24M`) có nến dài hơn cả trang đầu: vẫn xin ít nhất một nến.
        const count = Math.max(1, Math.floor(FIRST_PAGE_SESSIONS / perBar) - 1);
        // Kiểu biến đổi cần tham số và bộ nạp `chartTypes`; trang mã không có cả hai nên luôn là
        // nến thường. Mọi việc của kiểu biến đổi (nạp sẵn lịch sử, gộp, biến đổi) nằm trong
        // `chartTypes.ts` nạp động.
        const { chartType = 'regular', chartTypeParams } = state;
        const daily = history;
        // Chỉ nến thường tải lùi qua nguồn; kiểu biến đổi nạp đủ lịch sử một lần nên không có nguồn.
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
        // Huỷ lượt cũ sau khi lượt mới đã xếp hàng: cùng mã (chỉ đổi khung) thì lượt mới chờ chung
        // trang đang bay nên trang ấy không bị huỷ; khác mã thì lượt cũ hết người chờ và bị huỷ.
        previous?.abort();
        let loaded: Awaited<typeof first>;
        try {
            loaded = await first;
            if (mine !== ticket) return;
            // Trước `setData`: lần đổi dữ liệu đặt lại dấu sự kiện theo `keepsTime` mới.
            ({ real, keepsTime, drawnUpTo } = loaded);
            showReal();
            // `keep` là tải lại cùng mã, khung và kiểu nến: đường đang vẽ ở lại tới khi có kết quả mới.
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
            // Không để nhãn giá thực, đường đóng cửa trước của lần nạp cũ đứng lại.
            real = null;
            keepsTime = true;
            drawnUpTo = null;
            showReal();
            series.setData([]);
            // Mã không có trên API nến (404) cũng là "chưa có dữ liệu giá" với người xem.
            const code = codeOf(error);
            emit(
                code === 'NOT_FOUND'
                    ? { kind: 'empty' }
                    : { kind: 'error', message: errorMessage(t, { code }) },
            );
            return;
        }
        if (chart.bars().length === 0) {
            // Biểu đồ rỗng (kể cả kiểu biến đổi không vẽ được): không giữ giá thực, đóng cửa trước.
            real = null;
            showReal();
            emit({ kind: 'empty', reason: loaded.reason });
            return;
        }
        // Mốc cho phép đo khung đầu tiên (task 12), một lần mỗi trang dù có tám ô.
        requestAnimationFrame(() => {
            if (performance.getEntriesByName(FIRST_FRAME).length === 0)
                performance.mark(FIRST_FRAME);
        });
        const pageSize = Math.ceil(PAGE_SIZE / perBar);
        // Có trước `ready`: phát lại bắt đầu từ đây (người nghe `ready`, hay trong lúc đặt khung) thì
        // lúc thoát gắn lại nguồn này, không tải lại cả lịch sử. Kiểu biến đổi đã nạp đủ, không gắn gì.
        resume = source ? () => chart.setDataSource(source, base, pageSize) : () => {};
        ready();
        // Người nghe `ready` (báo đồng bộ) có thể vừa bắt đầu phát lại: lượt này dừng ở đây.
        if (mine !== ticket) return;
        const attach = () => resume?.();
        if (keep) {
            // Cùng mã, cùng khung, đã tải lại đủ số nến cũ: canh theo nến mới nhất.
            const shift = chart.barCount() - keep.count;
            chart
                .timeScale()
                .setVisibleLogicalRange({ from: keep.from + shift, to: keep.to + shift });
            if (source) attach();
            return;
        }
        // Kiểu biến đổi đã nạp đủ lịch sử ở trên: không gắn nguồn, chạm đầu lịch sử thì thôi.
        if (!source) return frame();
        // Đặt khung theo mốc trước khi gắn nguồn: `setData` vừa phủ cả trang đầu lên khung, gắn
        // nguồn lúc ấy thì engine thấy khung chạm mép trái và xin ngay trang `PAGE_SIZE` phiên.
        await frame();
        if (mine !== ticket) return;
        attach();
        // Engine tự tải thêm trang tới khi phủ mốc; `ALL` thì tới hết lịch sử. Trong lúc chờ, người
        // dùng có thể kéo: engine chỉ đặt khung theo mốc ở cuối lượt, nên lần đổi khung cuối là của
        // engine và lần ngay trước nó là chỗ người dùng kéo tới. Trả khung ấy lại.
        // shortcut: người dùng kéo trúng đúng khung của mốc thì không nhận ra lần kéo; nâng cấp
        // khi engine phân biệt khung do lệnh đặt với khung do người dùng kéo.
        const watch: Flight = { moves: 0, before: null, last: visibleTimeRange() };
        flight = watch;
        try {
            await frame();
        } finally {
            if (flight === watch) flight = null;
        }
        if (mine !== ticket || watch.moves < 2 || watch.before === null) return;
        showTimeRange(watch.before);
        dragged = true;
    }
    let flight: Flight | null = null;
    /** Lần nạp đang chạy đã trả lại khung người dùng kéo: phát khung ấy một lần khi xong. */
    let dragged = false;
    // Khung mà lần tải đặt (nến đầu, rồi mốc đã lưu) là việc của ô, không phải người dùng kéo:
    // `onVisibleRange` im lặng tới khi lượt tải mới nhất xong, kẻo ô vừa gắn kéo cả nhóm theo mốc
    // của nó. Người dùng kéo trong lúc ấy thì phát khung một lần khi xong.
    let quiet = false;
    const load = async (clear: boolean, keep: Keep | null = null) => {
        quiet = true;
        dragged = false;
        const done = loadBars(clear, keep);
        const mine = ticket;
        try {
            await done;
        } finally {
            if (mine === ticket) {
                quiet = false;
                if (dragged) publishView();
            }
        }
    };
    let loading = load(false);
    /**
     * Khung người dùng đang xem. null khi ô đang tự tải (nến trên màn hình có thể của khung cũ)
     * hay đang đặt khung theo mốc: nạp lại khi ấy đặt lại mốc.
     */
    const userView = (): Keep | null => {
        if (quiet || framing > 0 || chart.barCount() === 0) return null;
        const { from, to } = chart.timeScale().visibleLogicalRange();
        return { count: chart.barCount(), from, to };
    };
    const rangeListeners = new Set<(range: { from: number; to: number }) => void>();
    /** Số lượt "tới ngày" đang chạy: engine dời khung nhiều lần, chỉ khung cuối được phát. */
    let going = 0;
    /** Số lần bấm mốc (`setState({ range })`): mốc bấm trong lúc "tới ngày" thắng khoảng của nó. */
    let presets = 0;
    /** Phát khung đang thấy theo thời gian nến: mép trái làm tròn lên, mép phải làm tròn xuống. */
    const publishView = () => {
        // Phát mỗi khung hình khi kéo: đọc hai nến mép, không chép cả mảng.
        const range = visibleTimeRange();
        if (range) for (const cb of rangeListeners) cb(range);
    };
    /** Đặt khung theo thời gian nến; mốc trước nến đầu thì lấy nến đầu. */
    const showTimeRange = ({ from, to }: TimeRange) => {
        if (chart.barCount() === 0) return;
        // Phát mỗi khung hình khi ô khác kéo: tìm nhị phân, không chép cả mảng như `bars()`.
        const at = (time: number) => Math.max(0, barIndexAt(time));
        chart.timeScale().setVisibleLogicalRange({ from: at(from) - 0.5, to: at(to) + 0.5 });
    };
    const offView = chart.timeScale().onChange((cause) => {
        // Nối trang cũ chỉ đánh số lại nến, đổi cỡ ô chỉ đổi bề rộng: cả hai không phải người dùng
        // chọn khoảng khác, và đổi cỡ phát mỗi khung hình.
        if (cause !== 'view') return;
        if (flight) {
            // Đổi lề phải (cài đặt) cũng báo 'view' mà không đổi khoảng: không phải lần kéo.
            const now = visibleTimeRange();
            if (now?.from === flight.last?.from && now?.to === flight.last?.to) return;
            flight.before = flight.last;
            flight.last = now;
            flight.moves++;
        } else if (!quiet && going === 0) publishView();
    });
    /**
     * Lệnh đi tới chỗ khác trong lúc nạp thắng lần kéo trước đó: không trả khung kéo lại. Lệnh ấy
     * cũng thay lượt đặt khung theo mốc, nên khung lúc nạp xong (lệnh, hay lần kéo sau nó) là của
     * người dùng: phát một lần khi xong.
     */
    const dropFlight = () => {
        if (!flight) return;
        flight.before = null;
        flight = null;
        dragged = true;
    };
    /** Bỏ lịch sử ngày đang dùng (ô khác cùng mã đã bỏ thì thôi) và tải lại từ trang đầu. */
    function reloadBars(keep = userView()): Promise<void> {
        // Nến mới trong lúc phát lại sẽ lộ tương lai và đánh số lại con trỏ: hoãn tới khi thoát.
        if (captured) {
            deferred = true;
            return Promise.resolve();
        }
        forgetDailyHistory(history);
        loading = load(false, keep);
        return loading;
    }

    /**
     * Mã so sánh bỏ điểm sau nến vẽ `last` (null: hiện lại hết). Lớp so sánh canh theo nến vẽ, nên
     * với kiểu bước theo phiên thì đây là nến vẽ cuối, không phải chỉ số phiên.
     */
    const hideCompareAfterCursor = (last: number | null) => compare?.cutAfter(last);
    /** Vẽ `bars` thay nến đang có, giữ khoảng nhìn theo chỉ số; không phát khung cho ô liên kết. */
    const redraw = (bars: readonly Bar[]) => {
        const view = chart.timeScale().visibleLogicalRange();
        const was = quiet;
        quiet = true;
        try {
            series.setData(bars);
            chart.timeScale().setVisibleLogicalRange(view);
        } finally {
            quiet = was;
        }
        showReal();
    };
    /**
     * Bước của phát lại: phiên thật với kiểu không giữ thời gian (nến vẽ dựng lại mỗi bước, không
     * lộ giá sau con trỏ), không thì nến vẽ đã chụp. null: chưa phát lại, đọc nến đang vẽ.
     */
    const replayUnits = (): readonly Bar[] | null => (drawnUpTo && real ? real : captured);
    const replayTotal = () => replayUnits()?.length ?? chart.barCount();
    const replayIndexAt = (time: number): number => {
        const units = replayUnits();
        return units ? lastAtOrBefore(units.length, (j) => units[j]!.time, time) : barIndexAt(time);
    };
    /** Vẽ tới `count` bước đầu; `step`: tiến đúng một bước từ chỗ đang đứng. */
    const showUpTo = (count: number, step: boolean) => {
        // Tiến một bước: đang ở nến mới nhất thì khung đi theo.
        const following = step && chart.isAtRealtime();
        cursor = count;
        if (drawnUpTo) redraw(drawnUpTo(count));
        else if (step) {
            series.update(captured![count - 1]!);
            if (real) showReal();
        } else redraw(captured!.slice(0, count));
        hideCompareAfterCursor(chart.barCount() - 1);
        if (!following) return;
        const was = quiet;
        quiet = true;
        try {
            chart.scrollToRealtime();
        } finally {
            quiet = was;
        }
    };
    const replayCount = (index: number) =>
        Math.min(Math.max(Math.trunc(index), 0), replayTotal() - 1) + 1;
    function replayTo(index: number): void {
        if (!captured || !Number.isFinite(index)) return;
        const count = replayCount(index);
        // Lùi về: nến cuối của Kagi, Renko có thể giữ nguyên giờ mà chỉ lùi giá, lớp chỉ báo không tự
        // nhận ra kết quả đang có đã biết các phiên sau con trỏ.
        if (count < cursor) layer.forget();
        if (count !== cursor) showUpTo(count, count === cursor + 1);
    }
    function startReplay(index: number): void {
        if (captured) return replayTo(index);
        if (status.kind !== 'ready' || !Number.isFinite(index)) return;
        // Lượt nạp còn chạy (đặt khung theo mốc, tải trang cũ) dừng ở đây; gỡ nguồn dưới đây thì
        // engine bỏ lượt đặt khung đang chờ trang. Thoát thì gắn lại nguồn của lượt ấy.
        if (quiet) {
            ticket++;
            flight = null;
            quiet = false;
        }
        captured = chart.bars();
        chart.setDataSource(null);
        layer.forget();
        showUpTo(replayCount(index), false);
    }
    /** `reattach = false`: người gọi tự nạp lại ngay (đổi mã, khung), không gắn lại nguồn cũ. */
    function stopReplay(reattach = true): void {
        if (!captured) return;
        const all = captured;
        captured = null;
        redraw(all);
        hideCompareAfterCursor(null);
        const reload = deferred;
        deferred = false;
        if (!reattach) {
            // Người gọi tự nạp lại: lần nạp đã hoãn nhập vào lượt ấy, chỉ cần bỏ lịch sử ngày cũ.
            if (reload) forgetDailyHistory(history);
            return;
        }
        if (reload) void reloadBars();
        else resume?.();
    }

    /** Phát mỗi khung hình khi kéo: đọc hai nến mép, không chép cả mảng. */
    function visibleTimeRange(): { from: number; to: number } | null {
        const count = chart.barCount();
        if (count === 0) return null;
        const { from, to } = chart.timeScale().visibleLogicalRange();
        const at = (i: number) => chart.barAt(Math.min(Math.max(i, 0), count - 1))!.time;
        // Nến có tâm nằm trong khung: mép trái làm tròn lên, mép phải làm tròn xuống.
        return { from: at(Math.ceil(from)), to: at(Math.floor(to)) };
    }

    return {
        chart,
        layer,
        barsRef,
        async setState(patch) {
            const before = state;
            state = { ...state, ...patch };
            // Phát lại thuộc về nến đang vẽ: mã, khung hay kiểu biến đổi khác thì thoát trước.
            const reloads =
                state.symbol !== before.symbol ||
                state.timeframe !== before.timeframe ||
                shapeKey(state) !== shapeKey(before);
            // Đổi mã, khung hay hình nến tự nạp lại ngay dưới đây: không gắn lại nguồn cũ, lần nạp
            // đã hoãn nhập vào lượt ấy.
            if (reloads) stopReplay(false);
            if (state.seriesType !== before.seriesType) chart.setSeriesType(state.seriesType);
            // Lớp chỉ dựng lại phiên bản đổi; gọi trước `await` để chú giải đọc ngay dòng mới.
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
            if (patch.range !== undefined) presets++;
            // Đổi kiểu, hay đổi tham số của kiểu biến đổi: dựng lại, khung nhìn về mặc định của mốc.
            if (shapeKey(state) !== shapeKey(before)) {
                loading = load(false);
                return loading;
            }
            if (state.realPrices !== before.realPrices) showReal();
            await loading;
            // Mốc là một thao tác: kéo hay phóng xong, bấm lại mốc đang chọn vẫn đặt lại khung.
            if (patch.range !== undefined) await frame();
        },
        reload: () => {
            compare?.retry();
            return reloadBars();
        },
        readout(index) {
            // Gọi mỗi lần rê chuột: đọc từng nến (`barAt`), không chép cả mảng như `bars()`.
            const count = chart.barCount();
            // Đang nạp mã chính: dòng so sánh vẫn còn (nút mắt, nút ×), không có số.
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
            if (real === null)
                return {
                    bar,
                    real: bar,
                    prevClose: chart.barAt(i - 1)?.close ?? null,
                    indicators: layer.valuesAt(i),
                    compare: rows,
                };
            // Nến thật cuối có `time <=` nến vẽ; nến vẽ mới nhất là nến thật cuối (Chg của BI).
            const source = real;
            // Đang phát lại thì nến thật mới nhất là phiên ở con trỏ.
            const at =
                i < count - 1
                    ? lastAtOrBefore(source.length, (j) => source[j]!.time, bar.time)
                    : (captured ? cursor : source.length) - 1;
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
        visibleTimeRange,
        onVisibleRange(cb) {
            rangeListeners.add(cb);
            return () => void rangeListeners.delete(cb);
        },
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
            // Tên mã mờ chỉ khi người dùng bật.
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
        async goTo(time, range) {
            const clicked = presets;
            await loading;
            const mine = ticket;
            // Cùng chốt với mốc: nạp lại giữa chừng thì đặt lại theo mốc, không giữ khung dở dang.
            framing++;
            going++;
            try {
                const result = await chart.goToTime(time);
                // Đổi mã hay khung trong lúc đi thì khoảng ấy không còn là của nến đang nạp; mốc
                // được bấm trong lúc đi thì mốc thắng.
                // Phát lại bắt đầu trong lúc đi thì khung là của phát lại.
                if (range && mine === ticket && clicked === presets && !captured)
                    showTimeRange(range);
                return result;
            } finally {
                framing--;
                going--;
                // Mốc được bấm trong lúc đi (lượt đặt khung còn chạy) thì khung của mốc được phát.
                if (!quiet && framing === 0 && !captured) publishView();
            }
        },
        toLatest() {
            dropFlight();
            chart.scrollToRealtime();
        },
        resetView() {
            dropFlight();
            chart.resetViewport();
        },
        async toStart() {
            dropFlight();
            // Cùng chốt với mốc: nạp lại giữa chừng thì đặt khung theo mốc, không giữ khung dở dang.
            framing++;
            try {
                await chart.scrollToStart();
            } finally {
                framing--;
            }
        },
        startReplay,
        replayTo,
        stopReplay: () => stopReplay(),
        isReplaying: () => captured !== null,
        replayTotal,
        replayTimeAt: (index) => {
            const units = replayUnits();
            return (units ? units[index] : chart.barAt(index))?.time ?? null;
        },
        replayIndexAt,
        indexAtX(clientX) {
            const count = chart.barCount();
            if (count === 0) return -1;
            const x = clientX - el.getBoundingClientRect().left - chart.paneRect('main').x;
            const i = Math.round(chart.timeScale().xToIndex(x));
            const at = Number.isFinite(i) ? Math.min(Math.max(i, 0), count - 1) : count - 1;
            // Kiểu phát lại theo phiên: phiên thật cuối không sau nến vẽ dưới con trỏ.
            return Math.max(0, replayIndexAt(chart.barAt(at)!.time));
        },
        showLinkedCrosshair(time) {
            chart.setLinkedCrosshair(time);
        },
        barIndexAt,
        setVisibleTimeRange: showTimeRange,
        destroy() {
            dead = true;
            ticket++;
            controller?.abort();
            statusListeners.clear();
            rangeListeners.clear();
            compareListeners.clear();
            compare?.dispose();
            offView();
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
