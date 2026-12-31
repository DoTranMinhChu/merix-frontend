import { PROFILE_ROWS } from '../drawings/types.js';
import type { Bar, EpochMs } from '../types.js';
import type { ChartTheme } from '../theme.js';

/** Tính cả mép dưới, không tính mép trên. */
export interface ProfileRow {
    readonly low: number;
    readonly high: number;
    /** Khối lượng của các nến đóng không thấp hơn giá mở. */
    readonly up: number;
    readonly down: number;
}

export interface VolumeProfile {
    /** Từ dưới lên. */
    readonly rows: readonly ProfileRow[];
    /** Chỉ số hàng có khối lượng lớn nhất. */
    readonly poc: number;
    /** Chỉ số hàng, tính cả hai đầu. */
    readonly valueAreaLow: number;
    readonly valueAreaHigh: number;
    /** VAL là đáy hàng thấp nhất, VAH là đỉnh hàng cao nhất. */
    readonly valueAreaLowPrice: number;
    readonly valueAreaHighPrice: number;
    readonly total: number;
    readonly maxRow: number;
    /**
     * Giá giữa hàng POC sau mỗi nến từ `from` tới `to`; null khi chưa có giao dịch. Chỉ có khi được
     * yêu cầu.
     */
    readonly developing?: readonly (number | null)[];
}

export interface ProfileRequest {
    /** Chỉ số nến, tính cả hai đầu. */
    readonly from: number;
    readonly to: number;
    /** Số hàng tối đa; ít hơn khi miền giá có ít bước giá hơn. */
    readonly rows: number;
    /** Bước giá: mọi mép hàng là bội của nó. */
    readonly tick: number;
    /** 0..1. */
    readonly valueArea: number;
    /** Nến cần bỏ: một lệnh khớp lớn của phiên đấu giá sẽ thành POC. */
    readonly exclude?: (time: EpochMs) => boolean;
    readonly developing?: boolean;
}

/**
 * Số thứ tự bước giá. Epsilon bù sai số nhị phân: 10.2 / 0.05 ra 203.99999999999997 mà phải là 204.
 */
function tickOf(price: number, tick: number): number {
    return Math.floor(price / tick + 1e-7);
}

/** Đổi ngược ra giá, bỏ đuôi sai số nhị phân. */
function priceOf(ticks: number, tick: number): number {
    return Math.round(ticks * tick * 1e8) / 1e8;
}

/** Mảng nến hay kho nến của biểu đồ: đọc theo chỉ số, không chép. */
export interface BarSource {
    readonly length: number;
    at(index: number): Bar | undefined;
}

export function computeVolumeProfile(
    bars: BarSource,
    request: ProfileRequest,
): VolumeProfile | null {
    const { tick } = request;
    // `rows` có thể đến từ dữ liệu lưu hay link chia sẻ, nên phải kiểm.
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

    // Hàng là số nguyên bước giá và mép là bội của hàng, để giá thấp nhất đổi một bước không làm
    // mọi hàng dời theo.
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
            // Chia đều khối lượng cho mọi bước giá nến đi qua.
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

    // Mở từ POC ra, mỗi lần lấy hàng kề lớn hơn (bằng nhau thì lấy cả hai), tới khi đủ phần hay hết
    // hàng.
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

/** Sai số tương đối để coi hai khối lượng hay hai khoảng cách là bằng nhau. */
const TIE = 1e-9;

/**
 * Bằng nhau thì lấy hàng gần giá đóng cuối hơn, rồi tới hàng thấp hơn, để đường không nhấp nháy
 * giữa hai hàng.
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
        // Khối lượng là tổng số lẻ: lệch nhau cỡ sai số làm tròn thì coi là bằng.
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
    readonly poc: string;
    readonly valueArea: string;
}

/** Khác màu nến, vì các hàng nằm dưới nến. */
export const PROFILE_COLORS: ProfileColors = {
    up: '#3B82F6',
    down: '#F59E0B',
    // Khác đỏ, vì đỏ là nến giảm và đường giá cuối.
    poc: '#D946EF',
    valueArea: '#3B82F6',
};

const LIGHT_PROFILE_COLORS: ProfileColors = {
    ...PROFILE_COLORS,
    up: '#2563EB',
    down: '#D97706',
    valueArea: '#2563EB',
};

export function profileColors(theme: ChartTheme): ProfileColors {
    return theme === 'light' ? LIGHT_PROFILE_COLORS : PROFILE_COLORS;
}

export interface ProfileDrawArgs {
    readonly priceToY: (price: number) => number;
    /** Px nơi các hàng bắt đầu, và hướng mọc. */
    readonly edge: number;
    readonly direction: 1 | -1;
    /** Px, của hàng dài nhất. */
    readonly length: number;
    /** Miền ngang của các đường POC, VAH, VAL. */
    readonly lineFrom: number;
    readonly lineTo: number;
    readonly colors: ProfileColors;
    readonly lineWidth?: number;
    /** Toạ độ x của nến thứ `offset` tính từ nến đầu của miền. */
    readonly barX?: (offset: number) => number;
}

export function drawVolumeProfile(
    ctx: CanvasRenderingContext2D,
    profile: VolumeProfile,
    args: ProfileDrawArgs,
): void {
    const { priceToY, edge, direction, colors } = args;
    ctx.save();
    // Context đã mang độ đục của hình; độ đục của hàng nhân thêm vào.
    const alpha = ctx.globalAlpha;

    for (const [index, row] of profile.rows.entries()) {
        const top = Math.min(priceToY(row.high), priceToY(row.low));
        let height = Math.abs(priceToY(row.low) - priceToY(row.high));
        // Khe 1px giữa các hàng khi đủ cao.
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

    // POC theo thời gian, vẽ bậc thang.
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
