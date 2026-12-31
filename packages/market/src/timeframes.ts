export const TIMEFRAMES = ['1m', '5m', '15m', '1H', '4H', '1D', '1W', '1M'] as const;

/** Hợp lệ khi `timeframeParts` đọc được. */
export type Timeframe = string;

export type TimeframeUnit = 'minute' | 'hour' | 'day' | 'week' | 'month';

export interface TimeframeParts {
    readonly count: number;
    readonly unit: TimeframeUnit;
}

const DAY_MS = 86_400_000;

/** Độ dài danh nghĩa: tháng coi là 30 ngày. */
const UNIT_MS: Readonly<Record<TimeframeUnit, number>> = {
    minute: 60_000,
    hour: 3_600_000,
    day: DAY_MS,
    week: 7 * DAY_MS,
    month: 30 * DAY_MS,
};

export const TIMEFRAME_STEP_MS: Readonly<Record<string, number>> = Object.fromEntries(
    TIMEFRAMES.map((timeframe) => [timeframe, stepOf(timeframeParts(timeframe)!)]),
);

function stepOf(parts: TimeframeParts): number {
    return parts.count * UNIT_MS[parts.unit];
}

/**
 * `null` khi không phải khung thời gian. `m` là phút, `M` là tháng; giờ, ngày, tuần viết hoa hay
 * thường đều được. Ngày, tuần, tháng chỉ nhận số 1.
 */
export function timeframeParts(timeframe: string): TimeframeParts | null {
    const match = /^(\d+)([mMhHdDwW])$/u.exec(timeframe.trim());
    if (match === null) return null;

    const count = Number(match[1]);
    if (!Number.isSafeInteger(count) || count < 1) return null;

    const letter = match[2]!;
    const unit: TimeframeUnit =
        letter === 'm'
            ? 'minute'
            : letter === 'M'
              ? 'month'
              : letter.toLowerCase() === 'h'
                ? 'hour'
                : letter.toLowerCase() === 'd'
                  ? 'day'
                  : 'week';

    if (count > 1 && (unit === 'day' || unit === 'week' || unit === 'month')) return null;
    return { count, unit };
}

/** Mili giây của một nến, tháng là danh nghĩa; 0 khi không đọc được khung. */
export function stepMsFor(timeframe: string): number {
    const parts = timeframeParts(timeframe);
    return parts === null ? 0 : stepOf(parts);
}
