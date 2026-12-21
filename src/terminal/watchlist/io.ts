// Dựa trên broker_intelligence `frontend/src/watchlist/io.ts` (`750b1eb`); đã sửa: `parseWatchlist` chỉ kiểm dạng mã (MERIX không có danh mục mã ở trình duyệt).

/** Dạng mã hợp lệ, trùng `SYMBOL_PATTERN` của terminal (PF2). */
const SYMBOL_PATTERN = /^[A-Z0-9._-]{1,20}$/u;
/**
 * Watchlists as files.
 *
 * `.txt` is one ticker per line, the format AmiBroker reads and writes, so a
 * list moves between the two without a converter. `.csv` carries the columns
 * the reader sees, as values, for a spreadsheet. Either comes back in: the ticker is the
 * first field of each line.
 */

export function exportTxt(symbols: readonly string[]): string {
    return symbols.map((symbol) => `${symbol}\n`).join('');
}

/**
 * One cell: a number as a spreadsheet reads one ("1656.09" in any interface
 * language), none as a blank, and text that would start a formula ("=…")
 * kept as text.
 */
function csvField(value: string | number | null): string {
    if (value === null) return '';
    if (typeof value === 'number') return String(value);
    const text = /^[=+\-@\t\r]/u.test(value) ? `'${value}` : value;
    return /[",\n\r]/u.test(text) ? `"${text.replace(/"/gu, '""')}"` : text;
}

export function exportCsv(
    symbols: readonly string[],
    header: readonly string[],
    row: (symbol: string) => readonly (string | number | null)[],
): string {
    return [header, ...symbols.map(row)]
        .map((fields) => `${fields.map(csvField).join(',')}\n`)
        .join('');
}

/**
 * The tickers a file names, in its order.
 *
 * Malformed tickers are skipped and reported rather than refusing the file: a
 * list exported from a desk that carries more instruments still brings over
 * every well-formed ticker. A header line ("Symbol") is just an unknown
 * ticker that is not reported.
 */
export function parseWatchlist(text: string): {
    readonly symbols: readonly string[];
    readonly skipped: readonly string[];
} {
    // Sets: a whole exchange's list is thousands of lines, and a scan of an
    // array per line made a large file freeze the tab.
    const symbols = new Set<string>();
    const skipped = new Set<string>();
    for (const line of text.split(/\r?\n/u)) {
        const ticker = (line.split(/[,;\t]/u)[0] ?? '').replace(/"/gu, '').trim().toUpperCase();
        if (ticker === '' || ticker === 'SYMBOL' || ticker === 'M\u00c3') continue;
        if (SYMBOL_PATTERN.test(ticker)) symbols.add(ticker);
        else skipped.add(ticker);
    }
    return { symbols: [...symbols], skipped: [...skipped] };
}

/** The biggest file an import reads: far past any exchange's whole list. */
export const MAX_IMPORT_BYTES = 1_000_000;

/** A few of `items` for a toast, then an ellipsis: never the whole list. */
export function shortList(items: readonly string[], shown = 5): string {
    return items.slice(0, shown).join(', ') + (items.length > shown ? '…' : '');
}

/** The list a file becomes: named after it, or `fallback` when its name is blank. */
export function importListName(fileName: string, fallback: string): string {
    const base = fileName.replace(/\.[^.]*$/u, '').trim();
    return (base === '' ? fallback : base).slice(0, 40);
}

/** Hand the reader a file, the way the CSV export of the chart does. */
export function download(name: string, text: string, type: string): void {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = globalThis.document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    URL.revokeObjectURL(url);
}
