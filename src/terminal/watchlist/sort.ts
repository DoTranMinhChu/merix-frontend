/** `null` là thứ tự của người dùng. */
export interface WatchlistSort {
    readonly column: string;
    readonly dir: 'asc' | 'desc';
}

/** Tăng, giảm, rồi tắt. */
export function nextSort(current: WatchlistSort | null, column: string): WatchlistSort | null {
    if (current?.column !== column) return { column, dir: 'asc' };
    return current.dir === 'asc' ? { column, dir: 'desc' } : null;
}

/** Giá trị thiếu luôn đứng cuối, dù sắp chiều nào. */
export function sortSymbols(
    symbols: readonly string[],
    sort: WatchlistSort | null,
    read: (symbol: string) => number | string | null,
): readonly string[] {
    if (sort === null) return symbols;
    const sign = sort.dir === 'asc' ? 1 : -1;
    return [...symbols].sort((a, b) => {
        const x = read(a);
        const y = read(b);
        if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
        const order =
            typeof x === 'number' && typeof y === 'number'
                ? x - y
                : String(x).localeCompare(String(y));
        return order * sign;
    });
}
