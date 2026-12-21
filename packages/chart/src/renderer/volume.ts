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
    /** Scaled 0..maxVisibleVolume. Give it no bottom margin so bars stand on the pane floor. */
    readonly priceScale: PriceScale;
    readonly rect: Rect;
    readonly style: VolumeStyle;
    readonly overscan?: number;
}

const DEFAULT_OVERSCAN = 2;
const BODY_WIDTH_RATIO = 0.7;

/**
 * Draws the volume histogram.
 *
 * Bars are colored by the direction of the candle at the same index (a doji
 * counts as up, matching the candlestick renderer). Bars with no volume are
 * skipped rather than drawn as zero.
 */
export function drawVolume(ctx: CanvasRenderingContext2D, args: VolumeDrawArgs): void {
    const { store, timeScale, priceScale, rect, style } = args;
    const overscan = args.overscan ?? DEFAULT_OVERSCAN;

    if (store.length === 0 || rect.width <= 0 || rect.height <= 0) return;

    const visible = timeScale.visibleLogicalRange();
    const first = Math.max(0, Math.floor(visible.from) - overscan);
    const last = Math.min(store.length - 1, Math.ceil(visible.to) + overscan);
    if (last < first) return;

    // A window with no volume, or only zero volume, draws no bars at all.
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
        // Clamp the height, not the top, so the floor stays flush for a very small bar.
        const height = Math.max(1, floor - top);
        const centreX = rect.x + timeScale.indexToX(index);

        ctx.fillStyle = bar.close >= bar.open ? style.upColor : style.downColor;
        ctx.fillRect(centreX - barWidth / 2, floor - height, barWidth, height);
    }

    ctx.restore();
}
