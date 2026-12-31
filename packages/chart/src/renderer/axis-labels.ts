import type { Rect } from '../types.js';
import { contrast } from '../ink.js';
import { CHART_FONT, CHART_FONT_FAMILY } from './font.js';

export interface AxisLabelStyle {
    readonly background: string;
    readonly textColor: string;
    /** Thay `textColor` khi tương phản với nền ô tốt hơn. */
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

/** Px, chưa tính lề. */
const LINE_HEIGHT = 16;

const SUBTEXT_FONT = `11px ${CHART_FONT_FAMILY}`;
const SUBTEXT_LINE_HEIGHT = 13;

const CORNER_RADIUS = 2;

export interface PriceLabelArgs {
    readonly y: number;
    readonly text: string;
    readonly rect: Rect;
    readonly style: AxisLabelStyle;
    /** Dòng nhỏ dưới giá. Ô nở xuống dưới, để giá vẫn ngang mức của nó. */
    readonly subtext?: string;
    /** Mép trên đã được `stackLabels` xếp. Vắng: dòng đầu canh giữa theo `y`. */
    readonly top?: number;
}

export function priceLabelHeight(style: AxisLabelStyle, subtext = false): number {
    const firstLine = LINE_HEIGHT + style.paddingY * 2;
    return subtext ? firstLine + SUBTEXT_LINE_HEIGHT : firstLine;
}

/** Mép trên khi không có nhãn nào khác, kẹp trong trục. */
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

export interface LabelRequest {
    readonly id: string;
    /** Mép trên mong muốn (`naturalLabelTop`). */
    readonly top: number;
    readonly height: number;
    /** Số lớn giữ chỗ, số nhỏ phải dời. */
    readonly priority: number;
}

export interface PlacedLabel {
    readonly id: string;
    readonly top: number;
    readonly height: number;
}

/**
 * Xếp để không nhãn nào che nhãn nào: theo thứ tự ưu tiên, mỗi nhãn lấy chỗ trống gần chỗ mong muốn
 * nhất trong `[minTop, maxBottom]`. Hết chỗ thì nhãn bị bỏ.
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
            // Nhãn đầu chỉ không vừa khi trục thấp hơn chính nó: vẫn giữ.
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

/** Không có `roundRect` thì vẽ hình chữ nhật thường. */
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

/** Rộng bằng cả lề, để không giật theo số chữ số. Kẹp trong trục, để không tràn sang vùng vẽ. */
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
