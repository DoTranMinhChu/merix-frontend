import type { BarSeriesStore } from '../data/series-store.js';
import type { PriceScale } from '../scales/price-scale.js';
import type { TimeScale } from '../scales/time-scale.js';
import type { Rect } from '../types.js';

export interface VolumeStyle {
    readonly upColor: string;
    readonly downColor: string;
}

export const DEFAULT_VOLUME_STYLE: VolumeStyle = {
    upColor: 'rgba(8, 153, 129, 0.5)',
    downColor: 'rgba(242, 54, 69, 0.5)',
};

export interface VolumeDrawArgs {
    readonly store: BarSeriesStore;
    readonly timeScale: TimeScale;
    /** Thang 0..khối lượng lớn nhất đang thấy. Không để lề dưới, để cột đứng sát đáy. */
    readonly priceScale: PriceScale;
    readonly rect: Rect;
    readonly style: VolumeStyle;
    readonly overscan?: number;
}

const DEFAULT_OVERSCAN = 2;
const BODY_WIDTH_RATIO = 0.7;

/** Màu theo chiều của nến cùng chỉ số. Nến không có khối lượng thì bỏ qua. */
export function drawVolume(ctx: CanvasRenderingContext2D, args: VolumeDrawArgs): void {
    const { store, timeScale, priceScale, rect, style } = args;
    const overscan = args.overscan ?? DEFAULT_OVERSCAN;

    if (store.length === 0 || rect.width <= 0 || rect.height <= 0) return;

    const visible = timeScale.visibleLogicalRange();
    const first = Math.max(0, Math.floor(visible.from) - overscan);
    const last = Math.min(store.length - 1, Math.ceil(visible.to) + overscan);
    if (last < first) return;

    // Không có khối lượng hay toàn số 0 thì không vẽ.
    const maxVolume = store.maxVolume(first, last + 1);
    if (maxVolume === null || maxVolume <= 0) return;

    const barWidth = Math.max(1, Math.floor(timeScale.barSpacing() * BODY_WIDTH_RATIO));
    const floor = rect.y + priceScale.priceToY(0);

    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();

    for (let index = first; index <= last; index += 1) {
        const bar = store.at(index);
        if (bar === undefined || bar.volume === undefined) continue;

        const top = rect.y + priceScale.priceToY(bar.volume);
        // Kẹp chiều cao chứ không kẹp đỉnh, để đáy cột luôn thẳng hàng.
        const height = Math.max(1, floor - top);
        const centreX = rect.x + timeScale.indexToX(index);

        ctx.fillStyle = bar.close >= bar.open ? style.upColor : style.downColor;
        ctx.fillRect(centreX - barWidth / 2, floor - height, barWidth, height);
    }

    ctx.restore();
}
