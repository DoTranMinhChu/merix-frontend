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
    /** Phiên đầu tiên sau `originSession`; dự báo được phát trong ngày này, trước 09:00. */
    forecastSession: string;
    /** 09:00 của phiên kế tiếp theo lịch nghỉ: từ lúc này phải có dự báo mới hơn. */
    staleFrom: string;
    issuedAt: string;
    items: M0Forecast[];
}

/** Con số "1 tuần tới" ở mọi nơi: bảng giá, dòng 1 tuần của trang mã và dãy số trên điện thoại. */
export const weekOf = (f: M0Forecasts): M0Forecast | undefined =>
    f.items.find((i) => i.target === 'T2' && i.horizonSessions === 5);

/**
 * Lớp của một khả năng tăng: `sig` khác mức nền (`hot` khi số viết ra từ 70%), `ok` đã kiểm chứng mà không khác mức nền.
 * Mức nền không có lớp nào, nên không bao giờ trông như một tín hiệu.
 */
export const chanceClass = (state: M0State | null, up: number | null): string =>
    state === 'SIGNAL'
        ? Math.round((up ?? 0) * 100) >= 70
            ? 'sig hot'
            : 'sig'
        : state === 'NO_SIGNAL'
          ? 'ok'
          : '';

/** `missed`: phiên hôm nay đã mở mà không có lượt phát nào. `old`: đã qua ngày ấy mà vẫn chưa có. */
export type M0Age = 'fresh' | 'old' | 'missed';

const HOUR = 3_600_000;

export function ageOf(staleFrom: string, now = Date.now()): M0Age {
    const late = now - Date.parse(staleFrom);
    // Từ 09:00 tới hết ngày là 15 giờ.
    return late < 0 ? 'fresh' : late < 15 * HOUR ? 'missed' : 'old';
}

/**
 * Đã tới 08:40 của phiên kế tiếp, nên máy chủ có thể đang có dự báo mới hơn. Chưa có lượt phát nào thì chỉ
 * trong giờ phát, 08:40 tới 09:00. Cuối tuần thì không.
 */
export function awaited(staleFrom: string | null | undefined, now = Date.now()): boolean {
    const vietnam = new Date(now + 7 * HOUR);
    if (vietnam.getUTCDay() % 6 === 0) return false;
    if (staleFrom) return now >= Date.parse(staleFrom) - HOUR / 3;
    return vietnam.getUTCHours() === 8 && vietnam.getUTCMinutes() >= 40;
}

/** Trang đang mở hỏi dự báo mới nhiều nhất năm phút một lần; bớt một giây cho đồng hồ của trình duyệt. */
export const ASK_MS = 299_000;
