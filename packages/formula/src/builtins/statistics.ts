import { NA, isNA, normalize } from '../runtime/values.js';
import { asLength, at, type Context, type Implementation, type Value } from './context.js';
import { simple, wilder } from './smoothing.js';

/**
 * Population standard deviation over a rolling window.
 *
 * Population, not sample: the window *is* the whole set being described — the
 * last twenty bars, not a sample drawn from a larger population of bars — and
 * it is what AmiBroker's `StDev` and every Bollinger implementation use.
 * Dividing by `n - 1` here would put the bands in a slightly different place
 * than every chart a broker has compared against.
 */
export function deviation(
    context: Context,
    source: Value | null,
    length: number | null,
): Float64Array {
    const out = context.allocate();
    if (length === null) return out;

    for (let i = length - 1; i < context.length; i += 1) {
        context.step(length);

        let total = 0;
        let complete = true;
        for (let back = 0; back < length; back += 1) {
            const value = at(source, i - back);
            if (isNA(value)) {
                complete = false;
                break;
            }
            total += value;
        }
        if (!complete) continue;

        const mean = total / length;
        let squares = 0;
        for (let back = 0; back < length; back += 1) {
            const difference = at(source, i - back) - mean;
            squares += difference * difference;
        }
        out[i] = normalize(Math.sqrt(squares / length));
    }

    return out;
}

/** Bars back to the window's extreme. Zero means this bar holds it. */
function barsToExtreme(
    context: Context,
    source: Value | null,
    length: number | null,
    wantHighest: boolean,
): Float64Array {
    const out = context.allocate();
    if (length === null) return out;

    for (let i = length - 1; i < context.length; i += 1) {
        context.step(length);

        let best = NA;
        let bestBack = 0;
        let complete = true;

        for (let back = 0; back < length; back += 1) {
            const value = at(source, i - back);
            if (isNA(value)) {
                complete = false;
                break;
            }
            // Ties resolve to the most recent bar, which is what "bars since the
            // high" means to a reader looking at the right-hand edge.
            if (isNA(best) || (wantHighest ? value > best : value < best)) {
                best = value;
                bestBack = back;
            }
        }

        if (complete) out[i] = bestBack;
    }

    return out;
}

/**
 * Lambert's commodity channel index: how far the source is from its average,
 * in units of 0.015 mean absolute deviations. The deviation is from the
 * window's own mean, which is why it cannot be written as an `sma` of `abs`.
 */
function channelIndex(context: Context, source: Value | null, length: number | null): Float64Array {
    const out = context.allocate();
    if (length === null) return out;
    const mean = simple(context, source, length);

    for (let i = length - 1; i < context.length; i += 1) {
        context.step(length);
        const average = mean[i] ?? NA;
        if (isNA(average)) continue;
        let total = 0;
        for (let back = 0; back < length; back += 1)
            total += Math.abs(at(source, i - back) - average);
        const deviation = total / length;
        // A flat window is at its own average: zero, not a division by nothing.
        out[i] = deviation === 0 ? 0 : normalize((at(source, i) - average) / (0.015 * deviation));
    }

    return out;
}

/**
 * A running total, maximum or minimum that starts again on every bar where
 * `condition` holds: a session's volume-weighted price, a day's high so far.
 * Before the condition first holds there is nothing to start from.
 */
function since(
    context: Context,
    condition: Value | null,
    source: Value | null,
    reduce: (sofar: number, value: number) => number,
): Float64Array {
    const out = context.allocate();
    let sofar = NA;
    let started = false;

    for (let i = 0; i < context.length; i += 1) {
        context.step(1);
        const restart = at(condition, i);
        const value = at(source, i);
        if (!isNA(restart) && restart !== 0) {
            started = true;
            sofar = value;
        } else if (started && !isNA(value)) {
            sofar = isNA(sofar) ? value : reduce(sofar, value);
        }
        if (started && !isNA(sofar)) out[i] = normalize(sofar);
    }

    return out;
}

export const STATISTICS_BUILTINS: Readonly<Record<string, Implementation>> = {
    stdev: (context, args) => deviation(context, args[0] ?? null, asLength(args[1] ?? null, 1)),

    cci: (context, args) => channelIndex(context, args[0] ?? null, asLength(args[1] ?? null, 20)),

    sumSince: (context, args) =>
        since(context, args[0] ?? null, args[1] ?? null, (sofar, value) => sofar + value),
    highestSince: (context, args) => since(context, args[0] ?? null, args[1] ?? null, Math.max),
    lowestSince: (context, args) => since(context, args[0] ?? null, args[1] ?? null, Math.min),

    highestBars: (context, args) =>
        barsToExtreme(context, args[0] ?? null, asLength(args[1] ?? null, 1), true),

    lowestBars: (context, args) =>
        barsToExtreme(context, args[0] ?? null, asLength(args[1] ?? null, 1), false),

    cum: (context, args) => {
        const out = context.allocate();
        let total = 0;

        for (let i = 0; i < context.length; i += 1) {
            context.step(1);
            const value = at(args[0] ?? null, i);
            // A gap is a gap at that bar, but the running total keeps what it had:
            // restarting from zero would turn one missing bar into a cliff. Skipping
            // is also what leaves the leading bars absent until a value arrives.
            if (isNA(value)) continue;
            total += value;
            out[i] = normalize(total);
        }

        return out;
    },

    valueWhen: (context, args) => {
        const occurrence = asLength(args[2] ?? null, 1) ?? 1;
        const out = context.allocate();
        /** Bars where the condition held, most recent last. */
        const hits: number[] = [];

        for (let i = 0; i < context.length; i += 1) {
            context.step(1);
            const condition = at(args[0] ?? null, i);
            if (!isNA(condition) && condition !== 0) hits.push(i);

            const wanted = hits[hits.length - occurrence];
            if (wanted === undefined) continue;
            out[i] = at(args[1] ?? null, wanted);
        }

        return out;
    },

    barsSince: (context, args) => {
        const out = context.allocate();
        let last = -1;

        for (let i = 0; i < context.length; i += 1) {
            context.step(1);
            const condition = at(args[0] ?? null, i);
            if (!isNA(condition) && condition !== 0) last = i;
            // Absent until it has happened at all: zero would claim it just did.
            if (last >= 0) out[i] = i - last;
        }

        return out;
    },

    lastValue: (context, args) => {
        const source = args[0] ?? null;
        context.step(1);
        return context.length === 0 ? NA : at(source, context.length - 1);
    },

    barIndex: (context) => {
        const out = context.allocate();
        for (let i = 0; i < context.length; i += 1) out[i] = i;
        return out;
    },

    bbands: (context, args) => {
        const source = args[0] ?? null;
        const length = asLength(args[1] ?? null, 20);
        const multiple = at(args[2] ?? null, 0);
        const deviations = isNA(multiple) ? 2 : multiple;

        const middle = simple(context, source, length);
        const spread = deviation(context, source, length);

        const upper = context.allocate();
        const lower = context.allocate();
        for (let i = 0; i < context.length; i += 1) {
            context.step(1);
            const centre = middle[i] ?? NA;
            const width = spread[i] ?? NA;
            if (isNA(centre) || isNA(width)) continue;
            upper[i] = normalize(centre + deviations * width);
            lower[i] = normalize(centre - deviations * width);
        }

        return { upper, middle, lower };
    },
};

export { wilder };
