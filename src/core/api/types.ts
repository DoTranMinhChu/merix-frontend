import type { Translate } from '@core/i18n';

export type AssetLevel = 'MARKET' | 'SECTOR' | 'STOCK';

export type ValidationStatus =
    | 'NOT_VALIDATED'
    | 'BASELINE_ONLY'
    | 'VALIDATED_EXPLORATORY'
    | 'VALIDATED_PROSPECTIVE'
    | 'DEGRADED';

export interface AssetRef {
    level: AssetLevel;
    symbol: string;
    name: string;
    exchange: string | null;
}

export interface DataStatus {
    latestTradingDate: string | null;
    lagDays: number | null;
    assetsWithPrices: number;
    priceRows: number;
    latestForecastAt: string | null;
    liveForecasts: number;
    abstainedForecasts: number;
    /** Dạng `"229/1754"`. */
    corporateActionCoverage: string;
    featureSetVersion: string;
    /** Lúc tính các số đếm; null khi chưa tính lần nào. */
    refreshedAt: string | null;
    disclaimer: string;
}

export interface ChartBarDto {
    date: string;
    /** OHLC theo `adjust`; phiên chỉ có giá đóng cửa thì open/high/low bằng close và `ohlcFilled`. */
    open: number;
    high: number;
    low: number;
    close: number;
    volume: number | null;
    value: number | null;
    /** Giá gốc chưa điều chỉnh; null là phiên không có giá gốc, không phải giá 0. */
    openRaw: number | null;
    highRaw: number | null;
    lowRaw: number | null;
    closeRaw: number | null;
    ohlcFilled: boolean;
    /** Giá mở hoặc đóng nằm ngoài khoảng cao–thấp của nguồn; vắng khi API chưa gửi cờ này. */
    ohlcSuspect?: boolean;
}

/** Một trang nến ngày, cũ trước mới sau. Cổ phiếu tính bằng đồng, chỉ số và ngành bằng điểm. */
export interface ChartBars {
    symbol: string;
    level: AssetLevel;
    exchange: string | null;
    unit: 'VND' | 'POINT';
    /** Lúc giá điều chỉnh của mã bị tính lại lần gần nhất (RFC3339 UTC, sáu chữ số phần giây); null khi chưa từng. */
    priceBasis: string | null;
    bars: ChartBarDto[];
    /** Truyền làm `before` để lấy trang cũ hơn; null là hết lịch sử. */
    nextBefore: string | null;
}

export interface ChartEventDto {
    exDate: string;
    code: 'DIV' | 'ISS';
    valuePerShare: number | null;
    ratio: number | null;
}

export interface ChartEvents {
    items: ChartEventDto[];
}

/**
 * Một đoạn phiên bị tính lại cùng hệ số: với mọi phiên trong [`from`, `to`] bị tính lại sau
 * `since`, giá điều chỉnh hiện tại = giá tại `since` × `factor`. Neo có thời gian trong
 * [sessionTime(from), sessionTime(to) + 1 ngày) nhân với `factor`; ngoài mọi đoạn thì giữ nguyên.
 */
export interface ChartAdjustmentDto {
    from: string;
    to: string;
    factor: number;
}

/** Các lần tính lại giá điều chỉnh sau một mốc, tăng dần theo `from`. */
export interface ChartAdjustments {
    /** `priceBasis` hiện tại, đọc cùng một lần với `items`. */
    basis: string | null;
    items: ChartAdjustmentDto[];
}

export const STALE_LAG_DAYS = 5;

/** Dựng khoá từ mã: thêm trạng thái mà thiếu nhãn thì `MessageKey` báo lỗi biên dịch. */
export function validationLabel(t: Translate, s: ValidationStatus): string {
    return t(`validation.${s}`);
}
