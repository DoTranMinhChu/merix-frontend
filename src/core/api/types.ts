/**
 * Kieu du lieu khop API THAT cua main-service.
 *
 * # Phase 1 viet bang phong doan, Phase 4 sua theo thuc te
 *
 * Ban Phase 1 doan `asset` la ban ghi day du va `level` la chu thuong; API that tra mot tham
 * chieu gon (`AssetRef`) voi `level` SCREAMING_SNAKE theo ADR-019. `DataStatus` cung khac han.
 * Giu lai ghi chu nay de lan sau nho: kieu viet tay theo phong doan se lech, va cho no lech im
 * lang la cach de trang hien `undefined`.
 *
 * Doi chieu that nam o `src/core/api/types.test.ts` — no doc truc tiep
 * `contracts/openapi.json` (sinh tu backend) nen hai ben khong the lech nhau ma van xanh.
 */
import type { Translate } from '@core/i18n';

/** Cap tai san. SCREAMING_SNAKE theo ADR-019, khop enum `asset_level` cua Postgres. */
export type AssetLevel = 'MARKET' | 'SECTOR' | 'STOCK';

export type ValidationStatus =
    | 'NOT_VALIDATED'
    | 'BASELINE_ONLY'
    | 'VALIDATED_EXPLORATORY'
    | 'VALIDATED_PROSPECTIVE'
    | 'DEGRADED';

/** Tham chieu tai san trong phan hoi du bao. Gon hon ban ghi `asset` day du. */
export interface AssetRef {
    level: AssetLevel;
    symbol: string;
    name: string;
    exchange: string | null;
}

export interface DataStatus {
    latestTradingDate: string | null;
    /** So ngay lich tu phien moi nhat toi hom nay. Lon nghia la du lieu dang cu. */
    lagDays: number | null;
    assetsWithPrices: number;
    priceRows: number;
    latestForecastAt: string | null;
    liveForecasts: number;
    abstainedForecasts: number;
    /** Dang `"229/1754"` — ty le that, khong phai phan tram lam tron. */
    corporateActionCoverage: string;
    featureSetVersion: string;
    /** When the counts were computed (off the request path); null if never. */
    refreshedAt: string | null;
    disclaimer: string;
}

/** Một phiên ngày của biểu đồ engine (`GET /api/v1/chart/{symbol}/bars`). */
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
    /**
     * Lúc giá điều chỉnh của mã bị tính lại lần gần nhất (RFC3339 UTC, sáu chữ số phần giây, ví dụ
     * `2026-12-09T14:20:31.123456Z`): giá đã điều chỉnh tính theo mốc này. Null khi mã chưa từng
     * bị tính lại.
     */
    priceBasis: string | null;
    bars: ChartBarDto[];
    /** Truyền làm `before` để lấy trang cũ hơn; null là hết lịch sử. */
    nextBefore: string | null;
}

/** Sự kiện làm đổi giá ở ngày giao dịch không hưởng quyền. */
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
    /** Phiên đầu của đoạn, YYYY-MM-DD. */
    from: string;
    /** Phiên cuối của đoạn (bao gồm), YYYY-MM-DD. */
    to: string;
    factor: number;
}

/** Các lần tính lại giá điều chỉnh sau một mốc, tăng dần theo `from`. */
export interface ChartAdjustments {
    /** `priceBasis` hiện tại, đọc cùng một lần với `items`. */
    basis: string | null;
    items: ChartAdjustmentDto[];
}

/** Du lieu cu hon nguong nay thi trang phai noi ro. */
export const STALE_LAG_DAYS = 5;

/**
 * Nhãn của một trạng thái kiểm chứng.
 *
 * Khoá dịch được **dựng từ chính mã** (`validation.${s}`) chứ không tra qua một bảng trung gian.
 * Hệ quả là thêm một trạng thái ở backend sẽ làm `astro check` đỏ ngay tại đây — `ValidationStatus`
 * là union đóng, nên `validation.${s}` phải nằm trong `MessageKey` — thay vì rơi ra một chuỗi
 * rỗng lúc chạy.
 */
export function validationLabel(t: Translate, s: ValidationStatus): string {
    return t(`validation.${s}`);
}
