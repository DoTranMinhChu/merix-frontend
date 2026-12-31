/**
 * Dự báo phát trước giờ mở cửa: `GET /api/v1/m0-forecasts`. `contract.test.ts` đối chiếu với hợp đồng.
 * Tệp này nằm trong lượt tải đầu của trang mã: giữ nhỏ.
 */
import type { AssetRef } from './types';

export type M0State = 'ABSTAIN' | 'NOT_VALIDATED' | 'NO_SIGNAL' | 'SIGNAL';
export type M0AbstainReason =
    | 'PENDING_CORPORATE_ACTION'
    | 'NO_PRICE_AT_ORIGIN'
    | 'NOT_TRADED_AT_ORIGIN'
    | 'INSUFFICIENT_HISTORY'
    | 'RESUMED_AFTER_SUSPENSION'
    | 'MISSING_INPUT';

export interface M0Forecast {
    /** T2: từ giá mở cửa đầu tiên sau phiên gốc. T1: từ giá đóng cửa của phiên gốc. */
    target: 'T1' | 'T2';
    horizonSessions: number;
    targetDate: string;
    targetDateProjected: boolean;
    /** B2 là mức nền: tỉ lệ tăng trung bình trong quá khứ, không phải số của mô hình. */
    shown: 'M0' | 'B2';
    up: number | null;
    flat: number | null;
    down: number | null;
    /** Khoảng 90% của `up`; chỉ có khi `shown` là `M0` và khoảng ấy đáng tin. */
    low: number | null;
    high: number | null;
    state: M0State;
    abstainReason: M0AbstainReason | null;
    evidence: {
        stage0: string;
        deltaBrier: number | null;
        ciLow: number | null;
        ciHigh: number | null;
        period: string;
    } | null;
}

export interface M0Forecasts {
    asset: AssetRef;
    originSession: string;
    /** Luôn trong ngày của phiên đầu tiên sau `originSession`, trước 09:00. */
    issuedAt: string;
    items: M0Forecast[];
}

/** Con số "1 tuần tới" ở mọi nơi: bảng giá, dòng 1 tuần của trang mã và dãy số trên điện thoại. */
export const weekOf = (f: M0Forecasts): M0Forecast | undefined =>
    f.items.find((i) => i.target === 'T2' && i.horizonSessions === 5);

/**
 * Lớp của một khả năng tăng: `sig` khác mức nền (`hot` từ 70%), `ok` đã kiểm chứng mà không khác mức nền.
 * Mức nền không có lớp nào, nên không bao giờ trông như một tín hiệu.
 */
export const chanceClass = (state: M0State | null, up: number | null): string =>
    state === 'SIGNAL' ? ((up ?? 0) >= 0.7 ? 'sig hot' : 'sig') : state === 'NO_SIGNAL' ? 'ok' : '';

const vietnam = (at: number) => new Date(at + 7 * 3_600_000);

/** Ngày hôm nay khi thị trường đã mở cửa (từ 09:00, thứ Hai tới thứ Sáu), không thì `null`. */
export function openedToday(now: number): string | null {
    const vn = vietnam(now);
    return vn.getUTCDay() % 6 && vn.getUTCHours() >= 9 ? vn.toISOString().slice(0, 10) : null;
}

/** Phiên mà dự báo được phát ngay trước giờ mở cửa của nó. */
export const sessionOf = (f: M0Forecasts): string =>
    vietnam(Date.parse(f.issuedAt)).toISOString().slice(0, 10);

/** `missed`: hôm nay đã mở cửa mà không có lượt phát nào. `old`: đã có phiên mới hơn phiên của dự báo. */
export type M0Age = 'fresh' | 'old' | 'missed';

export function ageOf(f: M0Forecasts, marketDate: string | null, now = Date.now()): M0Age {
    const session = sessionOf(f);
    if (session < (openedToday(now) ?? '')) return 'missed';
    return session < (marketDate ?? '') ? 'old' : 'fresh';
}
