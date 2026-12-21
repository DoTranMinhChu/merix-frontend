import { NA, isNA, normalize } from '../runtime/values.js';
import { asLength, asScalar, type Context, type Implementation } from './context.js';
import { averageTrueRange } from './indicators.js';

/**
 * Trailing stops: lines that follow the trend and flip side when price
 * crosses them. Each bar's value depends on the previous bar's, which the
 * language cannot say (a name is assigned once), so they are builtins.
 */

/**
 * SuperTrend (Olivier Seban): a band `factor` ATRs either side of the bar's
 * midpoint, ratcheting toward price and flipping when a close crosses it.
 * `direction` is 1 in an uptrend (the line under price), -1 in a downtrend.
 * As Pine's `ta.supertrend`: it starts down, and a band holds while the
 * previous close is on or inside it.
 */
function superTrend(
    context: Context,
    factor: number,
    length: number | null,
): { line: Float64Array; direction: Float64Array } {
    const line = context.allocate();
    const direction = context.allocate();
    if (length === null || isNA(factor)) return { line, direction };

    const { high, low, close } = context.bars;
    const atr = averageTrueRange(context, length);
    let lower = NA;
    let upper = NA;
    let trend = -1;

    for (let i = 0; i < context.length; i += 1) {
        context.step(1);
        const range = atr[i] ?? NA;
        const mid = ((high[i] ?? NA) + (low[i] ?? NA)) / 2;
        if (isNA(range) || isNA(mid)) continue;

        const previousClose = i === 0 ? NA : (close[i - 1] ?? NA);
        let nextLower = mid - factor * range;
        let nextUpper = mid + factor * range;
        // The band only tightens while the trend holds; a close through it lets go.
        if (!isNA(lower) && !isNA(previousClose) && previousClose >= lower) {
            nextLower = Math.max(nextLower, lower);
        }
        if (!isNA(upper) && !isNA(previousClose) && previousClose <= upper) {
            nextUpper = Math.min(nextUpper, upper);
        }

        const now = close[i] ?? NA;
        if (!isNA(lower)) {
            if (trend === 1 && now < nextLower) trend = -1;
            else if (trend === -1 && now > nextUpper) trend = 1;
        }
        lower = nextLower;
        upper = nextUpper;
        line[i] = normalize(trend === 1 ? lower : upper);
        direction[i] = trend;
    }

    return { line, direction };
}

/**
 * Wilder's parabolic stop and reverse. Starts long; the acceleration factor
 * steps by `increment` at each new extreme up to `maximum`, and a bar that
 * pierces the stop reverses it to the extreme of the trend just ended. The
 * stop never enters the last two bars' range.
 */
function parabolic(
    context: Context,
    start: number,
    increment: number,
    maximum: number,
): Float64Array {
    const out = context.allocate();
    if (isNA(start) || isNA(increment) || isNA(maximum) || context.length < 2) return out;

    const { high, low } = context.bars;
    let long = true;
    let acceleration = start;
    let extreme = high[0] ?? NA;
    let stop = low[0] ?? NA;
    if (isNA(extreme) || isNA(stop)) return out;

    for (let i = 1; i < context.length; i += 1) {
        context.step(1);
        const barHigh = high[i] ?? NA;
        const barLow = low[i] ?? NA;
        if (isNA(barHigh) || isNA(barLow)) continue;

        let next = stop + acceleration * (extreme - stop);
        const before = Math.max(0, i - 2);
        if (long) {
            next = Math.min(next, low[i - 1] ?? next, low[before] ?? next);
            if (barLow < next) {
                long = false;
                // Never inside the bar that reversed it, should it have made a new high too.
                next = Math.max(extreme, barHigh);
                extreme = barLow;
                acceleration = start;
            } else if (barHigh > extreme) {
                extreme = barHigh;
                acceleration = Math.min(maximum, acceleration + increment);
            }
        } else {
            next = Math.max(next, high[i - 1] ?? next, high[before] ?? next);
            if (barHigh > next) {
                long = true;
                next = Math.min(extreme, barLow);
                extreme = barHigh;
                acceleration = start;
            } else if (barLow < extreme) {
                extreme = barLow;
                acceleration = Math.min(maximum, acceleration + increment);
            }
        }
        stop = next;
        out[i] = normalize(stop);
    }

    return out;
}

export const STOP_BUILTINS: Readonly<Record<string, Implementation>> = {
    supertrend: (context, args) =>
        superTrend(context, asScalar(args[0] ?? null, 3), asLength(args[1] ?? null, 10)),
    sar: (context, args) =>
        parabolic(
            context,
            asScalar(args[0] ?? null, 0.02),
            asScalar(args[1] ?? null, 0.02),
            asScalar(args[2] ?? null, 0.2),
        ),
};
