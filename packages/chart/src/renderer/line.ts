import type { PriceScale } from '../scales/price-scale.js';
import type { TimeScale } from '../scales/time-scale.js';
import type { Rect } from '../types.js';
import { dashPattern, type LineStyle as DashStyle } from '../drawings/types.js';

/**
 * One plotted value, addressed by bar index.
 *
 * `null` is a gap, not a zero: an indicator inside its warm-up period, or a
 * session with no value. The difference matters — drawing a null as zero puts
 * a line through prices that never existed.
 */
export interface LinePoint {
    readonly index: number;
    readonly value: number | null;
    /** This point's own colour, or absent to use the series' colour. */
    readonly color?: string;
}

export interface LineStyle {
    readonly color: string;
    readonly lineWidth: number;
    readonly areaTopColor?: string;
    readonly areaBottomColor?: string;
    /** Solid unless said: a formula's `hline(50, lineStyle = "dotted")`. */
    readonly dash?: DashStyle;
}

export const DEFAULT_LINE_STYLE: LineStyle = {
    color: '#2962FF',
    lineWidth: 2,
};

export interface LineDrawArgs {
    readonly points: readonly LinePoint[];
    readonly timeScale: TimeScale;
    readonly priceScale: PriceScale;
    readonly rect: Rect;
    readonly style: LineStyle;
    readonly overscan?: number;
    /** Tỉ lệ điểm ảnh thiết bị của canvas; thiếu là 1. Cột giảm điểm tính theo điểm ảnh thiết bị. */
    readonly dpr?: number;
    /** Màu riêng của điểm, lúc vẽ trên nền đang mở; `style` thì nơi gọi đã đổi sẵn. */
    readonly ink?: (color: string) => string;
}

/** Màu của một điểm: màu riêng của nó, không thì của cả đường. */
export function pointColor({ ink, style }: LineDrawArgs, { color }: LinePoint): string {
    return color === undefined ? style.color : (ink?.(color) ?? color);
}

const DEFAULT_OVERSCAN = 2;

/** Lowest array position whose index is >= `target`. Points are sorted by index. */
function lowerBound(points: readonly LinePoint[], target: number): number {
    let low = 0;
    let high = points.length;
    while (low < high) {
        const mid = (low + high) >>> 1;
        if (points[mid]!.index < target) low = mid + 1;
        else high = mid;
    }
    return low;
}

/**
 * Giảm điểm theo cột điểm ảnh thiết bị: nhiều điểm rơi vào một cột thì chỉ giữ điểm đầu, thấp nhất,
 * cao nhất và cuối của cột, theo thứ tự chỉ số. Nét qua cột ấy phủ đúng khoảng dọc cũ và nối đúng
 * hai cột bên cạnh, nên hình không đổi (PF18 của kế hoạch 1d). Một đoạn liền (không có khoảng
 * trống) vào, một đoạn liền ra. `columnOf` cho toạ độ x đã nhân tỉ lệ điểm ảnh thiết bị.
 *
 * Với `minBarSpacing` mặc định 0,5 px, mỗi cột có tối đa hai nến, nên không bỏ được điểm nào và hàm
 * trả nguyên đoạn. Nó chỉ có tác dụng khi host đặt `minBarSpacing` nhỏ hơn.
 */
function decimateRun(
    run: readonly LinePoint[],
    columnOf: (index: number) => number,
): readonly LinePoint[] {
    // Thang thời gian tuyến tính: cách nhau từ nửa điểm ảnh trở lên thì mỗi cột tối đa hai điểm, mà
    // hai điểm thì đều là điểm đầu và điểm cuối của cột: không có gì để bỏ.
    if (run.length < 3) return run;
    if ((columnOf(run[run.length - 1]!.index) - columnOf(run[0]!.index)) * 2 >= run.length - 1)
        return run;
    // Mỗi đoạn tô theo màu điểm cuối của nó: bỏ điểm là mất hay dời ranh giới màu.
    // shortcut: đoạn nhiều màu không giảm điểm; nâng cấp nếu đường nhiều màu dài làm chậm khung hình.
    if (run.some((point) => point.color !== run[0]!.color)) return run;
    const out: LinePoint[] = [];
    let column = Number.NaN;
    let first = run[0]!;
    let low = first;
    let high = first;
    let last = first;
    // Bỏ điểm vừa đẩy: các điểm trùng nhau luôn đứng liền nhau vì đã theo thứ tự chỉ số.
    const push = (point: LinePoint) => {
        if (out[out.length - 1] !== point) out.push(point);
    };
    // Điểm đầu có chỉ số nhỏ nhất, điểm cuối lớn nhất; thấp và cao nằm giữa, theo thứ tự chỉ số.
    const flush = () => {
        push(first);
        if (low.index <= high.index) {
            push(low);
            push(high);
        } else {
            push(high);
            push(low);
        }
        push(last);
    };
    for (const point of run) {
        const at = Math.floor(columnOf(point.index));
        if (at !== column) {
            if (!Number.isNaN(column)) flush();
            column = at;
            first = low = high = last = point;
            continue;
        }
        last = point;
        if ((point.value as number) < (low.value as number)) low = point;
        if ((point.value as number) > (high.value as number)) high = point;
    }
    flush();
    return out;
}

/** Contiguous runs of non-null values inside the visible window, decimated per pixel column. */
function visibleRuns(args: LineDrawArgs): (readonly LinePoint[])[] {
    const { points, timeScale, rect } = args;
    // Canvas vẽ theo px CSS sau `setTransform(dpr)`: một cột CSS trùm nhiều cột thiết bị.
    const dpr = args.dpr ?? 1;
    const xOf = (index: number) => (rect.x + timeScale.indexToX(index)) * dpr;
    const overscan = args.overscan ?? DEFAULT_OVERSCAN;

    const visible = timeScale.visibleLogicalRange();
    const first = Math.floor(visible.from) - overscan;
    const last = Math.ceil(visible.to) + overscan;

    const runs: (readonly LinePoint[])[] = [];
    let run: LinePoint[] = [];

    // Binary search in, then walk only the visible span: cost follows the window,
    // not the length of history.
    for (let i = lowerBound(points, first); i < points.length; i += 1) {
        const point = points[i]!;
        if (point.index > last) break;

        if (point.value === null || !Number.isFinite(point.value)) {
            if (run.length > 1) runs.push(decimateRun(run, xOf));
            run = [];
            continue;
        }
        run.push(point);
    }

    if (run.length > 1) runs.push(decimateRun(run, xOf));
    return runs;
}

function tracePath(
    ctx: CanvasRenderingContext2D,
    run: readonly LinePoint[],
    args: LineDrawArgs,
): void {
    const { timeScale, priceScale, rect } = args;
    ctx.beginPath();
    run.forEach((point, i) => {
        const x = rect.x + timeScale.indexToX(point.index);
        const y = rect.y + priceScale.priceToY(point.value as number);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
    });
}

function withClip(ctx: CanvasRenderingContext2D, rect: Rect, body: () => void): void {
    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
    body();
    ctx.restore();
}

/** Draws a line series. A run of fewer than two points draws nothing. */
export function drawLine(ctx: CanvasRenderingContext2D, args: LineDrawArgs): void {
    const { rect, style } = args;
    if (rect.width <= 0 || rect.height <= 0 || args.points.length === 0) return;

    const runs = visibleRuns(args);
    if (runs.length === 0) return;

    withClip(ctx, rect, () => {
        ctx.strokeStyle = style.color;
        ctx.lineWidth = style.lineWidth;
        ctx.lineJoin = 'round';
        ctx.lineCap = style.dash === 'dotted' ? 'butt' : 'round';
        ctx.setLineDash(dashPattern(style.dash ?? 'solid', style.lineWidth));

        for (const run of runs) {
            // A run that shares one colour draws as a single stroke; a run with
            // mixed colours draws one stroke per segment.
            const colors = new Set(run.map((point) => pointColor(args, point)));
            if (colors.size === 1) {
                ctx.strokeStyle = [...colors][0] ?? style.color;
                tracePath(ctx, run, args);
                ctx.stroke();
                continue;
            }

            for (let i = 1; i < run.length; i += 1) {
                ctx.strokeStyle = pointColor(args, run[i]!);
                tracePath(ctx, [run[i - 1]!, run[i]!], args);
                ctx.stroke();
            }
        }
    });
}

/** Draw a line with the space beneath it filled down to the pane floor. */
export function drawArea(ctx: CanvasRenderingContext2D, args: LineDrawArgs): void {
    const { rect, style } = args;
    if (rect.width <= 0 || rect.height <= 0 || args.points.length === 0) return;

    const runs = visibleRuns(args);
    if (runs.length === 0) return;

    const floor = rect.y + rect.height;

    withClip(ctx, rect, () => {
        for (const run of runs) {
            const startX = rect.x + args.timeScale.indexToX(run[0]!.index);
            const endX = rect.x + args.timeScale.indexToX(run[run.length - 1]!.index);

            tracePath(ctx, run, args);
            ctx.lineTo(endX, floor);
            ctx.lineTo(startX, floor);
            ctx.closePath();
            ctx.fillStyle = style.areaTopColor ?? style.color;
            ctx.fill();

            tracePath(ctx, run, args);
            ctx.strokeStyle = style.color;
            ctx.lineWidth = style.lineWidth;
            ctx.stroke();
        }
    });
}
