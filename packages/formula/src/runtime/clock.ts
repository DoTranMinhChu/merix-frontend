export interface Clock {
    fieldsAt(timeMs: number): CivilTime;
    /** Ngày theo giờ của sàn, tính từ 1970. */
    dayAt(timeMs: number): number;
}

export interface CivilTime {
    readonly year: number;
    /** 1–12. */
    readonly month: number;
    readonly day: number;
    /** ISO 8601: 1 là thứ Hai, 7 là chủ nhật. */
    readonly dayOfWeek: number;
    readonly hour: number;
    readonly minute: number;
}

const ONE_DAY_MS = 86_400_000;

/**
 * Độ lệch múi giờ được nhớ theo ngày UTC, vì `Intl` chậm: múi giờ có đổi giờ mùa thì có thể sai
 * trong đúng ngày đổi giờ.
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
        // Có engine viết nửa đêm là 24 dù `hour12: false`.
        const hour = read('hour') % 24;
        const asUtc = Date.UTC(read('year'), read('month') - 1, read('day'), hour, read('minute'));

        // Bỏ phần giây ở cả hai vế.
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
