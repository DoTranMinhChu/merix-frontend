import type { BarSeriesStore } from '../data/series-store.js';
import type { LogicalRange } from '../types.js';

export interface TimeRangePreset {
    readonly id: string;
    /** Mili giây lùi từ nến mới nhất; null: cả chuỗi. */
    readonly spanMs: number | null;
}

const ONE_DAY_MS = 86_400_000;

export const TIME_RANGE_PRESETS: readonly TimeRangePreset[] = [
    { id: '1D', spanMs: ONE_DAY_MS },
    { id: '5D', spanMs: 5 * ONE_DAY_MS },
    { id: '1M', spanMs: 30 * ONE_DAY_MS },
    { id: '3M', spanMs: 91 * ONE_DAY_MS },
    { id: '6M', spanMs: 182 * ONE_DAY_MS },
    // YTD bắt đầu ở một ngày chứ không phải một khoảng, tính ở `presetStartTime`.
    { id: 'YTD', spanMs: null },
    { id: '1Y', spanMs: 365 * ONE_DAY_MS },
    { id: '5Y', spanMs: 5 * 365 * ONE_DAY_MS },
    { id: 'ALL', spanMs: null },
];

/** Nến đầu không sớm hơn `time`, kẹp về hai đầu chuỗi; null khi chuỗi rỗng. */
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

/** Null cho ALL. */
export function presetStartTime(presetId: string, newest: number): number | null {
    if (presetId === 'ALL') return null;
    if (presetId === 'YTD') return Date.UTC(new Date(newest).getUTCFullYear(), 0, 1);
    const preset = TIME_RANGE_PRESETS.find((candidate) => candidate.id === presetId);
    return preset?.spanMs == null ? null : newest - preset.spanMs;
}

/** Null khi chuỗi rỗng hay id lạ. */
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

    // `indexAtOrAfter` kẹp về nến đầu khi khoảng dài hơn chuỗi.
    return { from: indexAtOrAfter(store, newest - preset.spanMs) ?? 0, to };
}
