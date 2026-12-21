/**
 * Values, and what happens when there is no value.
 *
 * Every number a formula touches passes through here. The single rule the
 * whole module exists to enforce: anything that is not a finite number is
 * *absent*, and absence propagates. A 200-period average has no value on bar
 * three; a division by zero has no value at all. Neither is zero, and neither
 * is infinity — both of those would plot, and a plotted lie is worse than a
 * gap.
 */

/** The absence marker. One value, so a gap is never confused with a number. */
export const NA = Number.NaN;

/** True boolean and false boolean, as the numbers a series stores. */
export const TRUE = 1;
export const FALSE = 0;

/**
 * Is this value absent?
 *
 * Infinity counts. There is no bar at which a price is infinite, so a formula
 * that produced one has produced nothing, and saying so here is what keeps
 * `Infinity` out of every downstream computation and off the chart.
 */
export function isNA(value: number): boolean {
    return !Number.isFinite(value);
}

/** Map anything non-finite onto the single absence marker. */
export function normalize(value: number): number {
    return Number.isFinite(value) ? value : NA;
}

export function fromBoolean(value: boolean): number {
    return value ? TRUE : FALSE;
}

/** A present value's truth, or `null` when there is nothing to judge. */
export function toBoolean(value: number): boolean | null {
    return isNA(value) ? null : value !== 0;
}

/** A series of absences — what every computed series starts as. */
export function createSeries(length: number): Float64Array {
    return new Float64Array(length).fill(NA);
}

/** A scalar broadcast down every bar. */
export function constantSeries(length: number, value: number): Float64Array {
    return new Float64Array(length).fill(normalize(value));
}

/** Bars on the way in, with anything non-finite turned into a gap. */
export function fromBars(values: readonly number[]): Float64Array {
    const series = new Float64Array(values.length);
    for (let i = 0; i < values.length; i += 1) series[i] = normalize(values[i] ?? NA);
    return series;
}

/** Both present, or the result is absent. */
function both(a: number, b: number, compute: (a: number, b: number) => number): number {
    return isNA(a) || isNA(b) ? NA : normalize(compute(a, b));
}

export function add(a: number, b: number): number {
    return both(a, b, (x, y) => x + y);
}

export function subtract(a: number, b: number): number {
    return both(a, b, (x, y) => x - y);
}

export function multiply(a: number, b: number): number {
    return both(a, b, (x, y) => x * y);
}

/** Division by zero is absent, not infinite — `normalize` sees to that. */
export function divide(a: number, b: number): number {
    return both(a, b, (x, y) => x / y);
}

export function modulo(a: number, b: number): number {
    return both(a, b, (x, y) => x % y);
}

export function negate(a: number): number {
    return isNA(a) ? NA : normalize(-a);
}

export function equal(a: number, b: number): number {
    return both(a, b, (x, y) => fromBoolean(x === y));
}

export function notEqual(a: number, b: number): number {
    return both(a, b, (x, y) => fromBoolean(x !== y));
}

export function less(a: number, b: number): number {
    return both(a, b, (x, y) => fromBoolean(x < y));
}

export function lessEqual(a: number, b: number): number {
    return both(a, b, (x, y) => fromBoolean(x <= y));
}

export function greater(a: number, b: number): number {
    return both(a, b, (x, y) => fromBoolean(x > y));
}

export function greaterEqual(a: number, b: number): number {
    return both(a, b, (x, y) => fromBoolean(x >= y));
}

/**
 * Logic propagates absence strictly.
 *
 * `false and <absent>` could defensibly be false, but a signal a trader acts
 * on must never be the product of data that was not there. Refusing to answer
 * is the honest result, and it reaches the chart as no marker at all.
 */
export function logicalAnd(a: number, b: number): number {
    return both(a, b, (x, y) => fromBoolean(x !== 0 && y !== 0));
}

export function logicalOr(a: number, b: number): number {
    return both(a, b, (x, y) => fromBoolean(x !== 0 || y !== 0));
}

export function logicalNot(a: number): number {
    return isNA(a) ? NA : fromBoolean(a === 0);
}

/**
 * Substitute a value where one is missing.
 *
 * The stand-in is normalised too: filling a gap with infinity would put back
 * exactly what this module exists to remove.
 */
export function nz(value: number, replacement: number): number {
    return isNA(value) ? normalize(replacement) : value;
}
