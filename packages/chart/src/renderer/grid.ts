import type { PriceTick, TimeTick } from './axes.js';
import type { Rect } from '../types.js';

export interface GridStyle {
    readonly color: string;
    readonly lineWidth: number;
}

/** `vertical`: các mốc thời gian; `horizontal`: các mức giá. */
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

/** Theo các nấc của trục, nên luôn thẳng hàng với nhãn. */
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
        // Lệch nửa px để nét 1px nằm gọn trên một điểm ảnh.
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
