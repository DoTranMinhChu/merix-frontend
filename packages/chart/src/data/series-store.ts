import type { Bar, EpochMs, PriceRange } from '../types.js';

/**
 * A bar was rejected at the store boundary.
 *
 * `field` names the offending property. Rejecting here is deliberate: a NaN
 * admitted into the store poisons every coordinate derived from it, and the
 * resulting chart is subtly wrong rather than loudly broken.
 */
export class InvalidBarError extends Error {
    readonly field: string;
    readonly index: number;

    constructor(field: string, message: string, index = -1) {
        super(message);
        this.name = 'InvalidBarError';
        this.field = field;
        this.index = index;
    }
}

const NUMERIC_FIELDS = ['time', 'open', 'high', 'low', 'close'] as const;

function validate(bar: Bar, index: number): void {
    for (const field of NUMERIC_FIELDS) {
        const value = bar[field];
        if (typeof value !== 'number' || !Number.isFinite(value)) {
            throw new InvalidBarError(
                field,
                `bar[${index}].${field} must be a finite number, received ${String(value)}`,
                index,
            );
        }
    }

    if (bar.volume !== undefined && !Number.isFinite(bar.volume)) {
        throw new InvalidBarError(
            'volume',
            `bar[${index}].volume must be a finite number, received ${String(bar.volume)}`,
            index,
        );
    }

    if (bar.high < bar.low) {
        throw new InvalidBarError(
            'high',
            `bar[${index}].high (${bar.high}) is below low (${bar.low})`,
            index,
        );
    }

    const bodyTop = Math.max(bar.open, bar.close);
    if (bar.high < bodyTop) {
        throw new InvalidBarError(
            'high',
            `bar[${index}].high (${bar.high}) is below open/close (${bodyTop})`,
            index,
        );
    }

    const bodyBottom = Math.min(bar.open, bar.close);
    if (bar.low > bodyBottom) {
        throw new InvalidBarError(
            'low',
            `bar[${index}].low (${bar.low}) is above open/close (${bodyBottom})`,
            index,
        );
    }
}

/**
 * Ordered bar storage with an index-based time lookup.
 *
 * Invariants, enforced on every mutation: every value finite, timestamps
 * strictly increasing, high/low consistent with open/close. Nothing downstream
 * re-checks them, so nothing downstream has to defend against them.
 */
export class BarSeriesStore {
    #bars: Bar[] = [];
    #revision = 0;

    get length(): number {
        return this.#bars.length;
    }

    /** Goes up on every change, so a result computed from the bars knows when it is stale. */
    get revision(): number {
        return this.#revision;
    }

    /**
     * Replace the whole series.
     *
     * Validation runs to completion before anything is assigned, so a rejected
     * payload leaves the previous series untouched rather than half-applied.
     */
    setData(bars: readonly Bar[]): void {
        const next: Bar[] = [];

        for (let i = 0; i < bars.length; i += 1) {
            const bar = bars[i]!;
            validate(bar, i);

            const previous = next[next.length - 1];
            if (previous !== undefined && bar.time <= previous.time) {
                throw new InvalidBarError(
                    'time',
                    `bar[${i}].time (${bar.time}) must be greater than the previous bar's (${previous.time})`,
                    i,
                );
            }

            next.push(bar);
        }

        this.#bars = next;
        this.#revision += 1;
    }

    /**
     * Add a page of older bars before the series — the lazy-history path.
     *
     * The page must end strictly before the oldest bar already held. A page that
     * overlaps is a provider or paging bug, and merging it silently would
     * duplicate bars that indicators then treat as real history.
     */
    prepend(bars: readonly Bar[]): void {
        if (bars.length === 0) return;

        const page: Bar[] = [];
        for (let i = 0; i < bars.length; i += 1) {
            const bar = bars[i]!;
            validate(bar, i);

            const previous = page[page.length - 1];
            if (previous !== undefined && bar.time <= previous.time) {
                throw new InvalidBarError(
                    'time',
                    `prepended bar[${i}].time (${bar.time}) must be greater than the previous bar's (${previous.time})`,
                    i,
                );
            }

            page.push(bar);
        }

        const oldest = this.#bars[0];
        const newestOfPage = page[page.length - 1]!;
        if (oldest !== undefined && newestOfPage.time >= oldest.time) {
            throw new InvalidBarError(
                'time',
                `prepended page must end before the oldest loaded bar (${oldest.time}), received ${newestOfPage.time}`,
                page.length - 1,
            );
        }

        this.#bars = [...page, ...this.#bars];
        this.#revision += 1;
    }

    /** Add a bar after the last one. Appending into or before the series is a bug, not a merge. */
    append(bar: Bar): void {
        validate(bar, this.#bars.length);

        const last = this.#bars[this.#bars.length - 1];
        if (last !== undefined && bar.time <= last.time) {
            throw new InvalidBarError(
                'time',
                `append expects a bar after ${last.time}, received ${bar.time}`,
                this.#bars.length,
            );
        }

        this.#bars.push(bar);
        this.#revision += 1;
    }

    /**
     * Replace the final bar in place — the forming-bar update path.
     *
     * Distinct from `append` on purpose: a forming bar revises the bar it already
     * occupies, and must never silently extend the series.
     */
    updateLast(bar: Bar): void {
        const index = this.#bars.length - 1;
        const last = this.#bars[index];

        if (last === undefined) {
            throw new InvalidBarError('time', 'updateLast called on an empty series', -1);
        }

        validate(bar, index);

        if (bar.time !== last.time) {
            throw new InvalidBarError(
                'time',
                `updateLast expects the last bar's time (${last.time}), received ${bar.time}`,
                index,
            );
        }

        this.#bars[index] = bar;
        this.#revision += 1;
    }

    at(index: number): Bar | undefined {
        return this.#bars[index];
    }

    /**
     * Lower-bound binary search: the index of `time`, or the index it would be
     * inserted at. O(log n) — pointer movement calls this on every event, so a
     * linear scan here would make the chart's cost depend on history length.
     *
     * A timestamp falling in a gap (a weekend, a holiday, a halt) returns the
     * index of the next bar, never an interpolated position.
     */
    indexOfTime(time: EpochMs): number {
        let low = 0;
        let high = this.#bars.length;

        while (low < high) {
            const mid = (low + high) >>> 1;
            if (this.#bars[mid]!.time < time) {
                low = mid + 1;
            } else {
                high = mid;
            }
        }

        return low;
    }

    /** Bars in `[from, to)`, clamped to what exists. */
    slice(from: number, to: number): readonly Bar[] {
        const start = this.#clampIndex(from);
        const end = Math.max(start, this.#clampIndex(to));
        return this.#bars.slice(start, end);
    }

    /** Lowest low and highest high across `[from, to)`, or null when that window holds no bars. */
    priceRange(from: number, to: number): PriceRange | null {
        const start = this.#clampIndex(from);
        const end = Math.max(start, this.#clampIndex(to));
        if (start >= end) return null;

        let min = Number.POSITIVE_INFINITY;
        let max = Number.NEGATIVE_INFINITY;

        for (let i = start; i < end; i += 1) {
            const bar = this.#bars[i]!;
            if (bar.low < min) min = bar.low;
            if (bar.high > max) max = bar.high;
        }

        return { min, max };
    }

    /** Highest volume across `[from, to)`, or null when no bar in it carries volume. */
    maxVolume(from: number, to: number): number | null {
        const start = this.#clampIndex(from);
        const end = Math.max(start, this.#clampIndex(to));

        let max = Number.NEGATIVE_INFINITY;
        let seen = false;

        for (let i = start; i < end; i += 1) {
            const volume = this.#bars[i]!.volume;
            if (volume !== undefined) {
                seen = true;
                if (volume > max) max = volume;
            }
        }

        return seen ? max : null;
    }

    #clampIndex(index: number): number {
        if (index < 0) return 0;
        if (index > this.#bars.length) return this.#bars.length;
        return Math.trunc(index);
    }
}
