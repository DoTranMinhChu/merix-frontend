import type { FormulaOutput } from '@merix/formula';

export interface ScanHit {
    /** Nến thoả. Với nến gộp, `time` của nó là phiên đầu nhóm, còn giá đóng cửa là của phiên cuối. */
    readonly index: number;
    /** Giá trị mỗi cột tại nến đó, theo thứ tự cột. */
    readonly values: readonly (number | null)[];
}

/**
 * Dòng của một mã trong bảng lọc: nến gần nhất thoả `filter()` trong `within` nến cuối. Công thức
 * chỉ có `column()` thì liệt kê mọi mã ở nến cuối; không có cả hai thì không có dòng nào.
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

/** Mã không có phiên nào trong ngần này phiên gần nhất của thị trường thì bị bỏ khỏi bảng lọc. */
const RECENT_SESSIONS = 5;

/**
 * Mã đã lâu không giao dịch: "nến cuối" của nó là chuyện cũ, không phải đang thoả điều kiện.
 *
 * Ngày dạng `YYYY-MM-DD`; `marketSessions` tăng dần, không lặp. `lastSession` là phiên ngày cuối
 * của mã, không phải `time` của nến gộp: nến tháng mang ngày đầu tháng nên mã nào cũng thành cũ.
 */
export function isQuiet(lastSession: string, marketSessions: readonly string[]): boolean {
    const oldest = marketSessions.slice(-RECENT_SESSIONS)[0];
    return oldest !== undefined && lastSession < oldest;
}
