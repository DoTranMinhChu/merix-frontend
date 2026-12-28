import type { DrawingProjection } from './projection.js';
import type { DrawingAnchor, DrawingKind } from './types.js';
import type { BarSource } from '../renderer/volume-profile.js';
import { numberFormat } from '../renderer/intl.js';

/**
 * What a measuring tool says.
 *
 * Separated from drawing because the numbers are the point. A reader uses an
 * info line to answer "how far, how long, how much per cent", and a position
 * tool to answer "what am I risking to make what" — and both answers have to
 * be checkable without a canvas.
 */

/** Bars between two anchors, as the projection counts them. */
export function barsBetween(
    from: DrawingAnchor,
    to: DrawingAnchor,
    projection: DrawingProjection,
): number {
    return Math.abs(projection.timeToIndex(to.time) - projection.timeToIndex(from.time));
}

/**
 * The percentage move between two prices, or null.
 *
 * Null from zero: there is no percentage of nothing, and reporting one would
 * be a number made up on the spot.
 */
export function percentBetween(from: number, to: number): number | null {
    if (from === 0) return null;
    return ((to - from) / Math.abs(from)) * 100;
}

/** The tools that measure a range, whose numbers a host may show elsewhere. */
export const MEASURE_KINDS: ReadonlySet<DrawingKind> = new Set([
    'priceRange',
    'dateRange',
    'dateAndPriceRange',
]);

/** A range measured: the move in price, as a percentage, and in bars. */
export interface Measurement {
    readonly kind: DrawingKind;
    readonly move: number;
    readonly percent: number | null;
    readonly bars: number;
}

export function measurement(
    kind: DrawingKind,
    from: DrawingAnchor,
    to: DrawingAnchor,
    projection: DrawingProjection,
): Measurement {
    return {
        kind,
        move: to.price - from.price,
        percent: percentBetween(from.price, to.price),
        bars: Math.round(barsBetween(from, to, projection)),
    };
}

function format(value: number, locale: string, decimals = 2): string {
    return numberFormat(locale, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    }).format(value);
}

/**
 * The info line's readout: how far, how long, how much per cent.
 *
 * One string, because it is drawn as one label and a caller that had to
 * assemble it would be a second place for the format to drift.
 */
export function infoLineReadout(
    from: DrawingAnchor,
    to: DrawingAnchor,
    projection: DrawingProjection,
    locale: string,
): string {
    const move = to.price - from.price;
    const bars = Math.round(barsBetween(from, to, projection));
    const percent = percentBetween(from.price, to.price);

    const parts = [
        `${move >= 0 ? '+' : ''}${format(move, locale)}`,
        percent === null ? null : `${percent >= 0 ? '+' : ''}${format(percent, locale)}%`,
        `${bars}`,
    ];

    return parts.filter((part) => part !== null).join('  ');
}

export interface PositionReadout {
    readonly risk: number;
    readonly reward: number;
    /** Reward over risk, or null when there is no risk to divide by. */
    readonly ratio: number | null;
}

/**
 * What a position tool measures.
 *
 * Risk and reward are distances, so both are positive whichever way the
 * trade points: a short whose stop is above its entry is risking that gap,
 * not minus that gap, and a tool that reported negatives would work for one
 * direction only.
 */
export function positionReadout(
    entry: DrawingAnchor,
    stop: DrawingAnchor,
    target: DrawingAnchor,
): PositionReadout {
    const risk = Math.abs(entry.price - stop.price);
    const reward = Math.abs(target.price - entry.price);

    return {
        risk,
        reward,
        // A stop at the entry is not a trade with infinite reward; it is a
        // drawing nobody has finished.
        ratio: risk === 0 ? null : reward / risk,
    };
}

/** The label a range tool prints, for whichever of the three it is. */
export function rangeReadout(
    kind: DrawingKind,
    from: DrawingAnchor,
    to: DrawingAnchor,
    projection: DrawingProjection,
    locale: string,
): string {
    const bars = Math.round(barsBetween(from, to, projection));
    const move = to.price - from.price;
    const percent = percentBetween(from.price, to.price);

    const price =
        percent === null
            ? `${move >= 0 ? '+' : ''}${format(move, locale)}`
            : `${move >= 0 ? '+' : ''}${format(move, locale)}  ${percent >= 0 ? '+' : ''}${format(percent, locale)}%`;

    if (kind === 'priceRange') return price;
    if (kind === 'dateRange') return `${bars}`;
    return `${price}  ${bars}`;
}

/**
 * The angle a trend line is drawn at, in whole degrees.
 *
 * Read from the pixels it is drawn at, not from time and price: a chart's
 * two axes have no shared unit, so "the angle between a day and a dong"
 * means nothing. What a reader calls the angle is the one the line makes on
 * their own screen, and that is a fact about the pixels, which moves with
 * every zoom exactly as the line drawn on top of it does.
 *
 * Negated from the usual direction: screen y grows downward, and a line
 * rising to the right should read as a positive angle the way it would on
 * paper.
 */
export function angleDegrees(from: { x: number; y: number }, to: { x: number; y: number }): number {
    return Math.round((Math.atan2(from.y - to.y, to.x - from.x) * 180) / Math.PI);
}

/** A Cypher's three ratios; null where the move it is measured against is nothing. */
export interface CypherRatios {
    /** B's retracement of XA (a Cypher wants 0.382 to 0.618). */
    readonly ab: number | null;
    /** C's reach from X, as a multiple of XA (1.272 to 1.414). */
    readonly xc: number | null;
    /** D's retracement of XC (0.786). */
    readonly cd: number | null;
}

/** The ratios a Cypher pattern is read by, from its five anchors' prices. */
export function cypherRatios(anchors: readonly DrawingAnchor[]): CypherRatios {
    const [x, a, b, c, d] = anchors.map((anchor) => anchor.price) as [
        number,
        number,
        number,
        number,
        number,
    ];
    const ratio = (part: number, whole: number): number | null =>
        whole === 0 ? null : Math.abs(part) / Math.abs(whole);
    return { ab: ratio(b - a, a - x), xc: ratio(c - x, a - x), cd: ratio(d - c, c - x) };
}

/**
 * Whether two points make a forecast: a target on a later bar than its
 * source, at another price. One drawn backwards, or calling for no move,
 * says nothing a bar could prove or disprove.
 */
export function isForecast(
    source: DrawingAnchor,
    target: DrawingAnchor,
    projection: DrawingProjection,
): boolean {
    return (
        Math.round(projection.timeToIndex(target.time)) >
            Math.round(projection.timeToIndex(source.time)) && target.price !== source.price
    );
}

/** How a forecast went: reached, its target's bar closed short of it, or still open. */
export type ForecastOutcome = 'success' | 'failure' | 'pending';

/**
 * Whether the market reached a forecast's target price after its source bar
 * and by its target's bar: up to a high at or over it, down to a low at or
 * under it. It has failed only once the target's bar has closed without; a
 * target on a bar still to come (or forming) is pending.
 */
export function forecastOutcome(
    source: DrawingAnchor,
    target: DrawingAnchor,
    bars: BarSource,
    projection: Pick<DrawingProjection, 'timeToIndex'>,
): ForecastOutcome {
    const from = Math.round(projection.timeToIndex(source.time));
    const to = Math.round(projection.timeToIndex(target.time));
    // One saved before isForecast was the rule decides nothing either.
    if (!(to > from) || target.price === source.price) return 'pending';
    const up = target.price >= source.price;
    const last = Math.min(to, bars.length - 1);
    for (let index = Math.max(0, from + 1); index <= last; index += 1) {
        const bar = bars.at(index)!;
        if (up ? bar.high >= target.price : bar.low <= target.price) return 'success';
    }
    return to < bars.length && bars.at(to)!.isClosed ? 'failure' : 'pending';
}
