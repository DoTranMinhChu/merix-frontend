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

/** Offset âm bị chặn ở đây lần nữa: bộ kiểm tra chỉ thấy offset nó tính được trước. */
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

/** Cộng lại cả cửa sổ ở mỗi nến, từ nến cũ nhất: tổng chạy nhanh hơn nhưng làm tròn khác. */
function total(context: Context, source: Value | null, length: number | null): Float64Array {
    const out = context.allocate();
    if (length === null) return out;

    for (let i = length - 1; i < context.length; i += 1) {
        context.step(length);
        let sum = 0;
        for (let index = i - length + 1; index <= i; index += 1) sum += at(source, index);
        out[i] = normalize(sum);
    }

    return out;
}

/**
 * `pick` là `Math.max` hoặc `Math.min`.
 *
 * Hàng đợi đơn điệu: nến mới loại mọi nến trước nó mà nó thắng, nên đứng đầu luôn là đáp án, và mỗi
 * nến vào ra đúng một lần.
 */
function extreme(
    context: Context,
    source: Value | null,
    length: number | null,
    pick: (a: number, b: number) => number,
): Float64Array {
    const out = context.allocate();
    if (length === null) return out;

    const kept: number[] = [];
    let head = 0;
    let lastGap = -1;
    for (let i = 0; i < context.length; i += 1) {
        context.step(1);
        const value = at(source, i);
        if (isNA(value)) {
            lastGap = i;
            continue;
        }
        // `Object.is` chứ không `===`: `Math.max(0, -0)` là 0, nên -0 không loại được 0.
        while (kept.length > head && Object.is(pick(at(source, kept.at(-1)!), value), value)) {
            kept.pop();
        }
        kept.push(i);
        while (kept[head]! <= i - length) head += 1;
        if (i - lastGap >= length) out[i] = at(source, kept[head]!);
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

    sum: (context, args) => total(context, args[0] ?? null, asLength(args[1] ?? null, 1)),

    highest: (context, args) =>
        extreme(context, args[0] ?? null, asLength(args[1] ?? null, 1), Math.max),

    lowest: (context, args) =>
        extreme(context, args[0] ?? null, asLength(args[1] ?? null, 1), Math.min),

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

    /** Nến mà điều kiện là khoảng trống thì không có màu riêng. */
    colorWhen: (context, args, texts) => {
        const whenTrue = texts?.[1] ?? null;
        const whenFalse = texts?.[2] ?? null;
        // Mảng màu ở lại tới hết lần chạy như mọi dãy, nên tính một lần cấp phát như chúng.
        context.allocate();
        const colors: (string | null)[] = Array.from({ length: context.length }, () => null);

        for (let i = 0; i < context.length; i += 1) {
            context.step(1);
            const condition = at(args[0] ?? null, i);
            if (isNA(condition)) continue;
            colors[i] = condition !== 0 ? whenTrue : whenFalse;
        }

        return { colors };
    },

    /**
     * Khớp theo mốc giờ, không theo số thứ tự nến. Thiếu nến thì là khoảng trống, không lấy lại giá
     * trị trước.
     */
    foreign: (context, _args, texts) => {
        const out = context.allocate();

        const symbol = texts?.[0] ?? null;
        const field = texts?.[1] ?? 'close';
        const series = symbol === null ? undefined : context.foreign[symbol];
        if (series === undefined) return out;

        const times = series['time'];
        const values = series[field];
        if (times === undefined || values === undefined) return out;

        // Hai dãy đều tăng dần nên chỉ cần duyệt mỗi dãy một lần.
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

export function copy(context: Context, source: Value | null): Float64Array {
    return map1(context, source, (value) => value);
}
