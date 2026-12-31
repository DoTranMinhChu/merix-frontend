import type { Rect } from '../types.js';
import { CHART_FONT_FAMILY } from './font.js';

export interface WatermarkOptions {
    readonly symbol: string;
    readonly timeframe: string;
    readonly color: string;
}

/** Phần chiều cao khung của dòng đầu. */
const WATERMARK_SIZE = 0.16;

/** Đủ mờ để không che nến. */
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
    /** Px trong khung. */
    readonly y: number;
    readonly color: string;
    /** Không còn được vẽ; giữ cho nơi gọi cũ. */
    readonly label?: string;
}

export function drawPreviousClose(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    options: PreviousCloseOptions,
): void {
    // Ngoài khung thì không vẽ, không kẹp vào mép.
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
    /** Px trong khung. */
    readonly y: number;
    readonly color: string;
    readonly label?: string;
}

/** Nhãn đặt ở đầu phải. */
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

/** Đặt tại nến có giá ấy. */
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

export interface EventMarker {
    /** Px trong khung. */
    readonly x: number;
    readonly label: string;
    readonly color: string;
}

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

/** Giữ nhãn ở mép nằm trọn trong khung. */
function clampX(x: number, rect: Rect): number {
    const margin = 20;
    return Math.min(Math.max(x, rect.x + margin), rect.x + rect.width - margin);
}
