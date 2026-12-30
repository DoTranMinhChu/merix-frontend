/** Kiểu chuỗi giá, mốc thời gian và bộ mặc định của một ô biểu đồ mới, và chữ cho trạng thái của ô. */
import type { DailyTimeframe } from '@merix/market';
import type { Translate } from '@core/i18n';
import type { CellStatus } from './chartCell';
import type { QuickId } from './indicators/quick';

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

/** Chữ cho từng trạng thái của ô biểu đồ; `ready` thì không có gì để nói. */
export function statusText(t: Translate, status: CellStatus): string {
    if (status.kind === 'loading') return t('load.priceShort');
    if (status.kind === 'empty') return t('chart.noPriceData');
    return status.kind === 'error' ? status.message : '';
}
