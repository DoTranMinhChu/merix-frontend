import { SYMBOL_PATTERN } from '../workspace/watchlists';

/**
 * `.txt` là mỗi dòng một mã, dạng AmiBroker đọc được. `.csv` có thêm các cột đang hiện. Cả hai nhập
 * lại được vì mã là trường đầu của dòng.
 */

export function exportTxt(symbols: readonly string[]): string {
    return symbols.map((symbol) => `${symbol}\n`).join('');
}

/**
 * Số viết dạng "1656.09" ở mọi ngôn ngữ, `null` là ô trống, chữ có thể thành công thức ("=…") được
 * giữ là chữ.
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
 * Theo thứ tự trong tệp. Mã sai dạng bị bỏ qua và báo lại chứ không từ chối cả tệp; dòng tiêu đề
 * cũng bị bỏ nhưng không báo.
 */
export function parseWatchlist(text: string): {
    readonly symbols: readonly string[];
    readonly skipped: readonly string[];
} {
    // `Set` vì tệp có thể có hàng nghìn dòng: dò mảng ở mỗi dòng làm treo tab.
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

export const MAX_IMPORT_BYTES = 1_000_000;

/**
 * Số mã đầu tiên của tệp được hỏi giá; phần sau bị bỏ, kẻo tệp toàn mã lạ thành hàng nghìn lượt
 * gọi.
 */
export const MAX_IMPORT_SYMBOLS = 2000;

/** Vài mục đầu, rồi dấu ba chấm. */
export function shortList(items: readonly string[], shown = 5): string {
    return items.slice(0, shown).join(', ') + (items.length > shown ? '…' : '');
}

/** Theo tên tệp, hay `fallback` khi tên trống. */
export function importListName(fileName: string, fallback: string): string {
    const base = fileName.replace(/\.[^.]*$/u, '').trim();
    return (base === '' ? fallback : base).slice(0, 40);
}

/** Thiếu dấu UTF-8 ở đầu thì Excel đọc sai chữ có dấu. */
export const downloadCsv = (name: string, csv: string): void =>
    download(name, `\uFEFF${csv}`, 'text/csv;charset=utf-8');

export function download(name: string, text: string, type: string): void {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = globalThis.document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    // Huỷ ngay thì vài bản Firefox, Safari huỷ luôn lượt tải: đợi sang lượt kế.
    setTimeout(() => URL.revokeObjectURL(url), 0);
}
