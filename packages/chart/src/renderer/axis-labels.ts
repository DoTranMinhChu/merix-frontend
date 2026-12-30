import type { Rect } from '../types.js';
import { contrast } from '../ink.js';
import { CHART_FONT, CHART_FONT_FAMILY } from './font.js';

export interface AxisLabelStyle {
    readonly background: string;
    readonly textColor: string;
    /** Dùng thay `textColor` khi đọc rõ hơn trên nền của ô. */
    readonly altTextColor?: string;
    readonly font: string;
    readonly paddingX: number;
    readonly paddingY: number;
}

export const DEFAULT_AXIS_LABEL_STYLE: AxisLabelStyle = {
    background: '#363A45',
    textColor: '#FFFFFF',
    font: CHART_FONT,
    paddingX: 8,
    paddingY: 2,
};

const labelText = ({ background, textColor, altTextColor }: AxisLabelStyle): string =>
    altTextColor !== undefined &&
    contrast(altTextColor, background) > contrast(textColor, background)
        ? altTextColor
        : textColor;

/** The height of one line of label text, before padding. */
const LINE_HEIGHT = 16;

/** The second line of a two-line price label — the countdown — is a size smaller. */
const SUBTEXT_FONT = `11px ${CHART_FONT_FAMILY}`;
const SUBTEXT_LINE_HEIGHT = 13;

/** Corner rounding on every axis box. Small: a pill reads as a button. */
const CORNER_RADIUS = 2;

export interface PriceLabelArgs {
    readonly y: number;
    readonly text: string;
    readonly rect: Rect;
    readonly style: AxisLabelStyle;
    /**
     * A second, smaller line under the price — the time left in the bar.
     *
     * The box grows downward from the price rather than re-centring on both
     * lines, so the price itself still sits on the level it names.
     */
    readonly subtext?: string;
    /**
     * Where the box's top goes, when a collision resolver has already placed
     * it. Left out, the box centres its first line on `y`.
     */
    readonly top?: number;
}

/** How tall a price label's box is, with or without its second line. */
export function priceLabelHeight(style: AxisLabelStyle, subtext = false): number {
    const firstLine = LINE_HEIGHT + style.paddingY * 2;
    return subtext ? firstLine + SUBTEXT_LINE_HEIGHT : firstLine;
}

/** Where a price label's box would sit on its own, clamped inside the axis. */
export function naturalLabelTop(
    y: number,
    height: number,
    style: AxisLabelStyle,
    rect: Rect,
): number {
    const firstLine = LINE_HEIGHT + style.paddingY * 2;
    return Math.min(
        Math.max(rect.y, y - firstLine / 2),
        rect.y + Math.max(0, rect.height - height),
    );
}

/** One label asking for a place on a price axis. */
export interface LabelRequest {
    readonly id: string;
    /** The top it would take on its own (`naturalLabelTop`). */
    readonly top: number;
    readonly height: number;
    /** Higher keeps its place; lower moves out of the way. */
    readonly priority: number;
}

/** Where a requested label ended up. */
export interface PlacedLabel {
    readonly id: string;
    readonly top: number;
    readonly height: number;
}

/**
 * Stack price labels so none covers another (K-40).
 *
 * The most important label keeps its own place; each one after it takes the
 * free spot nearest the place it asked for, directly above or below a label
 * already placed, inside `[minTop, maxBottom]`. With no free spot left it
 * is not placed at all: one half under another reads as neither, and one
 * pushed off the axis would name a level that is not there (WP-17).
 */
export function stackLabels(
    requests: readonly LabelRequest[],
    minTop: number,
    maxBottom: number,
): PlacedLabel[] {
    const order = [...requests].sort((a, b) => b.priority - a.priority);
    const placed: PlacedLabel[] = [];
    const free = (top: number, height: number): boolean =>
        top >= minTop - 1e-6 &&
        top + height <= maxBottom + 1e-6 &&
        placed.every(
            (other) => top + height <= other.top + 1e-6 || top >= other.top + other.height - 1e-6,
        );

    for (const request of order) {
        const { top, height } = request;
        let best = top;
        if (!free(top, height)) {
            const candidates = placed.flatMap((other) => [
                other.top - height,
                other.top + other.height,
            ]);
            let distance = Number.POSITIVE_INFINITY;
            // The first only misses on an axis shorter than itself: it stays.
            best = placed.length === 0 ? top : Number.NaN;
            for (const candidate of candidates) {
                if (!free(candidate, height)) continue;
                const away = Math.abs(candidate - top);
                if (away < distance) {
                    distance = away;
                    best = candidate;
                }
            }
        }
        if (!Number.isNaN(best)) placed.push({ id: request.id, top: best, height });
    }
    return placed;
}

export interface TimeLabelArgs {
    readonly x: number;
    readonly text: string;
    readonly rect: Rect;
    readonly style: AxisLabelStyle;
}

/**
 * Fill a box with rounded corners where the platform can, and a plain
 * rectangle where it cannot — a missing `roundRect` is a square label, not a
 * missing one.
 */
function fillBox(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    width: number,
    height: number,
): void {
    if (typeof ctx.roundRect === 'function') {
        ctx.beginPath();
        ctx.roundRect(x, y, width, height, CORNER_RADIUS);
        ctx.fill();
        return;
    }
    ctx.fillRect(x, y, width, height);
}

/**
 * The boxed price on the axis — the crosshair's, the last price, a reference line's.
 *
 * This is the first thing the eye goes to when tracking a chart — the gridline
 * says roughly where you are, the box says exactly. Without it the crosshair is
 * decoration.
 *
 * It fills the gutter edge to edge, the way TradingView draws it: a box sized
 * to its own text jitters in width as the digits under the pointer change.
 *
 * The box is clamped inside the axis rather than allowed to overflow: near the
 * top or bottom of a pane an unclamped label slides out of the gutter and over
 * the chart.
 */
export function drawPriceLabel(ctx: CanvasRenderingContext2D, args: PriceLabelArgs): void {
    const { y, text, rect, style, subtext } = args;
    if (rect.width <= 0 || rect.height <= 0) return;

    ctx.save();
    ctx.font = style.font;

    const firstLine = LINE_HEIGHT + style.paddingY * 2;
    const boxHeight = priceLabelHeight(style, subtext !== undefined);
    const boxWidth = rect.width;

    const top = args.top ?? naturalLabelTop(y, boxHeight, style, rect);

    ctx.fillStyle = style.background;
    fillBox(ctx, rect.x, top, boxWidth, boxHeight);

    ctx.fillStyle = labelText(style);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, rect.x + style.paddingX, top + firstLine / 2);

    if (subtext !== undefined) {
        ctx.font = SUBTEXT_FONT;
        ctx.fillText(
            subtext,
            rect.x + style.paddingX,
            top + firstLine + SUBTEXT_LINE_HEIGHT / 2 - 2,
        );
    }

    ctx.restore();
}

/** The boxed timestamp that follows the crosshair along the time axis. */
export function drawTimeLabel(ctx: CanvasRenderingContext2D, args: TimeLabelArgs): void {
    const { x, text, rect, style } = args;
    if (rect.width <= 0 || rect.height <= 0) return;

    ctx.save();
    ctx.font = style.font;

    const textWidth = ctx.measureText(text).width;
    const boxWidth = Math.min(rect.width, textWidth + style.paddingX * 2);
    const boxHeight = Math.min(rect.height, LINE_HEIGHT + style.paddingY * 2 + 4);

    const left = Math.min(
        Math.max(rect.x, x - boxWidth / 2),
        rect.x + Math.max(0, rect.width - boxWidth),
    );

    ctx.fillStyle = style.background;
    fillBox(ctx, left, rect.y, boxWidth, boxHeight);

    ctx.fillStyle = labelText(style);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, left + boxWidth / 2, rect.y + boxHeight / 2);

    ctx.restore();
}
