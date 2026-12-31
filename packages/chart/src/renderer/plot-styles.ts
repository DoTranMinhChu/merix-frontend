import { pointColor, type LineDrawArgs, type LinePoint } from './line.js';

export const PLOT_SHAPES = ['stepLine', 'histogram', 'columns', 'dots', 'cross'] as const;

export type PlotShape = (typeof PLOT_SHAPES)[number];

/** Mức mà cột và vùng tô bắt đầu. */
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

/** `columns` chỉ khác `histogram` ở bề rộng. */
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
            // Mỗi điểm có thể có màu riêng.
            ctx.fillStyle = pointColor(args, point);
            const x = rect.x + timeScale.indexToX(point.index);
            const y = rect.y + priceScale.priceToY(point.value as number);
            const top = Math.min(y, zero);
            // Tối thiểu 1px, để giá trị gần 0 vẫn thấy được.
            const height = Math.max(1, Math.abs(y - zero));
            ctx.fillRect(x - barWidth / 2, top, barWidth, height);
        }
    });
}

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

/** Rõ hơn chấm khi nến sát nhau. */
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

/** Giữ giá trị tới nến sau, không nối chéo. */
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
 * Bảng chỉ số → giá trị của một biên, dựng một lần cho mỗi mảng. Khoá là chính mảng, nên nơi gọi
 * phải đưa bản chép không ai sửa.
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
 * Thiếu một biên thì dải đứt. Khớp hai biên theo `index` của điểm, không theo vị trí trong mảng,
 * nên dải có thể lệch trước hay sau nến.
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
