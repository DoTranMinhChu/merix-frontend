import type { Context, Implementation, Value } from './context.js';
import type { CivilTime } from '../runtime/clock.js';
import { NA, isNA, normalize } from '../runtime/values.js';

/** Mọi hàm tính theo múi giờ của sàn. Thiếu mốc giờ thì trả khoảng trống. */

function field(context: Context, read: (fields: CivilTime) => number): Value {
    const times = context.bars.time;
    const out = context.allocate();

    for (let i = 0; i < context.length; i += 1) {
        const time = times[i] ?? NA;
        out[i] = isNA(time) ? NA : normalize(read(context.clock.fieldsAt(time)));
    }

    return out;
}

/** Nơi chạy không cho biết thì đo từ hai nến đầu; chỉ có một nến thì là khoảng trống. */
function intervalMinutes(context: Context): number {
    if (context.intervalMinutes !== null) return context.intervalMinutes;

    const times = context.bars.time;
    const first = times[0] ?? NA;
    const second = times[1] ?? NA;
    if (isNA(first) || isNA(second)) return NA;

    const minutes = Math.round((second - first) / 60_000);
    return minutes > 0 ? minutes : NA;
}

/** Phiên là một ngày theo giờ của sàn, không tách buổi sáng và chiều. */
function boundary(context: Context, side: 'first' | 'last'): Value {
    const times = context.bars.time;
    const out = context.allocate();

    for (let i = 0; i < context.length; i += 1) {
        const time = times[i] ?? NA;
        if (isNA(time)) {
            out[i] = NA;
            continue;
        }

        const day = context.clock.dayAt(time);
        const neighbour = side === 'first' ? times[i - 1] : times[i + 1];

        // Nến mới nhất được coi là nến cuối phiên.
        if (neighbour === undefined || isNA(neighbour)) {
            out[i] = 1;
            continue;
        }

        out[i] = context.clock.dayAt(neighbour) === day ? 0 : 1;
    }

    return out;
}

function constant(context: Context, value: number): Value {
    const out = context.allocate();
    out.fill(value);
    return out;
}

export const TIME_BUILTINS: Readonly<Record<string, Implementation>> = {
    year: (context) => field(context, (fields) => fields.year),
    month: (context) => field(context, (fields) => fields.month),
    day: (context) => field(context, (fields) => fields.day),
    dayOfWeek: (context) => field(context, (fields) => fields.dayOfWeek),
    hour: (context) => field(context, (fields) => fields.hour),
    minute: (context) => field(context, (fields) => fields.minute),
    timestamp: (context) => {
        const times = context.bars.time;
        const out = context.allocate();
        for (let i = 0; i < context.length; i += 1) out[i] = times[i] ?? NA;
        return out;
    },
    interval: (context) => constant(context, intervalMinutes(context)),
    isFirstBarOfSession: (context) => boundary(context, 'first'),
    isLastBarOfSession: (context) => boundary(context, 'last'),
};
