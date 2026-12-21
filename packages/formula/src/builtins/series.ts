import { NA, fromBoolean, isNA, normalize } from '../runtime/values.js';
import {
    asLength,
    asScalar,
    at,
    map1,
    type Context,
    type Implementation,
    type Value,
} from './context.js';

/**
 * Read a bar back in time.
 *
 * A negative offset is refused here as well as in the checker. The checker can
 * only see offsets it can fold; this sees every one, and it is the last place
 * a formula could reach a bar that has not happened yet.
 */
export function reference(
    context: Context,
    source: Value | null,
    offset: Value | null,
): Float64Array {
    const out = context.allocate();
    const constant = typeof offset === 'number' ? offset : null;

    for (let i = 0; i < context.length; i += 1) {
        const back = constant ?? at(offset, i);
        if (isNA(back) || back < 0) continue;

        const index = i - Math.trunc(back);
        if (index < 0) continue;
        out[i] = at(source, index);
    }

    return out;
}

/** A rolling window, absent until it is full and wherever a bar is missing. */
function rolling(
    context: Context,
    source: Value | null,
    length: number | null,
    reduce: (values: readonly number[]) => number,
): Float64Array {
    const out = context.allocate();
    if (length === null) return out;

    const buffer: number[] = [];
    for (let i = 0; i < context.length; i += 1) {
        context.step(1);
        const value = at(source, i);
        buffer.push(value);
        if (buffer.length > length) buffer.shift();
        if (buffer.length < length) continue;
        // A window with a gap in it has no honest answer, so it has none.
        out[i] = buffer.some(isNA) ? NA : normalize(reduce(buffer));
    }

    return out;
}

function crossing(
    context: Context,
    a: Value | null,
    b: Value | null,
    upwards: boolean,
): Float64Array {
    const out = context.allocate();

    for (let i = 1; i < context.length; i += 1) {
        context.step(1);
        const now = at(a, i);
        const other = at(b, i);
        const before = at(a, i - 1);
        const otherBefore = at(b, i - 1);
        if (isNA(now) || isNA(other) || isNA(before) || isNA(otherBefore)) continue;

        out[i] = fromBoolean(
            upwards ? before <= otherBefore && now > other : before >= otherBefore && now < other,
        );
    }

    return out;
}

export const SERIES_BUILTINS: Readonly<Record<string, Implementation>> = {
    ref: (context, args) => reference(context, args[0] ?? null, args[1] ?? null),

    sum: (context, args) =>
        rolling(context, args[0] ?? null, asLength(args[1] ?? null, 1), (values) =>
            values.reduce((total, value) => total + value, 0),
        ),

    highest: (context, args) =>
        rolling(context, args[0] ?? null, asLength(args[1] ?? null, 1), (values) =>
            Math.max(...values),
        ),

    lowest: (context, args) =>
        rolling(context, args[0] ?? null, asLength(args[1] ?? null, 1), (values) =>
            Math.min(...values),
        ),

    change: (context, args) => {
        const length = asLength(args[1] ?? null, 1) ?? 1;
        const source = args[0] ?? null;
        const out = context.allocate();
        for (let i = length; i < context.length; i += 1) {
            context.step(1);
            const now = at(source, i);
            const before = at(source, i - length);
            out[i] = isNA(now) || isNA(before) ? NA : normalize(now - before);
        }
        return out;
    },

    crossover: (context, args) => crossing(context, args[0] ?? null, args[1] ?? null, true),
    crossunder: (context, args) => crossing(context, args[0] ?? null, args[1] ?? null, false),

    cross: (context, args) => {
        const up = crossing(context, args[0] ?? null, args[1] ?? null, true);
        const down = crossing(context, args[0] ?? null, args[1] ?? null, false);
        const out = context.allocate();
        for (let i = 0; i < context.length; i += 1) {
            context.step(1);
            const rose = up[i] ?? NA;
            const fell = down[i] ?? NA;
            // Absent where either direction could not be judged, so a crossing that
            // cannot be determined is not reported as one that did not happen.
            if (isNA(rose) || isNA(fell)) continue;
            out[i] = fromBoolean(rose !== 0 || fell !== 0);
        }
        return out;
    },

    iif: (context, args) => {
        const out = context.allocate();
        for (let i = 0; i < context.length; i += 1) {
            context.step(1);
            const condition = at(args[0] ?? null, i);
            if (isNA(condition)) continue;
            out[i] = at(condition !== 0 ? (args[1] ?? null) : (args[2] ?? null), i);
        }
        return out;
    },

    /**
     * A colour per bar.
     *
     * Its own form rather than `iif`, because `iif` is numeric: the IR carries
     * numbers and nothing else. A bar the condition could not decide about
     * gets no colour, which keeps the plot's own and does not flash.
     */
    colorWhen: (context, args, texts) => {
        const whenTrue = texts?.[1] ?? null;
        const whenFalse = texts?.[2] ?? null;
        const colors: (string | null)[] = new Array<string | null>(context.length).fill(null);

        for (let i = 0; i < context.length; i += 1) {
            context.step(1);
            const condition = at(args[0] ?? null, i);
            if (isNA(condition)) continue;
            colors[i] = condition !== 0 ? whenTrue : whenFalse;
        }

        return { colors };
    },

    /**
     * A series from another instrument, aligned by timestamp.
     *
     * By timestamp and never by index: the other instrument has its own
     * calendar, and aligning by position puts the wrong day's index beside
     * today's price — a relative-strength line that is quietly wrong.
     *
     * A missing foreign bar is absent, never the previous value carried
     * forward. Carrying forward invents data, and an indicator built on
     * invented data reports a move that did not happen.
     */
    foreign: (context, _args, texts) => {
        const out = context.allocate();

        const symbol = texts?.[0] ?? null;
        const field = texts?.[1] ?? 'close';
        const series = symbol === null ? undefined : context.foreign[symbol];
        // An instrument the host did not supply reads as absent — which is also
        // what one this caller may not read looks like.
        if (series === undefined) return out;

        const times = series['time'];
        const values = series[field];
        if (times === undefined || values === undefined) return out;

        // One pass over each, because both are sorted: the alternative is a
        // lookup per bar over a series that can be five years long.
        const ownTimes = context.bars.time;
        let other = 0;

        for (let i = 0; i < context.length; i += 1) {
            context.step(1);
            const want = ownTimes[i] ?? NA;
            if (isNA(want)) continue;

            while (other < times.length && (times[other] ?? NA) < want) other += 1;
            if (other >= times.length) break;
            if ((times[other] ?? NA) !== want) continue;

            out[i] = values[other] ?? NA;
        }

        return out;
    },

    na: (context, args) => {
        const out = context.allocate();
        for (let i = 0; i < context.length; i += 1) {
            context.step(1);
            out[i] = fromBoolean(isNA(at(args[0] ?? null, i)));
        }
        return out;
    },

    nz: (context, args) => {
        const replacement = asScalar(args[1] ?? null, 0);
        const fallback = isNA(replacement) ? NA : replacement;
        const out = context.allocate();
        for (let i = 0; i < context.length; i += 1) {
            context.step(1);
            const value = at(args[0] ?? null, i);
            out[i] = isNA(value) ? fallback : value;
        }
        return out;
    },
};

/** Exported for the indicators, which all start from a plain copy. */
export function copy(context: Context, source: Value | null): Float64Array {
    return map1(context, source, (value) => value);
}
