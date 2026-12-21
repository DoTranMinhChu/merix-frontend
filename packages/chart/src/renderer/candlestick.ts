import type { BarSeriesStore } from '../data/series-store.js';
import type { PriceScale } from '../scales/price-scale.js';
import type { TimeScale } from '../scales/time-scale.js';
import type { Rect } from '../types.js';

export interface CandleStyle {
    readonly upColor: string;
    readonly downColor: string;
    readonly wickUpColor: string;
    readonly wickDownColor: string;
    readonly borderVisible: boolean;
    readonly borderUpColor?: string;
    readonly borderDownColor?: string;
}

export const DEFAULT_CANDLE_STYLE: CandleStyle = {
    upColor: '#089981',
    downColor: '#F23645',
    wickUpColor: '#089981',
    wickDownColor: '#F23645',
    borderVisible: false,
};

export interface CandlestickDrawArgs {
    readonly store: BarSeriesStore;
    readonly timeScale: TimeScale;
    readonly priceScale: PriceScale;
    readonly rect: Rect;
    readonly style: CandleStyle;
    /** Bars drawn beyond each edge, so a partially scrolled bar is not clipped away. */
    readonly overscan?: number;
}

const DEFAULT_OVERSCAN = 2;

/** Share of the bar spacing the body occupies, leaving a visible gap between candles. */
const BODY_WIDTH_RATIO = 0.7;

/** Draws candlesticks for the visible window only; cost scales with bars on screen, not history length. */
export function drawCandlesticks(ctx: CanvasRenderingContext2D, args: CandlestickDrawArgs): void {
    const { store, timeScale, priceScale, rect, style } = args;
    const overscan = args.overscan ?? DEFAULT_OVERSCAN;

    if (store.length === 0 || rect.width <= 0 || rect.height <= 0) return;

    const visible = timeScale.visibleLogicalRange();
    const first = Math.max(0, Math.floor(visible.from) - overscan);
    const last = Math.min(store.length - 1, Math.ceil(visible.to) + overscan);
    if (last < first) return;

    const bodyWidth = Math.max(1, Math.floor(timeScale.barSpacing() * BODY_WIDTH_RATIO));

    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
    ctx.lineWidth = 1;

    for (let index = first; index <= last; index += 1) {
        const bar = store.at(index);
        if (bar === undefined) continue;

        // A doji counts as up: a bar that closed where it opened is not a decline,
        // and painting it red reads as one.
        const isUp = bar.close >= bar.open;
        const centreX = rect.x + timeScale.indexToX(index);

        // Snap the wick to a half-pixel so a 1px line lands on one device pixel
        // instead of straddling two and rendering as a 2px blur.
        const wickX = Math.round(centreX) + 0.5;
        ctx.strokeStyle = isUp ? style.wickUpColor : style.wickDownColor;
        ctx.beginPath();
        ctx.moveTo(wickX, rect.y + priceScale.priceToY(bar.high));
        ctx.lineTo(wickX, rect.y + priceScale.priceToY(bar.low));
        ctx.stroke();

        const openY = rect.y + priceScale.priceToY(bar.open);
        const closeY = rect.y + priceScale.priceToY(bar.close);
        const bodyTop = Math.min(openY, closeY);
        // Never collapse to nothing: a doji still has to be visible.
        const bodyHeight = Math.max(1, Math.abs(closeY - openY));

        ctx.fillStyle = isUp ? style.upColor : style.downColor;
        ctx.fillRect(centreX - bodyWidth / 2, bodyTop, bodyWidth, bodyHeight);

        if (style.borderVisible) {
            const borderColor = isUp ? style.borderUpColor : style.borderDownColor;
            if (borderColor !== undefined) {
                ctx.strokeStyle = borderColor;
                ctx.strokeRect(
                    Math.round(centreX - bodyWidth / 2) + 0.5,
                    Math.round(bodyTop) + 0.5,
                    bodyWidth,
                    bodyHeight,
                );
            }
        }
    }

    ctx.restore();
}
