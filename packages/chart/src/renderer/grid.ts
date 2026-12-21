import type { PriceTick, TimeTick } from './axes.js';
import type { Rect } from '../types.js';

export interface GridStyle {
    readonly color: string;
    readonly lineWidth: number;
}

/** Which of the two line families to draw: vertical is the time grid, horizontal the price grid. */
export interface GridVisibility {
    readonly vertical: boolean;
    readonly horizontal: boolean;
}

export const DEFAULT_GRID_STYLE: GridStyle = {
    color: '#1E222D',
    lineWidth: 1,
};

export interface GridDrawArgs {
    readonly rect: Rect;
    readonly timeTicks: readonly TimeTick[];
    readonly priceTicks: readonly PriceTick[];
    readonly style: GridStyle;
}

/** Draws the background grid from the axis ticks, so it always lines up with the axis labels. */
export function drawGrid(ctx: CanvasRenderingContext2D, args: GridDrawArgs): void {
    const { rect, timeTicks, priceTicks, style } = args;

    if (rect.width <= 0 || rect.height <= 0) return;
    if (timeTicks.length === 0 && priceTicks.length === 0) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();

    ctx.strokeStyle = style.color;
    ctx.lineWidth = style.lineWidth;

    for (const tick of timeTicks) {
        if (tick.x < rect.x || tick.x > rect.x + rect.width) continue;
        // Half-pixel snap: an integer coordinate straddles two device pixels and
        // renders a 1px line as a 2px blur.
        const x = Math.round(tick.x) + 0.5;
        ctx.beginPath();
        ctx.moveTo(x, rect.y);
        ctx.lineTo(x, rect.y + rect.height);
        ctx.stroke();
    }

    for (const tick of priceTicks) {
        if (tick.y < rect.y || tick.y > rect.y + rect.height) continue;
        const y = Math.round(tick.y) + 0.5;
        ctx.beginPath();
        ctx.moveTo(rect.x, y);
        ctx.lineTo(rect.x + rect.width, y);
        ctx.stroke();
    }

    ctx.restore();
}
