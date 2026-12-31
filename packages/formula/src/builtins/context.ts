import type { BarField } from '../ir.js';
import { DIAGNOSTIC_CODES } from '../diagnostics.js';
import { BudgetExceeded, type Budget } from '../runtime/budget.js';
import { createClock, type Clock } from '../runtime/clock.js';
import { NA, createSeries, isNA, normalize } from '../runtime/values.js';

/** Một số thì có cùng giá trị ở mọi nến. */
export type Value = number | Float64Array | Readonly<Record<string, Float64Array>>;

export interface Context {
    readonly length: number;
    readonly bars: Readonly<Record<BarField, Float64Array>>;
    readonly clock: Clock;
    /** Số phút mỗi nến; `null` khi nơi chạy không cho biết. */
    readonly intervalMinutes: number | null;
    /** Mã khác do nơi chạy cung cấp, theo tên mã. Thiếu mã nào thì đọc ra khoảng trống. */
    readonly foreign: Readonly<Record<string, Readonly<Record<string, readonly number[]>>>>;
    /** Một dãy toàn khoảng trống, đã tính vào ngân sách. */
    allocate(): Float64Array;
    step(count: number): void;
}

export type ColorSeries = { readonly colors: readonly (string | null)[] };

export type Implementation = (
    context: Context,
    args: readonly (Value | null)[],
    /** Các đối số chữ, cho hàm nào nhận chúng. */
    texts?: readonly (string | null)[],
) => Value | ColorSeries;

export const DEFAULT_TIME_ZONE = 'Asia/Ho_Chi_Minh';

export interface ContextOptions {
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

export function at(value: Value | null, index: number): number {
    if (value === null) return NA;
    if (typeof value === 'number') return value;
    if (value instanceof Float64Array) return value[index] ?? NA;
    return NA;
}

/**
 * Dãy chỉ tới được đây qua một hàm tự viết, nơi bộ kiểm tra không thấy. Không lấy nến đầu của nó:
 * kết quả sẽ tuỳ vào số nến đã tải.
 */
export function asScalar(value: Value | null, fallback = NA): number {
    if (value === null) return fallback;
    if (typeof value === 'number') return normalize(value);
    if (value instanceof Float64Array) throw new BudgetExceeded(DIAGNOSTIC_CODES.typeMismatch);
    return fallback;
}

/** `null` khi nhỏ hơn 1 hoặc không có giá trị. */
export function asLength(value: Value | null, fallback: number): number | null {
    const scalar = asScalar(value, fallback);
    if (isNA(scalar)) return null;
    const whole = Math.trunc(scalar);
    return whole >= 1 ? whole : null;
}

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
