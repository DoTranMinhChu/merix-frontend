import type { Bar } from '@merix/chart';
import { stepMsFor } from './timeframes.js';

export const DAILY_TIMEFRAMES = ['1D', '1W', '1M'] as const;
export type DailyTimeframe = (typeof DAILY_TIMEFRAMES)[number];

export function isDailyTimeframe(tf: string): tf is DailyTimeframe {
    return (DAILY_TIMEFRAMES as readonly string[]).includes(tf);
}

/** `1D`/`1W`/`1M` hoặc khung tuỳ chỉnh dạng chuẩn: `3D`, `2W`, `6M`. */
export type ChartTimeframe = string;
export const TIMEFRAME_LIMITS = { D: 60, W: 52, M: 24 } as const;
type TimeframeUnitLetter = keyof typeof TIMEFRAME_LIMITS;

/**
 * `"3"` → `3D`, `" 2 w "` → `2W`, `"6m"` → `6M`; không đọc được hay quá giới hạn thì `null`. Số
 * trần là ngày; `m` là tháng.
 */
export function parseChartTimeframe(text: string): ChartTimeframe | null {
    const match = /^(\d+)\s*([dwm]?)$/iu.exec(text.trim());
    if (match === null) return null;
    const unit = (match[2]!.toUpperCase() || 'D') as TimeframeUnitLetter;
    const count = Number(match[1]);
    return count >= 1 && count <= TIMEFRAME_LIMITS[unit] ? `${count}${unit}` : null;
}

export function timeframeUnit(tf: ChartTimeframe): TimeframeUnitLetter {
    return tf.slice(-1) as TimeframeUnitLetter;
}

export function timeframeCount(tf: ChartTimeframe): number {
    return Number.parseInt(tf, 10);
}

/** `3D` → `1D`. */
export function baseTimeframe(tf: ChartTimeframe): DailyTimeframe {
    return `1${timeframeUnit(tf)}` as DailyTimeframe;
}

/** Tính cả giờ nghỉ: `1D` là 1440, một tháng coi là 30 ngày. */
export function timeframeMinutes(tf: ChartTimeframe): number {
    return (stepMsFor(baseTimeframe(tf)) / 60_000) * timeframeCount(tf);
}

const VN_OFFSET_MS = 7 * 3600 * 1000;
const DAY_MS = 86_400_000;

/** Đọc chữ của ngày là phần chậm nhất của việc dựng nến, mà mọi mã chung ngày giao dịch. */
const sessionTimes = new Map<string, number>();
/** Trần để chữ lạ gửi tới không làm bộ nhớ phình mãi. */
const MAX_SESSION_TIMES = 20_000;

/** Nửa đêm giờ Việt Nam (UTC+7) của ngày `YYYY-MM-DD`. */
export function sessionTime(date: string): number {
    const known = sessionTimes.get(date);
    if (known !== undefined) return known;
    const [y, m, d] = date.split('-').map(Number) as [number, number, number];
    const time = Date.UTC(y, m - 1, d) - VN_OFFSET_MS;
    if (sessionTimes.size >= MAX_SESSION_TIMES) sessionTimes.clear();
    sessionTimes.set(date, time);
    return time;
}

/** Đồng đổi sang nghìn đồng; điểm chỉ số giữ nguyên. */
export function toDisplayUnit(value: number, unit: 'VND' | 'POINT'): number {
    return unit === 'VND' ? value / 1000 : value;
}

export interface DailyBarsPayload {
    readonly unit: 'VND' | 'POINT';
    readonly bars: readonly {
        date: string;
        open: number;
        high: number;
        low: number;
        close: number;
        volume: number | null;
        ohlcFilled: boolean;
        ohlcSuspect?: boolean;
        openRaw?: number | null;
        highRaw?: number | null;
        lowRaw?: number | null;
        closeRaw?: number | null;
    }[];
}

export interface DailyBar extends Bar {
    readonly ohlcFilled: boolean;
    /** Có mặt khi giá mở hoặc đóng của nguồn nằm ngoài khoảng cao–thấp. */
    readonly ohlcSuspect?: true;
    readonly raw: {
        open: number | null;
        high: number | null;
        low: number | null;
        close: number | null;
    };
}

export function toDailyBars(payload: DailyBarsPayload): DailyBar[] {
    const unit = (v: number) => toDisplayUnit(v, payload.unit);
    // `null` là phiên không có giá gốc: giữ `null`, không đổi thành 0.
    const raw = (v: number | null | undefined) => (v == null ? null : unit(v));
    return payload.bars.map((b) => ({
        time: sessionTime(b.date),
        open: unit(b.open),
        // Nguồn có phiên cao nhất dưới giá mở cửa, và engine từ chối cả trang vì một nến như vậy:
        // nới cao/thấp cho bao thân nến.
        high: unit(Math.max(b.high, b.open, b.close)),
        low: unit(Math.min(b.low, b.open, b.close)),
        close: unit(b.close),
        ...(b.volume != null ? { volume: b.volume } : {}),
        isClosed: true,
        ohlcFilled: b.ohlcFilled,
        ...(b.ohlcSuspect ? { ohlcSuspect: true } : {}),
        raw: {
            open: raw(b.openRaw),
            high: raw(b.highRaw),
            low: raw(b.lowRaw),
            close: raw(b.closeRaw),
        },
    }));
}

/** Ngày giờ Việt Nam `YYYY-MM-DD` của một mốc epoch ms. */
export function sessionDate(time: number): string {
    return new Date(time + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/** Thứ Hai 03/01/2000 (số ngày từ 1970): mốc cố định của nhóm ngày và nhóm tuần. */
const MONDAY_2000 = Date.UTC(2000, 0, 3) / DAY_MS;

/**
 * Số thứ tự nhóm của `time` theo lịch giờ Việt Nam. Chỉ phụ thuộc `time`, không phụ thuộc các nến
 * khác: thêm nến ở cuối hay nối trang cũ vào đầu đều không dời ranh giới nhóm.
 */
function groupKey(time: number, tf: ChartTimeframe): number {
    const local = time + VN_OFFSET_MS;
    const n = timeframeCount(tf);
    const unit = timeframeUnit(tf);
    if (unit === 'M') {
        const d = new Date(local);
        return Math.floor(((d.getUTCFullYear() - 2000) * 12 + d.getUTCMonth()) / n);
    }
    const day = Math.floor(local / DAY_MS) - MONDAY_2000;
    const week = Math.floor(day / 7);
    // `nD` đếm ngày trong tuần (thứ Hai tới thứ Sáu), nên cuối tuần không làm nhóm thiếu phiên.
    const count = unit === 'W' ? week : week * 5 + Math.min(day - week * 7, 4);
    return Math.floor(count / n);
}

/** Nửa đêm giờ Việt Nam của ngày mở đầu nhóm chứa `time`; `1D` giữ nguyên `time`. */
export function periodStart(time: number, tf: ChartTimeframe): number {
    if (tf === '1D') return time;
    const first = groupKey(time, tf) * timeframeCount(tf);
    const unit = timeframeUnit(tf);
    if (unit === 'M') return Date.UTC(2000, first, 1) - VN_OFFSET_MS;
    const days = unit === 'W' ? first * 7 : Math.floor(first / 5) * 7 + (first % 5);
    return (MONDAY_2000 + days) * DAY_MS - VN_OFFSET_MS;
}

/** `first` là phiên đầu của nến gộp, `sessions` là số phiên của nó; `1D` không có hai trường này. */
export interface GroupedBar extends Bar {
    readonly first?: Bar & { readonly ohlcFilled?: boolean };
    readonly sessions?: number;
}

function merge(group: readonly Bar[]): GroupedBar {
    const withVolume = group.filter((b) => b.volume !== undefined);
    return {
        time: group[0]!.time,
        open: group[0]!.open,
        high: Math.max(...group.map((b) => b.high)),
        low: Math.min(...group.map((b) => b.low)),
        close: group[group.length - 1]!.close,
        ...(withVolume.length > 0 ? { volume: withVolume.reduce((s, b) => s + b.volume!, 0) } : {}),
        isClosed: true,
        first: group[0]!,
        sessions: group.length,
    };
}

/**
 * Gộp nến ngày (đã sắp tăng dần) theo khung; `1D` trả nguyên mảng. `time` là phiên đầu có trong
 * nhóm, không phải ngày mở đầu nhóm: nhóm có ngày nghỉ thì ít phiên hơn.
 */
export function aggregateBars(bars: readonly Bar[], tf: ChartTimeframe): GroupedBar[] {
    if (tf === '1D') return bars as GroupedBar[];
    const groups: Bar[][] = [];
    let lastKey: number | null = null;
    for (const b of bars) {
        const key = groupKey(b.time, tf);
        if (key !== lastKey) groups.push([]);
        groups[groups.length - 1]!.push(b);
        lastKey = key;
    }
    return groups.map(merge);
}
