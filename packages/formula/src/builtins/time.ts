import type { Context, Implementation, Value } from './context.js';
import type { CivilTime } from '../runtime/clock.js';
import { NA, isNA, normalize } from '../runtime/values.js';

/**
 * The time group.
 *
 * Every one of these resolves in the exchange's timezone, never UTC and never
 * the viewer's. `hour() == 9` means the exchange's nine o'clock: a session
 * filter written against UTC fires hours before the market opens, and nothing
 * on the chart tells the author that it did.
 *
 * A host that sent no timestamps has not told the formula when anything
 * happened, so every one of these is absent rather than answering from the
 * epoch. Absence propagates; a 1970 would make every comparison quietly false.
 */

/** One civil field, bar by bar. */
function field(context: Context, read: (fields: CivilTime) => number): Value {
    const times = context.bars.time;
    const out = context.allocate();

    for (let i = 0; i < context.length; i += 1) {
        const time = times[i] ?? NA;
        out[i] = isNA(time) ? NA : normalize(read(context.clock.fieldsAt(time)));
    }

    return out;
}

/**
 * Minutes between bars.
 *
 * Taken from the host when it says, and from the gap between the first two
 * bars when it does not: the answer is sitting in the data, and guessing from
 * it beats reporting nothing. A series with one bar has no gap to read, so it
 * reports nothing rather than a number it made up.
 */
function intervalMinutes(context: Context): number {
    if (context.intervalMinutes !== null) return context.intervalMinutes;

    const times = context.bars.time;
    const first = times[0] ?? NA;
    const second = times[1] ?? NA;
    if (isNA(first) || isNA(second)) return NA;

    const minutes = Math.round((second - first) / 60_000);
    return minutes > 0 ? minutes : NA;
}

/**
 * Session boundaries, by exchange-local calendar day.
 *
 * A session here is a trading day. HOSE's lunch break splits a day into two
 * sittings, and a formula that wanted those would need the exchange calendar
 * rather than a timestamp; this says what it knows, which is where one day
 * ends and the next begins.
 */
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

        // No neighbour means an edge of the series. The newest bar is the last of
        // its session so far: saying otherwise would make a session-close rule
        // miss today, every day, until tomorrow.
        if (neighbour === undefined || isNA(neighbour)) {
            out[i] = 1;
            continue;
        }

        out[i] = context.clock.dayAt(neighbour) === day ? 0 : 1;
    }

    return out;
}

/** A scalar repeated at every bar, because a formula is evaluated at each one. */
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
