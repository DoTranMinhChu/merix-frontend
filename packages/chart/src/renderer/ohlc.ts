import type { BarSeriesStore } from '../data/series-store.js';
import type { PriceScale } from '../scales/price-scale.js';
import type { TimeScale } from '../scales/time-scale.js';
import type { Rect } from '../types.js';
import type { CandleStyle } from './candlestick.js';

export interface OhlcDrawArgs {
    readonly store: BarSeriesStore;
    readonly timeScale: TimeScale;
    readonly priceScale: PriceScale;
    readonly rect: Rect;
    readonly style: CandleStyle;
    readonly overscan?: number;
}

const DEFAULT_OVERSCAN = 2;

/** Share of the bar spacing each open/close tick extends sideways. */
const TICK_RATIO = 0.35;

/**
 * Draw OHLC bars — a vertical high-to-low range with the open ticked left and
 * the close ticked right.
 *
 * Shares the candlestick style rather than inventing its own: switching chart
 * type should change the shape of the mark, never its colour language.
 */
export function drawOhlcBars(ctx: CanvasRenderingContext2D, args: OhlcDrawArgs): void {
    const { store, timeScale, priceScale, rect, style } = args;
    const overscan = args.overscan ?? DEFAULT_OVERSCAN;

    if (store.length === 0 || rect.width <= 0 || rect.height <= 0) return;

    const visible = timeScale.visibleLogicalRange();
    const first = Math.max(0, Math.floor(visible.from) - overscan);
    const last = Math.min(store.length - 1, Math.ceil(visible.to) + overscan);
    if (last < first) return;

    const tickWidth = Math.max(1, Math.floor(timeScale.barSpacing() * TICK_RATIO));

    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
    ctx.lineWidth = 1;

    for (let index = first; index <= last; index += 1) {
        const bar = store.at(index);
        if (bar === undefined) continue;

        const isUp = bar.close >= bar.open;
        ctx.strokeStyle = isUp ? style.upColor : style.downColor;

        const centreX = Math.round(rect.x + timeScale.indexToX(index)) + 0.5;
        const highY = rect.y + priceScale.priceToY(bar.high);
        const lowY = rect.y + priceScale.priceToY(bar.low);

        ctx.beginPath();
        ctx.moveTo(centreX, highY);
        ctx.lineTo(centreX, lowY);
        ctx.stroke();

        const openY = Math.round(rect.y + priceScale.priceToY(bar.open)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(centreX - tickWidth, openY);
        ctx.lineTo(centreX, openY);
        ctx.stroke();

        const closeY = Math.round(rect.y + priceScale.priceToY(bar.close)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(centreX, closeY);
        ctx.lineTo(centreX + tickWidth, closeY);
        ctx.stroke();
    }

    ctx.restore();
}
