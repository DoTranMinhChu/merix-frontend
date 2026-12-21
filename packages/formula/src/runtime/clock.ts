/**
 * The exchange clock the time group reads.
 *
 * Its own module because the builtin context carries a clock and the time
 * builtins need the context: one file holding both is a cycle, and the
 * boundary test is right to refuse it.
 */

/** Exchange local midnight is the zone offset away from UTC midnight. */
export interface Clock {
    /** Civil fields in the zone, for a bar's epoch milliseconds. */
    fieldsAt(timeMs: number): CivilTime;
    /** The exchange-local calendar day, as a number that sorts. */
    dayAt(timeMs: number): number;
}

export interface CivilTime {
    readonly year: number;
    /** 1–12. Not 0–11: a formula comparing `month() == 1` for January is the
     *  only reading anyone expects. */
    readonly month: number;
    readonly day: number;
    /** ISO 8601: 1 is Monday, 7 is Sunday, so `dayOfWeek() <= 5` is the week. */
    readonly dayOfWeek: number;
    readonly hour: number;
    readonly minute: number;
}

const ONE_DAY_MS = 86_400_000;

/**
 * A clock for one timezone.
 *
 * `Intl` is asked for an offset once per calendar day and the answer is cached,
 * rather than formatting every bar: a zone's offset changes at most twice a
 * year, and formatting 100,000 bars one at a time is the kind of cost that
 * only shows up on the longest history anybody loads.
 */
export function createClock(timeZone: string): Clock {
    const format = new Intl.DateTimeFormat('en-US', {
        timeZone,
        hour12: false,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
    });

    const offsets = new Map<number, number>();

    const offsetAt = (timeMs: number): number => {
        const bucket = Math.floor(timeMs / ONE_DAY_MS);
        const cached = offsets.get(bucket);
        if (cached !== undefined) return cached;

        const parts = new Map(
            format.formatToParts(new Date(timeMs)).map((part) => [part.type, part.value]),
        );
        const read = (name: Intl.DateTimeFormatPartTypes): number => Number(parts.get(name) ?? '0');
        // `formatToParts` renders midnight as 24 in some engines' hour12: false.
        const hour = read('hour') % 24;
        const asUtc = Date.UTC(read('year'), read('month') - 1, read('day'), hour, read('minute'));

        // The offset is whatever shifting the clock reading back onto UTC costs.
        // Seconds are dropped on both sides, so they cancel.
        const offset = asUtc - (timeMs - (timeMs % 60_000));
        offsets.set(bucket, offset);
        return offset;
    };

    const shifted = (timeMs: number): Date => new Date(timeMs + offsetAt(timeMs));

    return {
        fieldsAt(timeMs: number): CivilTime {
            const local = shifted(timeMs);
            const sunday = local.getUTCDay();
            return {
                year: local.getUTCFullYear(),
                month: local.getUTCMonth() + 1,
                day: local.getUTCDate(),
                dayOfWeek: sunday === 0 ? 7 : sunday,
                hour: local.getUTCHours(),
                minute: local.getUTCMinutes(),
            };
        },
        dayAt(timeMs: number): number {
            return Math.floor((timeMs + offsetAt(timeMs)) / ONE_DAY_MS);
        },
    };
}
