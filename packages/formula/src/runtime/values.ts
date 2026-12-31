/** Mọi số không hữu hạn là khoảng trống, và khoảng trống lan qua mọi phép tính. */

export const NA = Number.NaN;

export const TRUE = 1;
export const FALSE = 0;

/** Vô cực cũng tính là khoảng trống. */
export function isNA(value: number): boolean {
    return !Number.isFinite(value);
}

export function normalize(value: number): number {
    return Number.isFinite(value) ? value : NA;
}

export function fromBoolean(value: boolean): number {
    return value ? TRUE : FALSE;
}

/** `null` khi là khoảng trống. */
export function toBoolean(value: number): boolean | null {
    return isNA(value) ? null : value !== 0;
}

export function createSeries(length: number): Float64Array {
    return new Float64Array(length).fill(NA);
}

export function constantSeries(length: number, value: number): Float64Array {
    return new Float64Array(length).fill(normalize(value));
}

export function fromBars(values: readonly number[]): Float64Array {
    const series = new Float64Array(values.length);
    for (let i = 0; i < values.length; i += 1) series[i] = normalize(values[i] ?? NA);
    return series;
}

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

/** `false and <khoảng trống>` cũng là khoảng trống, không phải `false`. */
export function logicalAnd(a: number, b: number): number {
    return both(a, b, (x, y) => fromBoolean(x !== 0 && y !== 0));
}

export function logicalOr(a: number, b: number): number {
    return both(a, b, (x, y) => fromBoolean(x !== 0 || y !== 0));
}

export function logicalNot(a: number): number {
    return isNA(a) ? NA : fromBoolean(a === 0);
}

export function nz(value: number, replacement: number): number {
    return isNA(value) ? normalize(replacement) : value;
}
