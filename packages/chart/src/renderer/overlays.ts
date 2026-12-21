import type { Rect } from '../types.js';
import { CHART_FONT_FAMILY } from './font.js';

/**
 * Chart overlays drawn over the bars: watermark, previous-close line, range
 * labels, session bands, event markers. Each is pure drawing over a rect and
 * a few numbers, with no access to the series.
 */

export interface WatermarkOptions {
    readonly symbol: string;
    readonly timeframe: string;
    readonly color: string;
}

/** How much of the pane's height the watermark's first line takes. */
const WATERMARK_SIZE = 0.16;

/** Faint enough to read the candles through. */
const WATERMARK_ALPHA = 0.06;

export function drawWatermark(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    options: WatermarkOptions,
): void {
    if (rect.width <= 0 || rect.height <= 0) return;

    ctx.save();
    ctx.globalAlpha = WATERMARK_ALPHA;
    ctx.fillStyle = options.color;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const size = Math.max(16, rect.height * WATERMARK_SIZE);
    const centreX = rect.x + rect.width / 2;
    const centreY = rect.y + rect.height / 2;

    ctx.font = `600 ${Math.round(size)}px ${CHART_FONT_FAMILY}`;
    ctx.fillText(options.symbol, centreX, centreY - size * 0.35);

    ctx.font = `${Math.round(size * 0.45)}px ${CHART_FONT_FAMILY}`;
    ctx.fillText(options.timeframe, centreX, centreY + size * 0.45);

    ctx.restore();
}

export interface PreviousCloseOptions {
    /** Where the line goes, in pane pixels. */
    readonly y: number;
    readonly color: string;
    /**
     * Kept for callers that still pass it; no longer drawn in the plot. The
     * price belongs in a box on the axis, where every other level's price is —
     * text at the plot's left edge sat on top of the bars it was describing.
     */
    readonly label?: string;
}

export function drawPreviousClose(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    options: PreviousCloseOptions,
): void {
    // Off-screen means not drawn. A line clamped to the edge is a line a
    // reader reads as a level that is not there.
    if (options.y < rect.y || options.y > rect.y + rect.height) return;

    ctx.save();
    ctx.strokeStyle = options.color;
    ctx.fillStyle = options.color;
    ctx.lineWidth = 1;
    ctx.setLineDash([2, 3]);

    const y = Math.round(options.y) + 0.5;
    ctx.beginPath();
    ctx.moveTo(rect.x, y);
    ctx.lineTo(rect.x + rect.width, y);
    ctx.stroke();

    ctx.restore();
}

export interface PriceLineDrawOptions {
    /** Where the line goes, in pane pixels. */
    readonly y: number;
    readonly color: string;
    readonly label?: string;
}

/** A solid level across the plot, its label (if any) over the right end. */
export function drawPriceLine(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    options: PriceLineDrawOptions,
): void {
    if (options.y < rect.y || options.y > rect.y + rect.height) return;

    ctx.save();
    ctx.strokeStyle = options.color;
    ctx.lineWidth = 1;
    const y = Math.round(options.y) + 0.5;
    ctx.beginPath();
    ctx.moveTo(rect.x, y);
    ctx.lineTo(rect.x + rect.width, y);
    ctx.stroke();

    if (options.label !== undefined && options.label !== '') {
        ctx.fillStyle = options.color;
        ctx.font = `11px ${CHART_FONT_FAMILY}`;
        ctx.textAlign = 'right';
        ctx.textBaseline = 'bottom';
        ctx.fillText(options.label, rect.x + rect.width - 4, y - 2);
    }
    ctx.restore();
}

export interface RangeLabel {
    readonly x: number;
    readonly y: number;
    readonly label: string;
}

export interface RangeLabelsOptions {
    readonly high: RangeLabel | null;
    readonly low: RangeLabel | null;
    readonly color: string;
}

/** Labels the high and low of what's on screen, at the bar where they happened. */
export function drawRangeLabels(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    options: RangeLabelsOptions,
): void {
    ctx.save();
    ctx.fillStyle = options.color;
    ctx.font = `11px ${CHART_FONT_FAMILY}`;
    ctx.textAlign = 'center';

    if (options.high !== null) {
        ctx.textBaseline = 'bottom';
        ctx.fillText(options.high.label, clampX(options.high.x, rect), options.high.y - 4);
    }

    if (options.low !== null) {
        ctx.textBaseline = 'top';
        ctx.fillText(options.low.label, clampX(options.low.x, rect), options.low.y + 4);
    }

    ctx.restore();
}

export interface ShadedBand {
    /** Pane pixels, left and right. */
    readonly from: number;
    readonly to: number;
    readonly color: string;
}

/** Tints the stretches of the chart belonging to one part of the trading day. */
export function drawSessionBands(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    bands: readonly ShadedBand[],
): void {
    if (rect.width <= 0 || rect.height <= 0) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();

    for (const band of bands) {
        const left = Math.max(rect.x, rect.x + band.from);
        const right = Math.min(rect.x + rect.width, rect.x + band.to);
        // A band entirely off-screen costs nothing; one of zero width would
        // still cost a fill call per frame.
        if (right <= left) continue;

        ctx.fillStyle = band.color;
        ctx.fillRect(left, rect.y, right - left, rect.height);
    }

    ctx.restore();
}

export interface EventMarker {
    /** Pane pixels. */
    readonly x: number;
    readonly label: string;
    readonly color: string;
}

/** Draws dividend/split/earnings markers along the bottom of the pane. */
export function drawEventMarkers(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    markers: readonly EventMarker[],
): void {
    if (rect.width <= 0 || rect.height <= 0) return;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `9px ${CHART_FONT_FAMILY}`;

    const y = rect.y + rect.height - 10;

    for (const marker of markers) {
        const x = rect.x + marker.x;
        if (x < rect.x || x > rect.x + rect.width) continue;

        ctx.fillStyle = marker.color;
        ctx.beginPath();
        ctx.arc(x, y, 6, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = '#131722';
        ctx.fillText(marker.label, x, y);
    }

    ctx.restore();
}

/** Keep a label inside the pane, so the one at the edge is still readable. */
function clampX(x: number, rect: Rect): number {
    const margin = 20;
    return Math.min(Math.max(x, rect.x + margin), rect.x + rect.width - margin);
}
