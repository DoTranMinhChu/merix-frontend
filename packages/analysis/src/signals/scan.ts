import type { FormulaOutput } from '@merix/formula';

export interface ScanHit {
    readonly index: number;
    /** Theo thứ tự cột. */
    readonly values: readonly (number | null)[];
}

/**
 * Nến gần nhất thoả `filter()` trong `within` nến cuối. Chỉ có `column()` thì luôn là nến cuối;
 * không có cả hai thì `null`.
 */
export function scanHit(
    output: Pick<FormulaOutput, 'filter' | 'columns'>,
    length: number,
    within: number,
): ScanHit | null {
    const { filter, columns } = output;
    if (filter === null && columns.length === 0) return null;
    const oldest = filter === null ? length - 1 : length - within;
    for (let index = length - 1; index >= Math.max(0, oldest); index -= 1)
        if (filter === null || filter[index] === true)
            return { index, values: columns.map((column) => column.values[index] ?? null) };
    return null;
}

const RECENT_SESSIONS = 5;

/**
 * Ngày dạng `YYYY-MM-DD`; `marketSessions` tăng dần, không lặp. `lastSession` là phiên ngày cuối
 * của mã, không phải `time` của nến gộp: nến tháng mang ngày đầu tháng nên mã nào cũng thành cũ.
 */
export function isQuiet(lastSession: string, marketSessions: readonly string[]): boolean {
    const oldest = marketSessions.slice(-RECENT_SESSIONS)[0];
    return oldest !== undefined && lastSession < oldest;
}
