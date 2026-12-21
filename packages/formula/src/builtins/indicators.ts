import { NA, isNA, normalize } from '../runtime/values.js';
import { asLength, at, type Context, type Implementation, type Value } from './context.js';
import { exponential, simple, wilder } from './smoothing.js';
import { trueRange } from './directional.js';

function weighted(context: Context, source: Value | null, length: number | null): Float64Array {
    const out = context.allocate();
    if (length === null) return out;

    const divisor = (length * (length + 1)) / 2;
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
            total += value * (length - back);
        }
        if (complete) out[i] = normalize(total / divisor);
    }

    return out;
}

/**
 * Wilder's relative strength.
 *
 * The two ends are stated rather than computed: a window of nothing but gains
 * divides by a zero average loss, and the answer there is 100, not infinity
 * and not a gap.
 */
function relativeStrength(
    context: Context,
    source: Value | null,
    length: number | null,
): Float64Array {
    const out = context.allocate();
    if (length === null || context.length <= length) return out;

    let gains = 0;
    let losses = 0;
    for (let i = 1; i <= length; i += 1) {
        const change = at(source, i) - at(source, i - 1);
        if (isNA(change)) return out;
        gains += Math.max(change, 0);
        losses += Math.max(-change, 0);
    }

    let averageGain = gains / length;
    let averageLoss = losses / length;
    out[length] = strengthIndex(averageGain, averageLoss);

    for (let i = length + 1; i < context.length; i += 1) {
        context.step(1);
        const change = at(source, i) - at(source, i - 1);
        if (isNA(change)) continue;

        averageGain = (averageGain * (length - 1) + Math.max(change, 0)) / length;
        averageLoss = (averageLoss * (length - 1) + Math.max(-change, 0)) / length;
        out[i] = strengthIndex(averageGain, averageLoss);
    }

    return out;
}

function strengthIndex(averageGain: number, averageLoss: number): number {
    if (averageLoss === 0) return averageGain === 0 ? 50 : 100;
    return normalize(100 - 100 / (1 + averageGain / averageLoss));
}

/**
 * Average true range.
 *
 * The first bar has no bar before it, so its true range is its own high less
 * its own low — the gap-aware terms need a previous close and there isn't one.
 */
export function averageTrueRange(context: Context, length: number | null): Float64Array {
    const out = context.allocate();
    if (length === null) return out;

    const range = trueRange(context);

    let total = 0;
    for (let i = 0; i < length; i += 1) {
        const value = range[i] ?? NA;
        if (isNA(value)) return out;
        total += value;
    }

    let average = total / length;
    out[length - 1] = normalize(average);

    for (let i = length; i < context.length; i += 1) {
        context.step(1);
        const value = range[i] ?? NA;
        if (isNA(value)) continue;
        average = (average * (length - 1) + value) / length;
        out[i] = normalize(average);
    }

    return out;
}

export const INDICATOR_BUILTINS: Readonly<Record<string, Implementation>> = {
    sma: (context, args) => simple(context, args[0] ?? null, asLength(args[1] ?? null, 1)),
    ema: (context, args) => exponential(context, args[0] ?? null, asLength(args[1] ?? null, 1)),
    wma: (context, args) => weighted(context, args[0] ?? null, asLength(args[1] ?? null, 1)),
    rsi: (context, args) =>
        relativeStrength(context, args[0] ?? null, asLength(args[1] ?? null, 1)),
    atr: (context, args) => averageTrueRange(context, asLength(args[0] ?? null, 1)),
    wilders: (context, args) => wilder(context, args[0] ?? null, asLength(args[1] ?? null, 1)),

    roc: (context, args) => {
        const length = asLength(args[1] ?? null, 1) ?? 1;
        const source = args[0] ?? null;
        const out = context.allocate();
        for (let index = length; index < context.length; index += 1) {
            context.step(1);
            const now = at(source, index);
            const before = at(source, index - length);
            // Division by zero is absence, which is what a percentage change from
            // nothing honestly is.
            if (isNA(now) || isNA(before) || before === 0) continue;
            out[index] = normalize((100 * (now - before)) / before);
        }
        return out;
    },

    momentum: (context, args) => {
        const length = asLength(args[1] ?? null, 1) ?? 1;
        const source = args[0] ?? null;
        const out = context.allocate();
        for (let index = length; index < context.length; index += 1) {
            context.step(1);
            const now = at(source, index);
            const before = at(source, index - length);
            if (isNA(now) || isNA(before)) continue;
            out[index] = normalize(now - before);
        }
        return out;
    },

    stochastic: (context, args) => {
        const kLength = asLength(args[0] ?? null, 14) ?? 14;
        const dLength = asLength(args[1] ?? null, 3) ?? 3;
        const smoothing = asLength(args[2] ?? null, 3) ?? 3;
        const { high, low, close } = context.bars;

        const raw = context.allocate();
        for (let index = kLength - 1; index < context.length; index += 1) {
            context.step(kLength);

            let top = NA;
            let bottom = NA;
            let complete = true;
            for (let back = 0; back < kLength; back += 1) {
                const barHigh = high[index - back] ?? NA;
                const barLow = low[index - back] ?? NA;
                if (isNA(barHigh) || isNA(barLow)) {
                    complete = false;
                    break;
                }
                top = isNA(top) ? barHigh : Math.max(top, barHigh);
                bottom = isNA(bottom) ? barLow : Math.min(bottom, barLow);
            }
            if (!complete) continue;

            const last = close[index] ?? NA;
            // A flat window has no range to place the close within, so there is no
            // percentage to report — not fifty, which would claim the middle.
            if (isNA(last) || top === bottom) continue;
            raw[index] = normalize((100 * (last - bottom)) / (top - bottom));
        }

        const k = smoothing <= 1 ? raw : simple(context, raw, smoothing);
        return { k, d: simple(context, k, dLength) };
    },

    macd: (context, args) => {
        const source = args[0] ?? null;
        const fast = asLength(args[1] ?? null, 12) ?? 12;
        const slow = asLength(args[2] ?? null, 26) ?? 26;
        const smoothing = asLength(args[3] ?? null, 9) ?? 9;

        const fastLine = exponential(context, source, fast);
        const slowLine = exponential(context, source, slow);

        const macd = context.allocate();
        for (let i = 0; i < context.length; i += 1) {
            context.step(1);
            const a = fastLine[i] ?? NA;
            const b = slowLine[i] ?? NA;
            macd[i] = isNA(a) || isNA(b) ? NA : normalize(a - b);
        }

        const signal = exponential(context, macd, smoothing);

        const histogram = context.allocate();
        for (let i = 0; i < context.length; i += 1) {
            context.step(1);
            const line = macd[i] ?? NA;
            const smooth = signal[i] ?? NA;
            histogram[i] = isNA(line) || isNA(smooth) ? NA : normalize(line - smooth);
        }

        return { macd, signal, histogram };
    },
};
