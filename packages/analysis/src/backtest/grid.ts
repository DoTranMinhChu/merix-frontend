import type { Report } from './report.js';
import { LIMITS } from './rules.js';

/** Một tham số chạy từ `from` tới `to`; `from > to` là đếm lùi, `step` luôn dương. */
export interface Axis {
    readonly name: string;
    readonly from: number;
    readonly to: number;
    readonly step: number;
}

/** `AXIS_REPEATED`: hai trục cùng tên, trục sau sẽ đè giá trị của trục trước. */
export type GridProblem = 'STEP_INVALID' | 'TOO_MANY_COMBINATIONS' | 'NO_AXES' | 'AXIS_REPEATED';

export interface Cell {
    readonly params: Readonly<Record<string, number>>;
    /** Báo cáo trên phần dò. */
    readonly train: Report | null;
    /** Báo cáo trên phần kiểm lại; không bao giờ dùng để xếp hạng. */
    readonly check: Report | null;
    /** Lý do tổ hợp này không chạy được; khác với chạy được mà không có lệnh nào. */
    readonly failure: string | null;
}

/** Số giá trị trục đi qua, chưa dựng giá trị nào; `null` khi bước không dùng được. */
function countOf({ from, to, step }: Axis): number | null {
    if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
    if (from === to) return 1;
    // Bước quá nhỏ so với giá trị thì cộng vào không đổi gì, hoặc ra các giá trị trùng nhau.
    const smallest = 1e-9 * Math.max(Math.abs(from), Math.abs(to));
    if (!Number.isFinite(step) || step <= 0 || step < smallest) return null;
    // `(0.7 - 0.1) / 0.1` ra 5,999…: phần bù nhỏ giữ lại giá trị cuối.
    return Math.floor(Math.abs(to - from) / step + 1e-6) + 1;
}

/**
 * Giá trị thứ `i`: nhân chứ không cộng dồn, và bỏ sai số nhị phân (`0.30000000000000004`). Sai số
 * lớn theo đầu mút chứ không theo giá trị, nên làm tròn ở 15 chữ số của đầu mút: làm tròn theo
 * giá trị thì `-2 → 2` bước `0.01` còn sót `-0.0999999999999999`.
 */
function valueAt({ from, to, step }: Axis, i: number): number {
    const up = to >= from;
    const largest = Math.max(Math.abs(from), Math.abs(to), Number.MIN_VALUE);
    const decimals = Math.min(100, Math.max(0, 14 - Math.floor(Math.log10(largest))));
    // `+ 0` đổi `-0` thành `0`.
    const clean = Number((up ? from + i * step : from - i * step).toFixed(decimals)) + 0;
    return up ? Math.min(clean, to) : Math.max(clean, to);
}

/** Mọi tổ hợp của các trục. Đếm trước khi dựng, để gõ nhầm một bước không làm treo trình duyệt. */
export function gridOf(
    axes: readonly Axis[],
    max: number,
): { cells: readonly Readonly<Record<string, number>>[] } | { problem: GridProblem } {
    if (axes.length === 0) return { problem: 'NO_AXES' };
    if (new Set(axes.map((axis) => axis.name)).size < axes.length)
        return { problem: 'AXIS_REPEATED' };
    let total = 1;
    for (const axis of axes) {
        const count = countOf(axis);
        if (count === null) return { problem: 'STEP_INVALID' };
        total *= count;
    }
    if (total > max) return { problem: 'TOO_MANY_COMBINATIONS' };

    let cells: Record<string, number>[] = [{}];
    for (const axis of axes) {
        const values = Array.from({ length: countOf(axis)! }, (_, i) => valueAt(axis, i));
        cells = cells.flatMap((cell) => values.map((value) => ({ ...cell, [axis.name]: value })));
    }
    return { cells };
}

/**
 * Nến đầu tiên của phần kiểm lại: dò trên `from`…`splitIndex − 1` (70%), kiểm lại trên
 * `splitIndex`…`to`.
 */
export function splitIndex(from: number, to: number): number {
    return from + Math.floor(((to - from + 1) * 7) / 10);
}

/** Xếp theo lãi sau phí của phần dò. Phần kiểm lại không được góp gì vào thứ hạng. */
export function rankCells(cells: readonly Cell[]): readonly Cell[] {
    const enough: Cell[] = [];
    const few: Cell[] = [];
    const failed: Cell[] = [];
    for (const cell of cells) {
        // Một `NaN` lọt vào phép so sánh thì cả bảng đứng yên, không riêng dòng ấy.
        if (!Number.isFinite(cell.train?.totalReturn)) failed.push(cell);
        else (cell.train!.trades < LIMITS.fewTrades ? few : enough).push(cell);
    }
    const best = (a: Cell, b: Cell) => b.train!.totalReturn - a.train!.totalReturn;
    return [...enough.sort(best), ...few.sort(best), ...failed];
}
