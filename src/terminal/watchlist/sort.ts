// Chép nguyên từ broker_intelligence `frontend/src/watchlist/sort.ts` ở commit `750b1eb`.
/** A watchlist's sort: by one column, one way. Null is the reader's own order. */
export interface WatchlistSort {
    readonly column: string;
    readonly dir: 'asc' | 'desc';
}

/** What a click on a column's header turns the sort into: up, down, then off. */
export function nextSort(current: WatchlistSort | null, column: string): WatchlistSort | null {
    if (current?.column !== column) return { column, dir: 'asc' };
    return current.dir === 'asc' ? { column, dir: 'desc' } : null;
}

/**
 * The symbols in sorted order. A missing value goes last whichever way the
 * sort runs: "no data" is not the biggest or the smallest move of the day.
 */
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
