import type { BarField } from '../ir.js';
import { DIAGNOSTIC_CODES } from '../diagnostics.js';
import { BudgetExceeded, type Budget } from '../runtime/budget.js';
import { createClock, type Clock } from '../runtime/clock.js';
import { NA, createSeries, isNA, normalize } from '../runtime/values.js';

/**
 * What a built-in may be handed and may return.
 *
 * A scalar stands for itself at every bar — that is broadcasting, and it is
 * why `close + 1` needs no special case. A record is the one shape with more
 * than one answer per bar, which `macd` needs and nothing else does yet.
 */
export type Value = number | Float64Array | Readonly<Record<string, Float64Array>>;

export interface Context {
    readonly length: number;
    readonly bars: Readonly<Record<BarField, Float64Array>>;
    /**
     * The exchange's clock.
     *
     * Carried on the context rather than looked up per call, because every time
     * function needs the same one and a second instance would cache the same
     * offsets twice.
     */
    readonly clock: Clock;
    /** Minutes per bar, when the host said. Null when it did not. */
    readonly intervalMinutes: number | null;
    /**
     * Other instruments the host supplied, by symbol.
     *
     * Supplied rather than fetched: the runtime has no network and no
     * database, and the host is the only party that knows which instruments
     * this caller may read. An instrument that is absent reads as absent,
     * which is also what a refused one looks like.
     */
    readonly foreign: Readonly<Record<string, Readonly<Record<string, readonly number[]>>>>;
    /** A fresh series of gaps, charged to the budget. */
    allocate(): Float64Array;
    /** Charge for work done, so a long series costs more than a short one. */
    step(count: number): void;
}

/**
 * A colour per bar.
 *
 * Declared here rather than in the interpreter so a builtin can name it as
 * its result. The IR carries numbers; this is the one thing it carries that
 * is not one, and it exists because a colour is not a number that happens to
 * look like one.
 */
export type ColorSeries = { readonly colors: readonly (string | null)[] };

export type Implementation = (
    context: Context,
    args: readonly (Value | null)[],
    /** Text arguments, for the few builtins that take them. */
    texts?: readonly (string | null)[],
) => Value | ColorSeries;

/** The exchange the platform serves. A host may name another. */
export const DEFAULT_TIME_ZONE = 'Asia/Ho_Chi_Minh';

export interface ContextOptions {
    /** Other instruments the host supplied, by symbol. */
    readonly foreign?: Readonly<Record<string, Readonly<Record<string, readonly number[]>>>>;
    readonly timeZone?: string;
    readonly intervalMinutes?: number | null;
}

export function makeContext(
    length: number,
    bars: Readonly<Record<BarField, Float64Array>>,
    budget: Budget,
    options: ContextOptions = {},
): Context {
    return {
        length,
        bars,
        clock: createClock(options.timeZone ?? DEFAULT_TIME_ZONE),
        intervalMinutes: options.intervalMinutes ?? null,
        foreign: options.foreign ?? {},
        allocate(): Float64Array {
            budget.allocate(1);
            budget.step(length);
            return createSeries(length);
        },
        step(count: number): void {
            budget.step(count);
        },
    };
}

/** The value at one bar, whether the argument is a series or a scalar. */
export function at(value: Value | null, index: number): number {
    if (value === null) return NA;
    if (typeof value === 'number') return value;
    if (value instanceof Float64Array) return value[index] ?? NA;
    return NA;
}

/**
 * A scalar argument — a length, a multiplier — or absence if there is none.
 *
 * A series only gets here through a helper function, past the checker. Taking its
 * first bar would let the answer depend on how much history is loaded.
 */
export function asScalar(value: Value | null, fallback = NA): number {
    if (value === null) return fallback;
    if (typeof value === 'number') return normalize(value);
    if (value instanceof Float64Array) throw new BudgetExceeded(DIAGNOSTIC_CODES.typeMismatch);
    return fallback;
}

/**
 * A window length.
 *
 * Zero and below give `null`, so every caller refuses rather than dividing by
 * nothing or looping backwards. The checker types lengths as whole numbers,
 * but a length can come from a parameter the host supplied.
 */
export function asLength(value: Value | null, fallback: number): number | null {
    const scalar = asScalar(value, fallback);
    if (isNA(scalar)) return null;
    const whole = Math.trunc(scalar);
    return whole >= 1 ? whole : null;
}

/** Apply a function to every bar of one argument. */
export function map1(
    context: Context,
    value: Value | null,
    compute: (x: number) => number,
): Float64Array {
    const out = context.allocate();
    for (let i = 0; i < context.length; i += 1) {
        const x = at(value, i);
        out[i] = isNA(x) ? NA : normalize(compute(x));
    }
    return out;
}

/** Apply a function to every bar of two arguments, each broadcasting. */
export function map2(
    context: Context,
    left: Value | null,
    right: Value | null,
    compute: (x: number, y: number) => number,
): Float64Array {
    const out = context.allocate();
    for (let i = 0; i < context.length; i += 1) {
        const x = at(left, i);
        const y = at(right, i);
        out[i] = isNA(x) || isNA(y) ? NA : normalize(compute(x, y));
    }
    return out;
}
