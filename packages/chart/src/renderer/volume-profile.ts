import { PROFILE_ROWS } from '../drawings/types.js';
import type { Bar, EpochMs } from '../types.js';
import type { ChartTheme } from '../theme.js';

/**
 * Volume at price: how much traded in each band of price over a run of bars.
 *
 * Pure, so the visible-range profile and the fixed-range drawing share one
 * answer and a test can pin it. Drawing is separate (`drawVolumeProfile`).
 */

/** One band of price, bottom edge inclusive, top edge exclusive. */
export interface ProfileRow {
    readonly low: number;
    readonly high: number;
    /** Volume of bars that closed at or above their open. */
    readonly up: number;
    readonly down: number;
}

export interface VolumeProfile {
    /** Bottom to top. */
    readonly rows: readonly ProfileRow[];
    /** Index of the row that traded most: the point of control. */
    readonly poc: number;
    /** Rows of the value area, inclusive. */
    readonly valueAreaLow: number;
    readonly valueAreaHigh: number;
    /** The value area's edges in price: VAL is its lowest row's bottom, VAH its highest row's top. */
    readonly valueAreaLowPrice: number;
    readonly valueAreaHighPrice: number;
    readonly total: number;
    /** The most any one row holds, which the histogram's widths are scaled to. */
    readonly maxRow: number;
    /**
     * The point of control's price (its row's middle) after each bar from
     * `from` to `to`, null until a bar has traded. Only when asked for.
     */
    readonly developing?: readonly (number | null)[];
}

export interface ProfileRequest {
    /** Bar indices, inclusive. */
    readonly from: number;
    readonly to: number;
    /** At most this many rows; fewer when the range holds fewer ticks. */
    readonly rows: number;
    /** The instrument's price step: every row edge is a multiple of it. */
    readonly tick: number;
    /** Share of the volume the value area holds, 0..1 (0.7 is the usual). */
    readonly valueArea: number;
    /** Bars to leave out (an auction's single print would otherwise be the POC). */
    readonly exclude?: (time: EpochMs) => boolean;
    readonly developing?: boolean;
}

/**
 * The price's tick number. The epsilon absorbs binary fractions: 10.2 / 0.05
 * is 203.99999999999997, which is tick 204.
 */
function tickOf(price: number, tick: number): number {
    return Math.floor(price / tick + 1e-7);
}

/** A tick number back to a price, without the binary-fraction tail. */
function priceOf(ticks: number, tick: number): number {
    return Math.round(ticks * tick * 1e8) / 1e8;
}

/** An array of bars, or the chart's own store: read by index, never copied. */
export interface BarSource {
    readonly length: number;
    at(index: number): Bar | undefined;
}

export function computeVolumeProfile(
    bars: BarSource,
    request: ProfileRequest,
): VolumeProfile | null {
    const { tick } = request;
    // A saved workspace or a shared link can carry anything: a row count that
    // is not a whole number draws nothing, and none draws more than a profile may.
    if (!(tick > 0) || !Number.isInteger(request.rows) || request.rows < 1) return null;
    const rows = Math.min(request.rows, PROFILE_ROWS.max);
    const valueArea = Number.isFinite(request.valueArea)
        ? Math.min(1, Math.max(0, request.valueArea))
        : 0.7;

    const from = Math.max(0, Math.floor(request.from));
    const to = Math.min(bars.length - 1, Math.ceil(request.to));

    const counted: Bar[] = [];
    let lowest = Infinity;
    let highest = -Infinity;
    for (let index = from; index <= to; index += 1) {
        const bar = bars.at(index)!;
        if (!((bar.volume ?? 0) > 0)) continue;
        if (request.exclude?.(bar.time) === true) continue;
        counted.push(bar);
        lowest = Math.min(lowest, bar.low);
        highest = Math.max(highest, bar.high);
    }
    if (counted.length === 0) return null;

    // Rows are whole ticks, and their edges whole multiples of the row: a
    // low-priced stock gets one row per tick rather than ragged slices of one,
    // and a pan that moves the low by a tick does not shift every row.
    const lowTick = tickOf(lowest, tick);
    const highTick = tickOf(highest, tick);
    let size = Math.max(1, Math.ceil((highTick - lowTick + 1) / rows));
    while (Math.floor(highTick / size) - Math.floor(lowTick / size) + 1 > rows) size += 1;
    const start = Math.floor(lowTick / size) * size;
    const count = Math.floor(highTick / size) - Math.floor(lowTick / size) + 1;

    const up = new Float64Array(count);
    const down = new Float64Array(count);
    const developing: (number | null)[] = [];
    const middle = (row: number): number => priceOf(start + row * size + size / 2, tick);

    let barAt = 0;
    for (let index = from; index <= to; index += 1) {
        const bar = bars.at(index)!;
        if (bar === counted[barAt]) {
            barAt += 1;
            // Evenly over every tick the bar's range touched; a row takes the
            // share of the ticks it holds.
            const low = tickOf(bar.low, tick);
            const high = tickOf(bar.high, tick);
            const share = bar.volume! / (high - low + 1);
            const side = bar.close >= bar.open ? up : down;
            for (let row = Math.floor((low - start) / size); row < count; row += 1) {
                const rowLow = start + row * size;
                if (rowLow > high) break;
                side[row]! +=
                    share * (Math.min(high, rowLow + size - 1) - Math.max(low, rowLow) + 1);
            }
        }
        if (request.developing === true) {
            developing.push(
                barAt === 0 ? null : middle(pointOfControl(up, down, bar.close, middle)),
            );
        }
    }

    const totals = Array.from(up, (value, row) => value + down[row]!);
    const total = totals.reduce((sum, value) => sum + value, 0);
    const poc = pointOfControl(up, down, counted.at(-1)!.close, middle);

    // Out from the point of control, taking whichever neighbour traded more
    // (both on a tie), until the share is held or there is nothing left.
    let lowRow = poc;
    let highRow = poc;
    let held = totals[poc]!;
    const target = total * valueArea - 1e-9;
    while (held < target && (lowRow > 0 || highRow < count - 1)) {
        const below = lowRow > 0 ? totals[lowRow - 1]! : -1;
        const above = highRow < count - 1 ? totals[highRow + 1]! : -1;
        if (above >= below) held += totals[++highRow]!;
        if (below >= above) held += totals[--lowRow]!;
    }

    return {
        rows: totals.map((_value, row) => ({
            low: priceOf(start + row * size, tick),
            high: priceOf(start + (row + 1) * size, tick),
            up: up[row]!,
            down: down[row]!,
        })),
        poc,
        valueAreaLow: lowRow,
        valueAreaHigh: highRow,
        valueAreaLowPrice: priceOf(start + lowRow * size, tick),
        valueAreaHighPrice: priceOf(start + (highRow + 1) * size, tick),
        total,
        maxRow: Math.max(...totals),
        ...(request.developing === true ? { developing } : {}),
    };
}

/** How close, relatively, two volumes or two distances are to count as equal. */
const TIE = 1e-9;

/**
 * The row that traded most. A tie goes to the row whose middle is nearer the
 * last close, then to the lower row, so the line never flickers between two.
 */
function pointOfControl(
    up: Float64Array,
    down: Float64Array,
    close: number,
    middle: (row: number) => number,
): number {
    let best = 0;
    let bestVolume = -1;
    for (let row = 0; row < up.length; row += 1) {
        const volume = up[row]! + down[row]!;
        // Volumes are sums of fractional shares: two rows a rounding error apart
        // traded the same, and are told apart by the close, not the float noise.
        const near = TIE * Math.max(1, volume, bestVolume);
        if (
            volume > bestVolume + near ||
            (Math.abs(volume - bestVolume) <= near &&
                Math.abs(middle(row) - close) < Math.abs(middle(best) - close) - TIE)
        ) {
            best = row;
            bestVolume = volume;
        }
    }
    return best;
}

export interface ProfileColors {
    readonly up: string;
    readonly down: string;
    /** The point of control's line. */
    readonly poc: string;
    /** The value area's edges. */
    readonly valueArea: string;
}

/**
 * Blue and amber rather than the candles' green and red: the histogram sits
 * under the bars, and in their colours it would read as more candles.
 */
export const PROFILE_COLORS: ProfileColors = {
    up: '#3B82F6',
    down: '#F59E0B',
    // Fuchsia, not red: red is the falling candle and the last-price line, and
    // a red POC read as one more price line (review M-4).
    poc: '#D946EF',
    valueArea: '#3B82F6',
};

/** Deeper tints on white, where the dark theme's rows read faint (WP-22 review M-4). */
const LIGHT_PROFILE_COLORS: ProfileColors = {
    ...PROFILE_COLORS,
    up: '#2563EB',
    down: '#D97706',
    valueArea: '#2563EB',
};

/** A profile's colours in a theme, before the reader picks their own. */
export function profileColors(theme: ChartTheme): ProfileColors {
    return theme === 'light' ? LIGHT_PROFILE_COLORS : PROFILE_COLORS;
}

export interface ProfileDrawArgs {
    readonly priceToY: (price: number) => number;
    /** Where the rows start, in pixels, and which way they grow. */
    readonly edge: number;
    readonly direction: 1 | -1;
    /** How long the busiest row is drawn, in pixels. */
    readonly length: number;
    /** How far the POC and value-area lines run. */
    readonly lineFrom: number;
    readonly lineTo: number;
    readonly colors: ProfileColors;
    readonly lineWidth?: number;
    /** The x of the bar `offset` bars after the profile's first: where the developing POC steps. */
    readonly barX?: (offset: number) => number;
}

/** The rows as a histogram, the value area stronger than the rest, and its three lines. */
export function drawVolumeProfile(
    ctx: CanvasRenderingContext2D,
    profile: VolumeProfile,
    args: ProfileDrawArgs,
): void {
    const { priceToY, edge, direction, colors } = args;
    ctx.save();
    // A drawing's own opacity is already on the context; the profile's tints go on top of it.
    const alpha = ctx.globalAlpha;

    for (const [index, row] of profile.rows.entries()) {
        const top = Math.min(priceToY(row.high), priceToY(row.low));
        let height = Math.abs(priceToY(row.low) - priceToY(row.high));
        // A hairline between rows, once they are tall enough to spare one.
        if (height > 3) height -= 1;
        const inside = index >= profile.valueAreaLow && index <= profile.valueAreaHigh;
        ctx.globalAlpha = alpha * (inside ? 0.55 : 0.32);

        let from = edge;
        for (const [volume, color] of [
            [row.up, colors.up],
            [row.down, colors.down],
        ] as const) {
            const length = (volume / profile.maxRow) * args.length;
            ctx.fillStyle = color;
            ctx.fillRect(direction === 1 ? from : from - length, top, length, height);
            from += direction * length;
        }
    }

    ctx.globalAlpha = alpha;
    const across = (price: number): void => {
        const y = Math.round(priceToY(price)) + 0.5;
        ctx.beginPath();
        ctx.moveTo(args.lineFrom, y);
        ctx.lineTo(args.lineTo, y);
        ctx.stroke();
    };

    ctx.lineWidth = 1;
    ctx.strokeStyle = colors.valueArea;
    ctx.setLineDash([4, 3]);
    across(profile.valueAreaHighPrice);
    across(profile.valueAreaLowPrice);

    ctx.setLineDash([]);
    ctx.strokeStyle = colors.poc;
    ctx.lineWidth = args.lineWidth ?? 1.5;
    const poc = profile.rows[profile.poc]!;
    across((poc.low + poc.high) / 2);

    // The developing POC as steps: it holds a price until a bar moves it.
    if (profile.developing !== undefined && args.barX !== undefined) {
        ctx.lineWidth = 1;
        ctx.beginPath();
        let drawing = false;
        for (const [offset, price] of profile.developing.entries()) {
            if (price === null) continue;
            const x = args.barX(offset);
            const y = priceToY(price);
            if (drawing) ctx.lineTo(x, y);
            else ctx.moveTo(x, y);
            ctx.lineTo(args.barX(offset + 1), y);
            drawing = true;
        }
        ctx.stroke();
    }
    ctx.restore();
}
