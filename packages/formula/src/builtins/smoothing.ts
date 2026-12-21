import { NA, isNA, normalize } from '../runtime/values.js';
import { at, type Context, type Value } from './context.js';

/**
 * The averages everything else is built from.
 *
 * Extracted because Bollinger needs the simple average, the directional index
 * needs Wilder's, and MACD needs the exponential one. Three copies of a
 * seeding rule is three chances for two indicators to disagree about where a
 * series starts.
 */

/** A simple average: absent until the window is full, absent where a bar is. */
export function simple(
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
        if (complete) out[i] = normalize(total / length);
    }

    return out;
}

/**
 * A recursive average, seeded with the simple one.
 *
 * `weight` is what separates the family: `2 / (n + 1)` is an exponential
 * average, `1 / n` is Wilder's. Seeding from the first full simple window
 * rather than from the first bar is what keeps two brokers comparing the same
 * indicator over different history from seeing different numbers.
 *
 * A gap produces a gap and the smoothing resumes from the last value it had —
 * restarting would re-seed the whole average from one missing bar.
 */
export function smoothed(
    context: Context,
    source: Value | null,
    length: number | null,
    weight: number,
): Float64Array {
    const out = context.allocate();
    if (length === null) return out;

    const seeded = simple(context, source, length);
    let previous = NA;

    for (let i = length - 1; i < context.length; i += 1) {
        context.step(1);
        const value = at(source, i);

        if (isNA(previous)) {
            previous = seeded[i] ?? NA;
            out[i] = previous;
            continue;
        }
        if (isNA(value)) continue;

        previous = normalize(value * weight + previous * (1 - weight));
        out[i] = previous;
    }

    return out;
}

export function exponential(
    context: Context,
    source: Value | null,
    length: number | null,
): Float64Array {
    return smoothed(context, source, length, length === null ? 0 : 2 / (length + 1));
}

/** Wilder's smoothing: the same recursion with `1 / n`. */
export function wilder(
    context: Context,
    source: Value | null,
    length: number | null,
): Float64Array {
    return smoothed(context, source, length, length === null ? 0 : 1 / length);
}
