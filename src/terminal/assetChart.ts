/**
 * Biểu đồ của trang mã (`/asset/[symbol]`): engine `@merix/chart`, nến tải lùi từng trang qua
 * `createMerixDataSource`, chỉ báo nhanh của `quick.ts`, sự kiện doanh nghiệp, và đường tham
 * chiếu, trần, sàn của thanh giá. Thanh công cụ ở `CandleChart.astro`, gắn sự kiện ở `asset.ts`.
 */
import { createChart, type Bar } from '@merix/chart';
import {
    aggregateBars,
    DAILY_TIMEFRAMES,
    periodStart,
    sessionTime,
    toDisplayUnit,
    type DailyTimeframe,
} from '@merix/market';
import type { AssetLevel, ChartEventDto } from '@core/api/types';
import type { BoardQuote } from '@core/api/board';
import { errorMessage, useTranslations, type Locale } from '@core/i18n';
import {
    createMerixDataSource,
    dailyHistory,
    fetchEvents,
    PAGE_SIZE,
    SESSIONS_PER_BAR,
    type MerixBar,
} from './data/merixBars';
import { mountQuick, QUICK_INDICATORS, type QuickId } from './indicators/quick';

export const SERIES_TYPES = ['candlestick', 'bar', 'line', 'area'] as const;
export const RANGES = ['1M', '3M', '6M', '1Y', '5Y', 'ALL'] as const;

export interface AssetChartState {
    timeframe: DailyTimeframe;
    seriesType: (typeof SERIES_TYPES)[number];
    range: (typeof RANGES)[number];
    quick: QuickId[];
}

export const DEFAULT_ASSET_CHART_STATE: Readonly<AssetChartState> = {
    timeframe: '1D',
    seriesType: 'candlestick',
    range: '6M',
    quick: ['volume', 'ma20'],
};

export const ASSET_CHART_KEY = 'merix.assetChart';

/** Màu token MERIX (`global.css`): tham chiếu, trần, sàn. Engine vẽ canvas nên cần mã màu. */
const REF_COLOR = '#f2b705';
const CEIL_COLOR = '#c77dff';
const FLOOR_COLOR = '#22c7e5';

const oneOf = <T>(allowed: readonly T[], value: unknown, fallback: T): T =>
    allowed.includes(value as T) ? (value as T) : fallback;

/** Trạng thái đã lưu; JSON hỏng thì mặc định, từng trường lạ thì trường đó về mặc định. */
export function readAssetChartState(raw: string | null): AssetChartState {
    let saved: Partial<Record<keyof AssetChartState, unknown>> = {};
    try {
        const parsed: unknown = JSON.parse(raw ?? '{}');
        if (parsed && typeof parsed === 'object') saved = parsed;
    } catch {}
    const ids = QUICK_INDICATORS.map((each) => each.id);
    const d = DEFAULT_ASSET_CHART_STATE;
    return {
        timeframe: oneOf(DAILY_TIMEFRAMES, saved.timeframe, d.timeframe),
        seriesType: oneOf(SERIES_TYPES, saved.seriesType, d.seriesType),
        range: oneOf(RANGES, saved.range, d.range),
        quick: Array.isArray(saved.quick)
            ? [...new Set(saved.quick.filter((id): id is QuickId => ids.includes(id)))]
            : [...d.quick],
    };
}

export function mountAssetChart(
    el: HTMLElement,
    opts: {
        symbol: string;
        level: AssetLevel;
        locale: Locale;
        limits: BoardQuote['limits'];
        ref: number | null;
        /** Nến ngày có sẵn; null thì tải trang đầu qua mạng. */
        initial: MerixBar[] | null;
        /** Dòng `#candle-status`: đang tải, chưa có dữ liệu, hay lỗi. */
        status?: HTMLElement | null;
    },
): { setState(s: Partial<AssetChartState>): Promise<void>; destroy(): void } {
    const t = useTranslations(opts.locale);
    const say = (text: string) => {
        if (opts.status) opts.status.textContent = text;
    };
    const failure = (error: unknown) => {
        const code = (error as { code?: string } | null | undefined)?.code ?? 'UNKNOWN';
        // Mã không có trên API nến (404) cũng là "chưa có dữ liệu giá" với người xem.
        return code === 'NOT_FOUND' ? t('chart.noPriceData') : errorMessage(t, { code });
    };
    let state = (() => {
        try {
            return readAssetChartState(localStorage.getItem(ASSET_CHART_KEY));
        } catch {
            return readAssetChartState(null);
        }
    })();

    const chart = createChart(el, {
        theme: 'dark',
        locale: opts.locale === 'vi' ? 'vi-VN' : 'en-US',
        timeZone: 'Asia/Ho_Chi_Minh',
        autoSize: true,
    });
    const series = chart.addCandlestickSeries();
    chart.setSeriesType(state.seriesType);

    // Thanh giá theo đồng (cổ phiếu) hay điểm; biểu đồ theo nghìn đồng hay điểm.
    const unit = opts.level === 'STOCK' ? 'VND' : 'POINT';
    const priceLine = (price: number, color: string, label: string) =>
        chart.addPriceLine({ price: toDisplayUnit(price, unit), color, label });
    if (opts.ref !== null) priceLine(opts.ref, REF_COLOR, t('priceBar.ref'));
    if (opts.limits) {
        priceLine(opts.limits.ceil, CEIL_COLOR, t('priceBar.ceil'));
        priceLine(opts.limits.floor, FLOOR_COLOR, t('priceBar.floor'));
    }

    const mounted = new Map<QuickId, ReturnType<typeof mountQuick>>();
    const syncQuick = () => {
        for (const [id, each] of mounted)
            if (!state.quick.includes(id)) {
                each.remove();
                mounted.delete(id);
            }
        for (const id of state.quick)
            if (!mounted.has(id)) mounted.set(id, mountQuick(chart, id, chart.bars()));
    };
    // Mỗi lần thay dữ liệu hay nối trang cũ, chỉ số nến đổi: tính lại mọi chỉ báo.
    const offData = chart.subscribeDataChange(() => {
        const bars = chart.bars();
        for (const each of mounted.values()) each.update(bars);
    });
    // Engine ngừng tải lùi sau một trang hỏng cho tới khi được bảo thử lại: lần bấm hay cuộn kế
    // tiếp trên biểu đồ là lời bảo ấy. Dòng lỗi xoá khi trạng thái hết lỗi (thử lại, trang tới).
    let historyFailed = false;
    const offHistory = chart.subscribeHistoryState((history) => {
        if (history.error) say(failure(history.error));
        else if (historyFailed) say('');
        historyFailed = history.error !== null;
    });
    const retry = () => {
        if (chart.historyState()?.error) chart.retryHistory();
    };
    const listening = new AbortController();
    el.addEventListener('pointerdown', retry, { signal: listening.signal });
    el.addEventListener('wheel', retry, { signal: listening.signal, passive: true });
    syncQuick();

    let dead = false;
    let events: ChartEventDto[] = [];
    // Nến tuần/tháng mang `time` của phiên đầu kỳ, mà engine đặt dấu lên nến đầu tiên có
    // `time >= event.time`: đưa sự kiện về đầu kỳ thì dấu nằm đúng nến của kỳ chứa nó.
    // shortcut: kỳ của nến cũ nhất đang có mà không mở đầu bằng thứ Hai hay ngày 1 thì dấu của kỳ
    // ấy bị engine bỏ (mốc sớm hơn nến); nâng cấp khi engine cho gắn sự kiện theo kỳ.
    const showEvents = () =>
        chart.setEvents(
            events.map((each) => ({
                time: periodStart(sessionTime(each.exDate), state.timeframe),
                label: t(`chart.event.${each.code}`),
                color: REF_COLOR,
            })),
        );
    fetchEvents(opts.symbol)
        .then((items) => {
            if (dead) return;
            events = items;
            showEvents();
        })
        // Dấu sự kiện là phần phụ: thiếu thì biểu đồ vẫn đủ, chỉ ghi lại cho người phát triển.
        .catch((error: unknown) => console.warn(`Chart events ${opts.symbol}:`, error));

    let daily = opts.initial;
    let ticket = 0;
    /** Tải trang đầu của khung hiện tại bằng một nguồn mới, rồi cho engine tải lùi tiếp. */
    async function load(): Promise<void> {
        const mine = ++ticket;
        chart.setDataSource(null);
        showEvents();
        const timeframe = state.timeframe;
        const base = { instrumentId: opts.symbol, timeframe };
        // Mỗi trang khoảng PAGE_SIZE phiên ngày, ở khung nào cũng vậy.
        const pageSize = Math.ceil(PAGE_SIZE / SESSIONS_PER_BAR[timeframe]);
        const source = createMerixDataSource(dailyHistory(opts.symbol), timeframe);
        say(t('load.priceShort'));
        let bars: readonly Bar[];
        try {
            // shortcut: nến có sẵn chỉ dùng cho lần tải đầu, và tuần/tháng cũ nhất của chúng có
            // thể bị cắt ở chỗ nối với trang sau; trang mã luôn gửi null nên chưa gặp.
            bars = daily
                ? aggregateBars(daily, timeframe)
                : await source.loadHistory({ ...base, to: Infinity, count: pageSize });
            daily = null;
            if (mine !== ticket) return;
            // Engine ném lỗi với nến hỏng: phải báo, không để dòng "đang tải" treo mãi.
            series.setData(bars);
        } catch (error) {
            if (mine !== ticket) return;
            series.setData([]);
            say(failure(error));
            return;
        }
        if (bars.length === 0) {
            say(t('chart.noPriceData'));
            return;
        }
        say('');
        // Đặt khung trước khi gắn nguồn: gắn lúc đang thấy nến cũ nhất thì engine tải thêm ngay.
        await chart.applyRangePreset(state.range);
        if (mine !== ticket) return;
        chart.setDataSource(source, base, pageSize);
        if (state.range === 'ALL') await chart.applyRangePreset('ALL');
    }
    let loading = load();

    return {
        async setState(patch) {
            await loading;
            const before = state;
            state = { ...state, ...patch };
            try {
                localStorage.setItem(ASSET_CHART_KEY, JSON.stringify(state));
            } catch {}
            if (state.seriesType !== before.seriesType) chart.setSeriesType(state.seriesType);
            if (patch.quick) syncQuick();
            if (state.timeframe !== before.timeframe) {
                loading = load();
                await loading;
            } else if (patch.range !== undefined) {
                // Mốc là một thao tác: kéo hay phóng xong, bấm lại mốc đang chọn vẫn đặt lại khung.
                await chart.applyRangePreset(state.range);
            }
        },
        destroy() {
            dead = true;
            ticket++;
            offData();
            offHistory();
            listening.abort();
            chart.setDataSource(null);
            chart.destroy();
        },
    };
}
