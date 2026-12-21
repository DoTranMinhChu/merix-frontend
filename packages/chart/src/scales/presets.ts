import type { BarSeriesStore } from '../data/series-store.js';
import type { LogicalRange } from '../types.js';

/** Named time-range presets (e.g. "1M", "YTD") and lookups against a bar series. */

export interface TimeRangePreset {
    readonly id: string;
    /** Milliseconds back from the newest bar, or null for the whole series. */
    readonly spanMs: number | null;
}

const ONE_DAY_MS = 86_400_000;

export const TIME_RANGE_PRESETS: readonly TimeRangePreset[] = [
    { id: '1D', spanMs: ONE_DAY_MS },
    { id: '5D', spanMs: 5 * ONE_DAY_MS },
    { id: '1M', spanMs: 30 * ONE_DAY_MS },
    { id: '3M', spanMs: 91 * ONE_DAY_MS },
    { id: '6M', spanMs: 182 * ONE_DAY_MS },
    // Year to date is not a span; it is a date, and it is computed below.
    { id: 'YTD', spanMs: null },
    { id: '1Y', spanMs: 365 * ONE_DAY_MS },
    { id: '5Y', spanMs: 5 * 365 * ONE_DAY_MS },
    { id: 'ALL', spanMs: null },
];

/** The first bar at or after a timestamp, or the nearest end of the series. */
export function indexAtOrAfter(store: BarSeriesStore, time: number): number | null {
    if (store.length === 0) return null;

    let low = 0;
    let high = store.length - 1;
    if (time <= store.at(0)!.time) return 0;
    if (time >= store.at(high)!.time) return high;

    while (low < high) {
        const middle = (low + high) >> 1;
        if (store.at(middle)!.time < time) low = middle + 1;
        else high = middle;
    }
    return low;
}

/**
 * The earliest time a preset reaches back to from the newest bar, or null
 * for ALL, which has no start: everything there is.
 */
export function presetStartTime(presetId: string, newest: number): number | null {
    if (presetId === 'ALL') return null;
    if (presetId === 'YTD') return Date.UTC(new Date(newest).getUTCFullYear(), 0, 1);
    const preset = TIME_RANGE_PRESETS.find((candidate) => candidate.id === presetId);
    return preset?.spanMs == null ? null : newest - preset.spanMs;
}

/** The logical range a preset asks for, or null when there is nothing to show. */
export function rangeForPreset(store: BarSeriesStore, presetId: string): LogicalRange | null {
    if (store.length === 0) return null;

    const to = store.length - 1;
    const newest = store.at(to)!.time;

    if (presetId === 'ALL') return { from: 0, to };

    if (presetId === 'YTD') {
        const year = new Date(newest).getUTCFullYear();
        return { from: indexAtOrAfter(store, Date.UTC(year, 0, 1)) ?? 0, to };
    }

    const preset = TIME_RANGE_PRESETS.find((candidate) => candidate.id === presetId);
    if (preset?.spanMs == null) return { from: 0, to };

    // `indexAtOrAfter` clamps to the first bar if the preset's span exceeds the series.
    return { from: indexAtOrAfter(store, newest - preset.spanMs) ?? 0, to };
}
