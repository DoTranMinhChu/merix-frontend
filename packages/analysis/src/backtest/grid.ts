import type { Report } from './report.js';
import { LIMITS } from './rules.js';

/** Một tham số chạy từ `from` tới `to`; `from > to` là đếm lùi, `step` luôn dương. */
export interface Axis {
    readonly name: string;
    readonly from: number;
    readonly to: number;
    readonly step: number;
}

export type GridProblem = 'STEP_INVALID' | 'TOO_MANY_COMBINATIONS' | 'NO_AXES';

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

/** Giá trị thứ `i`: nhân chứ không cộng dồn, và bỏ sai số nhị phân (`0.30000000000000004`). */
function valueAt({ from, to, step }: Axis, i: number): number {
    const up = to >= from;
    const value = up ? from + i * step : from - i * step;
    if (Math.abs(value) < step * 1e-6) return 0;
    const clean = Number(value.toPrecision(15));
    return up ? Math.min(clean, to) : Math.max(clean, to);
}

/** Mọi tổ hợp của các trục. Đếm trước khi dựng, để gõ nhầm một bước không làm treo trình duyệt. */
export function gridOf(
    axes: readonly Axis[],
    max: number,
): { cells: readonly Readonly<Record<string, number>>[] } | { problem: GridProblem } {
    if (axes.length === 0) return { problem: 'NO_AXES' };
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

/** Đủ lệnh, rồi ít lệnh, rồi hỏng. */
function tier({ train }: Cell): number {
    if (train === null) return 2;
    return train.trades < LIMITS.fewTrades ? 1 : 0;
}

/** Xếp theo lãi sau phí của phần dò. Phần kiểm lại không được góp gì vào thứ hạng. */
export function rankCells(cells: readonly Cell[]): readonly Cell[] {
    return [...cells].sort(
        (a, b) => tier(a) - tier(b) || (b.train?.totalReturn ?? 0) - (a.train?.totalReturn ?? 0),
    );
}
