import type { Rect } from '../types.js';

/**
 * Signals drawn at a bar. Points are already in pixels — the caller has
 * turned a bar index and a price into a point, so this is testable without a
 * chart.
 */

export const MARKER_SHAPES = [
    'arrowUp',
    'arrowDown',
    'triangleUp',
    'triangleDown',
    'circle',
    'square',
    'diamond',
    'flag',
    'cross',
    'xCross',
    'labelUp',
    'labelDown',
] as const;

export type MarkerShape = (typeof MARKER_SHAPES)[number];

export type MarkerLocation = 'aboveBar' | 'belowBar' | 'atPrice' | 'top' | 'bottom';

export type MarkerSize = 'tiny' | 'small' | 'normal' | 'large';

export interface MarkerPoint {
    readonly x: number;
    /** The price the marker is about, already in pixels. */
    readonly y: number;
    readonly shape: MarkerShape;
    readonly location: MarkerLocation;
    readonly size: MarkerSize;
    readonly color: string;
    /** Drawn beside the shape. Empty means the shape alone. */
    readonly text: string;
}

/** Half-widths, in pixels. A marker is twice this across. */
const SIZES: Record<MarkerSize, number> = {
    tiny: 3,
    small: 5,
    normal: 7,
    large: 10,
};

/** How far a marker stands off the price it is about. */
const OFFSET = 10;

/** Where a marker sits: above/below offset from the price, top/bottom pin to the pane. */
function anchorY(point: MarkerPoint, rect: Rect, half: number): number {
    switch (point.location) {
        case 'aboveBar':
            return point.y - OFFSET - half;
        case 'belowBar':
            return point.y + OFFSET + half;
        case 'top':
            return rect.y + OFFSET + half;
        case 'bottom':
            return rect.y + rect.height - OFFSET - half;
        default:
            return point.y;
    }
}

function path(
    ctx: CanvasRenderingContext2D,
    point: MarkerPoint,
    x: number,
    y: number,
    half: number,
): void {
    switch (point.shape) {
        case 'arrowUp':
        case 'triangleUp':
            ctx.moveTo(x, y - half);
            ctx.lineTo(x + half, y + half);
            ctx.lineTo(x - half, y + half);
            ctx.closePath();
            return;

        case 'arrowDown':
        case 'triangleDown':
            ctx.moveTo(x, y + half);
            ctx.lineTo(x + half, y - half);
            ctx.lineTo(x - half, y - half);
            ctx.closePath();
            return;

        case 'circle':
            ctx.moveTo(x + half, y);
            ctx.arc(x, y, half, 0, Math.PI * 2);
            return;

        case 'square':
            ctx.moveTo(x - half, y - half);
            ctx.lineTo(x + half, y - half);
            ctx.lineTo(x + half, y + half);
            ctx.lineTo(x - half, y + half);
            ctx.closePath();
            return;

        case 'diamond':
            ctx.moveTo(x, y - half);
            ctx.lineTo(x + half, y);
            ctx.lineTo(x, y + half);
            ctx.lineTo(x - half, y);
            ctx.closePath();
            return;

        case 'flag':
            ctx.moveTo(x - half, y + half);
            ctx.lineTo(x - half, y - half);
            ctx.lineTo(x + half, y - half / 2);
            ctx.lineTo(x - half, y);
            ctx.closePath();
            return;

        case 'cross':
            ctx.moveTo(x - half, y);
            ctx.lineTo(x + half, y);
            ctx.moveTo(x, y - half);
            ctx.lineTo(x, y + half);
            return;

        case 'xCross':
            ctx.moveTo(x - half, y - half);
            ctx.lineTo(x + half, y + half);
            ctx.moveTo(x + half, y - half);
            ctx.lineTo(x - half, y + half);
            return;

        // A label is a tab with a point on it, so the point marks the bar and
        // the tab holds the text.
        case 'labelUp':
            ctx.moveTo(x, y - half);
            ctx.lineTo(x + half, y);
            ctx.lineTo(x + half, y + half);
            ctx.lineTo(x - half, y + half);
            ctx.lineTo(x - half, y);
            ctx.closePath();
            return;

        default:
            ctx.moveTo(x, y + half);
            ctx.lineTo(x + half, y);
            ctx.lineTo(x + half, y - half);
            ctx.lineTo(x - half, y - half);
            ctx.lineTo(x - half, y);
            ctx.closePath();
    }
}

/** Shapes drawn as a line rather than filled. */
const STROKED = new Set<MarkerShape>(['cross', 'xCross']);

export function drawMarkers(
    ctx: CanvasRenderingContext2D,
    rect: Rect,
    points: readonly MarkerPoint[],
): void {
    if (points.length === 0 || rect.width <= 0 || rect.height <= 0) return;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.font = '10px system-ui, -apple-system, sans-serif';

    for (const point of points) {
        // A signal from last March on a chart showing this week costs nothing.
        if (point.x < rect.x || point.x > rect.x + rect.width) continue;

        const half = SIZES[point.size];
        const y = anchorY(point, rect, half);

        ctx.strokeStyle = point.color;
        ctx.fillStyle = point.color;
        ctx.lineWidth = 1.5;

        ctx.beginPath();
        path(ctx, point, point.x, y, half);
        if (STROKED.has(point.shape)) ctx.stroke();
        else ctx.fill();

        if (point.text !== '') {
            ctx.textBaseline = point.location === 'belowBar' ? 'top' : 'bottom';
            ctx.fillText(
                point.text,
                point.x,
                point.location === 'belowBar' ? y + half + 2 : y - half - 2,
            );
        }
    }

    ctx.restore();
}
