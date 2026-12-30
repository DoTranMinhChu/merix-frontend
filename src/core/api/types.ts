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
import type { MessageKey, Translate } from '@core/i18n';

/** Cap tai san. SCREAMING_SNAKE theo ADR-019, khop enum `asset_level` cua Postgres. */
export type AssetLevel = 'MARKET' | 'SECTOR' | 'STOCK';

export type ValidationStatus =
    | 'NOT_VALIDATED'
    | 'BASELINE_ONLY'
    | 'VALIDATED_EXPLORATORY'
    | 'VALIDATED_PROSPECTIVE'
    | 'DEGRADED';

export type PredictionStatus = 'LIVE' | 'STALE' | 'UNAVAILABLE' | 'ABSTAINED';

export type AbstainReason =
    | 'INSUFFICIENT_HISTORY'
    | 'LOW_COVERAGE'
    | 'INSUFFICIENT_TRAINING_DATA'
    | 'PENDING_CORPORATE_ACTION'
    | 'CALIBRATION_DEGRADED'
    | 'TARGET_SESSION_UNKNOWN'
    | 'NO_PARENT_SERIES'
    | 'TARGET_AXIS_MISMATCH'
    | 'NO_PRICE_AT_ORIGIN';

/**
 * Con so `probabilityUp` tra loi cau hoi nao. Chuoi chinh xac cua backend
 * (`merix_registry::TargetDefinition`, qua `merix_plugins::engines`).
 *
 * Hop dong KHAI NO LA MOT ENUM (`components.schemas.TargetDefinition` trong
 * `contracts/openapi.json`), nen mot lan doi ten o backend lam `npm run check:contract` do va lam
 * phep doi chieu trong `types.test.ts` do. Truoc day hop dong khai `{"type":"string"}`: hinh dang
 * cua mot chuoi tu do khong doi khi gia tri doi, nen khong CI nao bat duoc.
 *
 * Gia tri la khong biet thi `describeHorizon` (target.ts) khong duoc noi "xac suat tang".
 */
export type TargetDefinition =
    | 'LOG_RETURN_ABSOLUTE_TOTAL_RETURN'
    | 'LOG_RETURN_RELATIVE_TO_MARKET'
    | 'LOG_RETURN_RELATIVE_TO_SECTOR';

/** Tham chieu tai san trong phan hoi du bao. Gon hon ban ghi `asset` day du. */
export interface AssetRef {
    level: AssetLevel;
    symbol: string;
    name: string;
    exchange: string | null;
}

/**
 * Hai bien khoang tin cay 95% cua Brier skill, don vi DIEM PHAN TRAM.
 *
 * Day la thu dai "khong co tin hieu" duoc suy ra tu do (`target.ts::noSignalBand`). Ca hai bien
 * deu co the `null` — khong co khoang nao, chu khong phai mot khoang rong vo han.
 */
export interface SkillInterval {
    ciLow: number | null;
    ciHigh: number | null;
    /**
     * Brier cua baseline tren chinh cac cap da dung de dung khoang tren — mau so that cua phep
     * doi "hieu Brier ↔ phan tram skill".
     *
     * `null`/vang nghia la chua do duoc, va `noSignalBand` khi do dung can tren `0,25`.
     */
    baselineBrier?: number | null;
    /**
     * Bang chung nay co noi ve ma dang xem khong. Co mat o **snapshot**; o duong chi tiet thi
     * cho dung de doc la `HorizonEvidence.population.includesThisAsset`.
     */
    includesThisAsset?: boolean | null;
}

/** Mot o cua duong hieu chinh. `observedRate` la `null` khi `n === 0`. */
export interface ReliabilityBin {
    pLow: number;
    pHigh: number;
    n: number;
    /** `null` khi `n === 0`. KHONG BAO GIO duoc suy tu o ben canh. */
    observedRate: number | null;
}

/** Nhom ma ma bang chung duoc do tren do — dem tu du lieu, khong phai mot cau viet san. */
export interface EvidencePopulation {
    assetLevel: AssetLevel;
    assetCount: number;
    from: string;
    to: string;
    /** `false` nghia la bang chung KHONG noi ve ma dang xem. */
    includesThisAsset: boolean;
}

/**
 * Bang chung do duoc cua CHINH mot ky han. Ban thiet ke §10: no nam canh con so.
 *
 * `scoredCount` khong phai luong bang chung — cac lan cham chong lan nhau theo ky han. Luong
 * bang chung la `independentSessions`.
 */
export interface HorizonEvidence extends SkillInterval {
    brierSkill: number | null;
    scoredCount: number;
    independentSessions: number | null;
    trialsBefore: number;
    period: string;
    reliabilityBins: ReliabilityBin[];
    population: EvidencePopulation;
}

export interface HorizonForecast {
    horizonSessions: number;
    /** Mot ky han co the xuat hien HAI lan voi muc tieu khac nhau; luon chon theo ca hai. */
    targetDefinition: TargetDefinition;
    /** Per-horizon evidence; optional while older API servers are upgraded. */
    asOf?: string;
    dataThrough?: string;
    modelVersion?: string;
    validationStatus?: ValidationStatus;
    predictionStatus: PredictionStatus;
    /** `null` khi khong phat duoc. KHONG BAO GIO la 0.5 de thay cho "khong biet". */
    probabilityUp: number | null;
    /** PHAN BU cua `probabilityUp`, **gom ca gia di ngang**. Khong phai xac suat giam. */
    probabilityNotUp: number | null;
    targetDate: string | null;
    /** `true` khi phiên đích chưa diễn ra: ngày là ước lượng, lịch nghỉ công bố sau có thể dời nó. */
    targetDateProjected: boolean;
    abstainReason: AbstainReason | null;
    /** Bang chung cua CHINH ky han nay. `null` khi chua do duoc ky han nay. */
    evidence?: HorizonEvidence | null;
}

export interface ForecastResponse {
    asset: AssetRef;
    asOf: string;
    dataThrough: string;
    /** `{ho mo hinh}.{phien ban tap feature}` — phan dung chung cho moi ky han. */
    modelVersion: string;
    validationStatus: ValidationStatus;
    disclaimer: string;
    horizons: HorizonForecast[];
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
 * Những kỳ hạn có một tên gọi quen thuộc.
 *
 * Giá trị là **khoá dịch**, không phải chữ hiển thị (ADR-035). Một kỳ hạn không có trong bảng
 * này vẫn hiển thị được — [`horizonLabel`] rơi về "N phiên" — nên thêm kỳ hạn mới ở backend
 * không làm vỡ giao diện.
 */
const NAMED_HORIZONS = {
    1: 'horizon.1',
    5: 'horizon.5',
    21: 'horizon.21',
    63: 'horizon.63',
    252: 'horizon.252',
} as const satisfies Record<number, MessageKey>;

/**
 * Chỉ `VALIDATED_PROSPECTIVE` được miễn cảnh báo — khớp `ValidationStatus::requires_warning` ở
 * backend. `classify` coi cả kiểm chứng sơ bộ là "đã kiểm chứng", nên chỗ hiển thị phải hỏi thêm
 * hàm này để không đọc một dòng sơ bộ thành "Đã kiểm chứng".
 */
export function requiresWarning(s: ValidationStatus): boolean {
    return s !== 'VALIDATED_PROSPECTIVE';
}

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

/**
 * Lý do không phát dự báo. Cùng khuôn với [`validationLabel`]. `relative`: dòng so với thị trường
 * hay ngành, nơi bên thiếu giá có thể là chỉ số so sánh chứ không phải mã.
 */
export function abstainLabel(
    t: Translate,
    r: AbstainReason | null | undefined,
    relative = false,
): string {
    if (relative && r === 'NO_PRICE_AT_ORIGIN') return t('abstain.noPriceRelative');
    return r ? t(`abstain.${r}`) : t('abstain.unknown');
}

/** Kỳ hạn bằng lời thường. Chỗ hiện kèm số phiên (`horizon.sessions`): "1 tháng" không phải tháng dương lịch. */
export function horizonLabel(t: Translate, h: number): string {
    const key = (NAMED_HORIZONS as Record<number, MessageKey | undefined>)[h];
    return key ? t(key) : t('horizon.sessions', h);
}
