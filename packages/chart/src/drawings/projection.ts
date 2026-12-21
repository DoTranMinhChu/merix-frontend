import type { BarSeriesStore } from '../data/series-store.js';
import type { PriceScale } from '../scales/price-scale.js';
import type { TimeScale } from '../scales/time-scale.js';
import type { EpochMs, Rect } from '../types.js';

/**
 * Converts between a drawing's data coordinates and pane pixels.
 *
 * Drawings are anchored in (time, price) but the horizontal transform works in
 * bar index, so something has to bridge them. Putting that bridge behind an
 * interface keeps the drawing code independent of the store and the scales,
 * and makes every drawing test readable arithmetic rather than decoded
 * coordinates.
 */
export interface DrawingProjection {
    timeToX(time: EpochMs): number;
    priceToY(price: number): number;
    xToTime(x: number): EpochMs;
    yToPrice(y: number): number;
    /**
     * Where a time sits in the series, fractionally.
     *
     * A measuring tool that reports "14 bars" has to be able to count them,
     * and counting them is this calculation — which already exists here for
     * placing anchors, and which nothing else can do without the store.
     */
    timeToIndex(time: EpochMs): number;
}

export interface ProjectionDeps {
    readonly store: BarSeriesStore;
    readonly timeScale: TimeScale;
    readonly priceScale: PriceScale;
    readonly rect: Rect;
}

/**
 * Build the projection for one pane.
 *
 * A time with no bar at it — a weekend, a holiday, or a timeframe that never
 * had that minute — resolves to the insertion point, so the drawing lands
 * between the surrounding bars rather than snapping to the series edge.
 * Fractional positioning within the gap is deliberate: it keeps a trendline
 * drawn on a 1m chart pointing at the same instant when viewed on 1D.
 */
export function createProjection(deps: ProjectionDeps): DrawingProjection {
    const { store, timeScale, priceScale, rect } = deps;

    const timeToIndex = (time: EpochMs): number => {
        const index = store.indexOfTime(time);
        const atIndex = store.at(index);

        // Exactly on a bar.
        if (atIndex !== undefined && atIndex.time === time) return index;

        // Inside a gap: interpolate between the bars either side so the anchor
        // keeps its position rather than jumping to the next session.
        const previous = store.at(index - 1);
        if (previous !== undefined && atIndex !== undefined) {
            const span = atIndex.time - previous.time;
            return span > 0 ? index - 1 + (time - previous.time) / span : index;
        }

        // Beyond either end: extrapolate using the series' own spacing, so a
        // drawing placed to the right of the last bar stays where it was put.
        if (store.length >= 2) {
            const first = store.at(0)!;
            const last = store.at(store.length - 1)!;
            const step = (last.time - first.time) / (store.length - 1);
            if (step > 0) {
                return time < first.time
                    ? (time - first.time) / step
                    : store.length - 1 + (time - last.time) / step;
            }
        }

        return index;
    };

    const indexToTime = (index: number): EpochMs => {
        const whole = Math.floor(index);
        const atIndex = store.at(whole);
        const next = store.at(whole + 1);

        if (atIndex !== undefined && next !== undefined) {
            return atIndex.time + (next.time - atIndex.time) * (index - whole);
        }
        if (atIndex !== undefined) return atIndex.time;

        if (store.length >= 2) {
            const first = store.at(0)!;
            const last = store.at(store.length - 1)!;
            const step = (last.time - first.time) / (store.length - 1);
            return index < 0
                ? first.time + index * step
                : last.time + (index - store.length + 1) * step;
        }

        return store.at(0)?.time ?? 0;
    };

    return {
        timeToX: (time) => rect.x + timeScale.indexToX(timeToIndex(time)),
        priceToY: (price) => rect.y + priceScale.priceToY(price),
        xToTime: (x) => indexToTime(timeScale.xToIndex(x - rect.x)),
        yToPrice: (y) => priceScale.yToPrice(y - rect.y),
        timeToIndex,
    };
}
