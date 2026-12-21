/**
 * The timeframes the terminal offers, and how long one bar of each covers.
 *
 * In a module of its own because the exchange calendar and the feed both need
 * it and neither owns it. Keeping it in the feed made the calendar import its
 * own caller, which is a cycle — and the way that cycle announced itself was a
 * constant being read before it had a value.
 */

/** The ladder a chart opens with. Not the only timeframes there are. */
export const TIMEFRAMES = ['1m', '5m', '15m', '1H', '4H', '1D', '1W', '1M'] as const;

/**
 * Any timeframe, written the way a reader says it.
 *
 * A string rather than the ladder's union: `45m` and `3h` are ordinary
 * requests, and a closed set is the terminal telling a broker how to look at
 * the market. What makes a string valid is `timeframeParts` being able to
 * read it, which is one function rather than a type.
 */
export type Timeframe = string;

/** What a timeframe counts in. A month is a calendar unit, not a length. */
export type TimeframeUnit = 'minute' | 'hour' | 'day' | 'week' | 'month';

export interface TimeframeParts {
    readonly count: number;
    readonly unit: TimeframeUnit;
}

const DAY_MS = 86_400_000;

/**
 * Nominal lengths. A month's thirty days are for ordering and for "is this
 * daily or longer"; where a month starts and ends is the calendar's to say.
 */
const UNIT_MS: Readonly<Record<TimeframeUnit, number>> = {
    minute: 60_000,
    hour: 3_600_000,
    day: DAY_MS,
    week: 7 * DAY_MS,
    month: 30 * DAY_MS,
};

/**
 * Exported because the formula runtime's `interval()` would otherwise have to
 * infer it from the gap between two bars, which is wrong on the first bar after
 * a holiday and on any series that starts mid-week.
 */
export const TIMEFRAME_STEP_MS: Readonly<Record<string, number>> = Object.fromEntries(
    TIMEFRAMES.map((timeframe) => [timeframe, stepOf(timeframeParts(timeframe)!)]),
);

function stepOf(parts: TimeframeParts): number {
    return parts.count * UNIT_MS[parts.unit];
}

/**
 * A timeframe's count and unit, or null when it is not one.
 *
 * Case matters for one letter only: `m` is a minute and `M` a month, as on
 * every terminal that offers a monthly chart. Hours, days and weeks read in
 * either case. A day, week or month is one of them: a "2D" bar needs an
 * anchor the calendar does not have, and drawing daily bars under its name
 * would be a chart labelled with something it is not.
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

/**
 * How long one bar of a timeframe covers — nominally, for a month.
 *
 * Parsed rather than looked up, so a timeframe a reader typed works
 * everywhere one off the ladder does. Zero for something unreadable, which
 * every caller already treats as "no interval" — the alternative is throwing
 * from inside a render pass.
 */
export function stepMsFor(timeframe: string): number {
    const parts = timeframeParts(timeframe);
    return parts === null ? 0 : stepOf(parts);
}
