import { NA, isNA, normalize } from '../runtime/values.js';
import { at, type Context, type Value } from './context.js';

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
 * `weight` là `2 / (n + 1)` với trung bình mũ, `1 / n` với Wilder. Khởi đầu bằng trung bình cộng
 * của cửa sổ đầy đầu tiên. Gặp khoảng trống thì trả khoảng trống rồi đi tiếp từ giá trị trước.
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

export function wilder(
    context: Context,
    source: Value | null,
    length: number | null,
): Float64Array {
    return smoothed(context, source, length, length === null ? 0 : 1 / length);
}
