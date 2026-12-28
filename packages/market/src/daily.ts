import type { Bar } from '@merix/chart';

/** Các khung thời gian MERIX có: chỉ có giá ngày, nên chỉ ngày/tuần/tháng. */
export const DAILY_TIMEFRAMES = ['1D', '1W', '1M'] as const;
export type DailyTimeframe = (typeof DAILY_TIMEFRAMES)[number];

export function isDailyTimeframe(tf: string): tf is DailyTimeframe {
    return (DAILY_TIMEFRAMES as readonly string[]).includes(tf);
}

/** Khung của một biểu đồ: `1D`/`1W`/`1M` hoặc khung tuỳ chỉnh `3D`, `2W`, `6M` (dạng chuẩn). */
export type ChartTimeframe = string;
/** Số lớn nhất mỗi đơn vị nhận được. */
export const TIMEFRAME_LIMITS = { D: 60, W: 52, M: 24 } as const;
type TimeframeUnitLetter = keyof typeof TIMEFRAME_LIMITS;

/**
 * Khung người dùng gõ, ra dạng chuẩn (`"3"` → `3D`, `" 2 w "` → `2W`, `"6m"` → `6M`), hoặc `null`.
 * Số trần là ngày; chữ `m` là tháng vì MERIX không có nến phút.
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

/** Khung ngày/tuần/tháng mà khung tuỳ chỉnh gộp từ đó: `3D` → `1D`. */
export function baseTimeframe(tf: ChartTimeframe): DailyTimeframe {
    return `1${timeframeUnit(tf)}` as DailyTimeframe;
}

const VN_OFFSET_MS = 7 * 3600 * 1000;
const DAY_MS = 86_400_000;

/** Nửa đêm giờ Việt Nam (UTC+7) của ngày giao dịch `YYYY-MM-DD`. */
export function sessionTime(date: string): number {
    const [y, m, d] = date.split('-').map(Number) as [number, number, number];
    return Date.UTC(y, m - 1, d) - VN_OFFSET_MS;
}

/** Cổ phiếu API trả theo đồng, hiển thị theo nghìn đồng; chỉ số giữ nguyên điểm. */
export function toDisplayUnit(value: number, unit: 'VND' | 'POINT'): number {
    return unit === 'VND' ? value / 1000 : value;
}

/** Khoá nhóm theo lịch giờ Việt Nam: thứ Hai đầu tuần, hoặc tháng dương lịch. */
function groupKey(time: number, tf: '1W' | '1M'): number {
    const local = time + VN_OFFSET_MS;
    if (tf === '1M') {
        const d = new Date(local);
        return d.getUTCFullYear() * 12 + d.getUTCMonth();
    }
    const day = Math.floor(local / DAY_MS);
    // Ngày 0 (01/01/1970) là thứ Năm, nên (day + 3) % 7 = 0 ứng với thứ Hai.
    return day - ((day + 3) % 7);
}

/**
 * Nửa đêm giờ Việt Nam của thứ Hai đầu tuần, hay ngày 1 của tháng, chứa `time`; `1D` giữ nguyên.
 * Nến gộp lấy `time` của phiên đầu kỳ, nên mốc này không muộn hơn nến của kỳ đó.
 */
export function periodStart(time: number, tf: DailyTimeframe): number {
    if (tf === '1D') return time;
    const key = groupKey(time, tf);
    const day = tf === '1M' ? Date.UTC(Math.floor(key / 12), key % 12, 1) : key * DAY_MS;
    return day - VN_OFFSET_MS;
}

function merge(group: readonly Bar[]): Bar {
    const first = group[0]!;
    const withVolume = group.filter((b) => b.volume !== undefined);
    return {
        time: first.time,
        open: first.open,
        high: Math.max(...group.map((b) => b.high)),
        low: Math.min(...group.map((b) => b.low)),
        close: group[group.length - 1]!.close,
        ...(withVolume.length > 0 ? { volume: withVolume.reduce((s, b) => s + b.volume!, 0) } : {}),
        isClosed: true,
    };
}

/** Gộp nến ngày (đã sắp tăng dần) thành tuần/tháng; `1D` trả nguyên mảng. */
export function aggregateBars(bars: readonly Bar[], tf: DailyTimeframe): Bar[] {
    if (tf === '1D') return bars as Bar[];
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
