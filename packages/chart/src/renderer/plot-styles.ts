import { pointColor, type LineDrawArgs, type LinePoint } from './line.js';

/** Ways a series can be drawn other than as a line. */
export const PLOT_SHAPES = ['stepLine', 'histogram', 'columns', 'dots', 'cross'] as const;

export type PlotShape = (typeof PLOT_SHAPES)[number];

/** Where a histogram, column or area plot fills from. */
export const DEFAULT_BASELINE = 0;

function visible(args: LineDrawArgs): LinePoint[] {
    const visibleRange = args.timeScale.visibleLogicalRange();
    const first = Math.floor(visibleRange.from) - 1;
    const last = Math.ceil(visibleRange.to) + 1;

    return args.points.filter(
        (point) =>
            point.index >= first &&
            point.index <= last &&
            point.value !== null &&
            Number.isFinite(point.value),
    );
}

function withClip(ctx: CanvasRenderingContext2D, args: LineDrawArgs, body: () => void): void {
    const { rect } = args;
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
    body();
    ctx.restore();
}

/** Draws bars from a baseline. `columns` is the same drawing with a wider bar. */
export function drawBars(
    ctx: CanvasRenderingContext2D,
    args: LineDrawArgs,
    options: { readonly baseline: number; readonly widthRatio: number },
): void {
    const { rect, style, timeScale, priceScale } = args;
    if (rect.width <= 0 || rect.height <= 0) return;

    const points = visible(args);
    if (points.length === 0) return;

    const barWidth = Math.max(1, timeScale.barSpacing() * options.widthRatio);
    const zero = rect.y + priceScale.priceToY(options.baseline);

    withClip(ctx, args, () => {
        ctx.fillStyle = style.color;
        for (const point of points) {
            // Each point may override the plot's color (e.g. per-bar up/down coloring).
            ctx.fillStyle = pointColor(args, point);
            const x = rect.x + timeScale.indexToX(point.index);
            const y = rect.y + priceScale.priceToY(point.value as number);
            const top = Math.min(y, zero);
            // Clamp to at least 1px so a near-zero value is still visible.
            const height = Math.max(1, Math.abs(y - zero));
            ctx.fillRect(x - barWidth / 2, top, barWidth, height);
        }
    });
}

/** A marker per bar, with nothing joining them. */
export function drawDots(ctx: CanvasRenderingContext2D, args: LineDrawArgs): void {
    const { rect, style, timeScale, priceScale } = args;
    if (rect.width <= 0 || rect.height <= 0) return;

    const points = visible(args);
    if (points.length === 0) return;

    const radius = Math.max(1, style.lineWidth);

    withClip(ctx, args, () => {
        ctx.fillStyle = style.color;
        for (const point of points) {
            const x = rect.x + timeScale.indexToX(point.index);
            const y = rect.y + priceScale.priceToY(point.value as number);
            ctx.beginPath();
            ctx.arc(x, y, radius, 0, Math.PI * 2);
            ctx.fill();
        }
    });
}

/** A cross per bar — readable where dots merge into a band at tight spacing. */
export function drawCrosses(ctx: CanvasRenderingContext2D, args: LineDrawArgs): void {
    const { rect, style, timeScale, priceScale } = args;
    if (rect.width <= 0 || rect.height <= 0) return;

    const points = visible(args);
    if (points.length === 0) return;

    const arm = Math.max(2, style.lineWidth * 2);

    withClip(ctx, args, () => {
        ctx.strokeStyle = style.color;
        ctx.lineWidth = style.lineWidth;
        for (const point of points) {
            const x = rect.x + timeScale.indexToX(point.index);
            const y = rect.y + priceScale.priceToY(point.value as number);
            ctx.beginPath();
            ctx.moveTo(x - arm, y);
            ctx.lineTo(x + arm, y);
            ctx.moveTo(x, y - arm);
            ctx.lineTo(x, y + arm);
            ctx.stroke();
        }
    });
}

/** Draws a line that holds each value flat until the next bar, rather than sloping between them. */
export function drawStepLine(ctx: CanvasRenderingContext2D, args: LineDrawArgs): void {
    const { rect, style, timeScale, priceScale } = args;
    if (rect.width <= 0 || rect.height <= 0) return;

    const points = visible(args);
    if (points.length < 2) return;

    withClip(ctx, args, () => {
        ctx.strokeStyle = style.color;
        ctx.lineWidth = style.lineWidth;
        ctx.lineJoin = 'miter';
        ctx.beginPath();

        let previousY = 0;
        points.forEach((point, i) => {
            const x = rect.x + timeScale.indexToX(point.index);
            const y = rect.y + priceScale.priceToY(point.value as number);
            if (i === 0) {
                ctx.moveTo(x, y);
            } else {
                ctx.lineTo(x, previousY);
                ctx.lineTo(x, y);
            }
            previousY = y;
        });

        ctx.stroke();
    });
}

/**
 * Bảng chỉ số → giá trị của một cận, dựng một lần cho mỗi mảng chứ không mỗi khung hình (hai cận
 * của dải Bollinger hay mây Ichimoku là vài nghìn điểm). Engine chép mảng của dải (`setBand`, `setPoints`) nên mảng
 * làm khoá không bị ai sửa tại chỗ.
 */
const indexMaps = new WeakMap<readonly LinePoint[], Map<number, number | null>>();

function byIndex(points: readonly LinePoint[]): Map<number, number | null> {
    let map = indexMaps.get(points);
    if (map === undefined) {
        map = new Map(points.map((point) => [point.index, point.value]));
        indexMaps.set(points, map);
    }
    return map;
}

/**
 * Draws a filled band between two series' values.
 *
 * A bar where either bound is missing breaks the band instead of bridging it.
 * Bounds are matched by their points' `index`, not their place in the array,
 * so a band drawn ahead of or behind its bars (Ichimoku's cloud) lands
 * where its points say, past the newest bar included.
 */
export function drawBand(
    ctx: CanvasRenderingContext2D,
    args: LineDrawArgs & {
        readonly lower: readonly LinePoint[];
        readonly upper: readonly LinePoint[];
        readonly opacity: number;
    },
): void {
    const { rect, style, timeScale, priceScale, lower, upper } = args;
    if (rect.width <= 0 || rect.height <= 0) return;

    const visibleRange = timeScale.visibleLogicalRange();
    const first = Math.floor(visibleRange.from) - 1;
    const last = Math.ceil(visibleRange.to) + 1;
    const lows = byIndex(lower);
    const highs = byIndex(upper);

    type Pair = { readonly x: number; readonly top: number; readonly bottom: number };
    const runs: Pair[][] = [];
    let run: Pair[] = [];

    for (let index = first; index <= last; index += 1) {
        const low = lows.get(index) ?? null;
        const high = highs.get(index) ?? null;

        if (low === null || high === null || !Number.isFinite(low) || !Number.isFinite(high)) {
            if (run.length > 1) runs.push(run);
            run = [];
            continue;
        }

        run.push({
            x: rect.x + timeScale.indexToX(index),
            top: rect.y + priceScale.priceToY(Math.max(low, high)),
            bottom: rect.y + priceScale.priceToY(Math.min(low, high)),
        });
    }
    if (run.length > 1) runs.push(run);
    if (runs.length === 0) return;

    withClip(ctx, args, () => {
        ctx.globalAlpha = args.opacity;
        ctx.fillStyle = style.color;

        for (const band of runs) {
            ctx.beginPath();
            band.forEach((pair, i) => {
                if (i === 0) ctx.moveTo(pair.x, pair.top);
                else ctx.lineTo(pair.x, pair.top);
            });
            for (let i = band.length - 1; i >= 0; i -= 1) {
                ctx.lineTo(band[i]!.x, band[i]!.bottom);
            }
            ctx.closePath();
            ctx.fill();
        }

        ctx.globalAlpha = 1;
    });
}
