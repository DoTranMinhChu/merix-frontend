/**
 * Biểu đồ của trang mã (`/asset/[symbol]`): một ô biểu đồ (`chartCell.ts`) cộng đường tham chiếu,
 * trần, sàn của thanh giá, dòng trạng thái, chú thích đọc màn hình, và trạng thái lưu ở
 * `merix.assetChart`. Thanh công cụ ở `CandleChart.astro`, gắn sự kiện ở `chartToolbar.ts`.
 * Chỉ báo nhanh lưu dạng `QuickId` và vẽ thành phiên bản chỉ báo (`quickInstance`) như terminal.
 */
import { DAILY_TIMEFRAMES, toDisplayUnit, type DailyTimeframe } from '@merix/market';
import type { AssetLevel } from '@core/api/types';
import type { BoardQuote } from '@core/api/board';
import { useTranslations, type Locale, type Translate } from '@core/i18n';
import { formatBoardDate } from '@core/i18n/format';
import { announceWrite } from '../account/announce';
import { mountChartCell, type CellStatus } from './chartCell';
import { QUICK_INDICATORS, quickInstance, type QuickId } from './indicators/quick';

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

/** Chữ của dòng `#candle-status` cho từng trạng thái của ô biểu đồ; `ready` thì xoá dòng. */
export function statusText(t: Translate, status: CellStatus): string {
    if (status.kind === 'loading') return t('load.priceShort');
    if (status.kind === 'empty') return t('chart.noPriceData');
    return status.kind === 'error' ? status.message : '';
}

export function mountAssetChart(
    el: HTMLElement,
    opts: {
        symbol: string;
        level: AssetLevel;
        locale: Locale;
        limits: BoardQuote['limits'];
        ref: number | null;
        /** Dòng `#candle-status`: đang tải, chưa có dữ liệu, hay lỗi. */
        status?: HTMLElement | null;
        /** Chú thích đọc màn hình `#candle-caption`, viết lại theo khoảng nến đã tải. */
        caption?: HTMLElement | null;
    },
): { setState(s: Partial<AssetChartState>): Promise<void>; destroy(): void } {
    const t = useTranslations(opts.locale);
    let state = (() => {
        try {
            return readAssetChartState(localStorage.getItem(ASSET_CHART_KEY));
        } catch {
            return readAssetChartState(null);
        }
    })();
    const indicatorsOf = (quick: readonly QuickId[]) => quick.map((id) => quickInstance(id));
    const cell = mountChartCell(el, {
        state: {
            symbol: opts.symbol,
            timeframe: state.timeframe,
            seriesType: state.seriesType,
            range: state.range,
            indicators: indicatorsOf(state.quick),
        },
        locale: opts.locale,
    });

    // Thanh giá theo đồng (cổ phiếu) hay điểm; biểu đồ theo nghìn đồng hay điểm.
    const unit = opts.level === 'STOCK' ? 'VND' : 'POINT';
    const priceLine = (price: number, color: string, label: string) =>
        cell.chart.addPriceLine({ price: toDisplayUnit(price, unit), color, label });
    if (opts.ref !== null) priceLine(opts.ref, REF_COLOR, t('priceBar.ref'));
    if (opts.limits) {
        priceLine(opts.limits.ceil, CEIL_COLOR, t('priceBar.ceil'));
        priceLine(opts.limits.floor, FLOOR_COLOR, t('priceBar.floor'));
    }

    // Nến tải lùi nhiều năm: ngày bảng giá (`18/12`) thiếu năm thì "từ 12/12 đến 18/12" đọc như
    // sáu ngày, nên ghép thêm năm.
    const day = (iso: string) => `${formatBoardDate(t.locale, iso)}/${iso.slice(0, 4)}`;
    const offStatus = cell.onStatus((status) => {
        if (opts.status) opts.status.textContent = statusText(t, status);
        // Chú thích SSR nói "đang tải": trống hay lỗi cũng phải thay, không chỉ khi có nến.
        if (opts.caption && status.kind !== 'loading')
            opts.caption.textContent =
                status.kind === 'ready'
                    ? t('chart.captionLoaded', day(status.first), day(status.last))
                    : statusText(t, status);
    });

    return {
        setState(patch) {
            state = { ...state, ...patch };
            try {
                localStorage.setItem(ASSET_CHART_KEY, JSON.stringify(state));
                announceWrite(ASSET_CHART_KEY);
            } catch {}
            const { quick, ...rest } = patch;
            return cell.setState(quick ? { ...rest, indicators: indicatorsOf(quick) } : rest);
        },
        destroy() {
            offStatus();
            cell.destroy();
        },
    };
}
