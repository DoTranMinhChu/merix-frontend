import type { BarSeriesStore } from '../data/series-store.js';
import type { PriceScale } from '../scales/price-scale.js';
import type { TimeScale } from '../scales/time-scale.js';
import type { EpochMs, Rect } from '../types.js';

/** Neo theo (thời điểm, giá), còn trục ngang tính theo chỉ số nến; lớp này đổi giữa hai bên. */
export interface DrawingProjection {
    timeToX(time: EpochMs): number;
    priceToY(price: number): number;
    xToTime(x: number): EpochMs;
    yToPrice(y: number): number;
    /** Có phần lẻ khi thời điểm nằm giữa hai nến. */
    timeToIndex(time: EpochMs): number;
}

export interface ProjectionDeps {
    readonly store: BarSeriesStore;
    readonly timeScale: TimeScale;
    readonly priceScale: PriceScale;
    readonly rect: Rect;
}

/**
 * Thời điểm không có nến thì nằm giữa hai nến kề, theo tỉ lệ, để hình giữ đúng thời điểm khi đổi
 * khung thời gian.
 */
export function createProjection(deps: ProjectionDeps): DrawingProjection {
    const { store, timeScale, priceScale, rect } = deps;

    const timeToIndex = (time: EpochMs): number => {
        const index = store.indexOfTime(time);
        const atIndex = store.at(index);

        if (atIndex !== undefined && atIndex.time === time) return index;

        // Trong khoảng trống: nội suy giữa hai nến kề.
        const previous = store.at(index - 1);
        if (previous !== undefined && atIndex !== undefined) {
            const span = atIndex.time - previous.time;
            return span > 0 ? index - 1 + (time - previous.time) / span : index;
        }

        // Ngoài hai đầu: ngoại suy theo khoảng cách nến của chuỗi.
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
