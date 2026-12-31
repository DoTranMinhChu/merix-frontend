import type { EpochMs, Rect } from '../types.js';

export interface CrosshairPosition {
    /** Giá đọc theo thang của khung này. */
    readonly paneId: string;
    /** Có thể vượt quá nến cuối. */
    readonly index: number;
    /** Null khi không có nến tại `index`. */
    readonly time: EpochMs | null;
    readonly price: number;
    readonly x: number;
    readonly y: number;
}

/** `cross`: hai đường; `arrow`: chỉ đường dọc; `dot`: chỉ điểm; `hidden`: không vẽ. */
export const CROSSHAIR_MODES = ['cross', 'arrow', 'dot', 'hidden'] as const;

export type CrosshairMode = (typeof CROSSHAIR_MODES)[number];

export interface CrosshairStyle {
    readonly color: string;
    readonly lineWidth: number;
    readonly dash: readonly number[];
    readonly mode: CrosshairMode;
}

export const DEFAULT_CROSSHAIR_STYLE: CrosshairStyle = {
    color: '#9598A1',
    lineWidth: 1,
    dash: [6, 6],
    mode: 'cross',
};

/** Px. */
const DOT_RADIUS = 3;

export function drawCrosshair(
    ctx: CanvasRenderingContext2D,
    position: CrosshairPosition,
    rects: { readonly plot: Rect; readonly pane: Rect },
    style: CrosshairStyle,
): void {
    const { plot, pane } = rects;
    if (plot.width <= 0 || plot.height <= 0) return;
    if (position.x < plot.x || position.x > plot.x + plot.width) return;
    if (style.mode === 'hidden') return;

    ctx.save();
    ctx.strokeStyle = style.color;
    ctx.lineWidth = style.lineWidth;
    ctx.setLineDash([...style.dash]);

    // Đường dọc chạy qua mọi khung.
    ctx.beginPath();
    ctx.rect(plot.x, plot.y, plot.width, plot.height);
    ctx.clip();

    if (style.mode === 'dot') {
        ctx.fillStyle = style.color;
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(position.x, position.y, DOT_RADIUS, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        return;
    }

    const x = Math.round(position.x) + 0.5;
    ctx.beginPath();
    ctx.moveTo(x, plot.y);
    ctx.lineTo(x, plot.y + plot.height);
    ctx.stroke();

    // Đường ngang chỉ trong khung có thang của nó.
    if (
        style.mode === 'cross' &&
        pane.height > 0 &&
        position.y >= pane.y &&
        position.y <= pane.y + pane.height
    ) {
        const y = Math.round(position.y) + 0.5;
        ctx.beginPath();
        ctx.moveTo(pane.x, y);
        ctx.lineTo(pane.x + pane.width, y);
        ctx.stroke();
    }

    ctx.restore();
}
