// Chép từ broker_intelligence `frontend/src/ide/find.ts` (`750b1eb`); đã sửa: các kết quả không
// chồng nhau, dấu dựng sẵn và dấu rời khớp nhau, ranh giới từ hiểu chữ tiếng Việt.

/** Tìm chữ thuần, không biểu thức chính quy: một dấu `.` lạc chỗ đủ phá cả công thức. */
export interface FindOptions {
    readonly caseSensitive?: boolean;
    /** `close` không khớp bên trong `closeEnough`. */
    readonly wholeWord?: boolean;
}

export interface Match {
    readonly start: number;
    readonly end: number;
}

const WORD_BEFORE = /[\p{L}\p{M}\p{N}_]$/u;
const WORD_AFTER = /^[\p{L}\p{M}\p{N}_]/u;

/** Một chữ cùng các dấu rời theo sau nó. */
const CLUSTER = /\P{M}\p{M}*|\p{M}+/gu;

/**
 * Chữ đã chuẩn hoá NFD để so khớp, kèm chỗ của từng ranh giới chữ trong bản gốc. Chuẩn hoá theo cả
 * cụm để thứ tự dấu giống nhau dù gõ dấu liền hay rời.
 */
function fold(
    text: string,
    caseSensitive: boolean,
): { folded: string; original: Map<number, number> } {
    let folded = '';
    const original = new Map<number, number>();
    for (const cluster of text.matchAll(CLUSTER)) {
        original.set(folded.length, cluster.index);
        const normal = cluster[0].normalize('NFD');
        folded += caseSensitive ? normal : normal.toLowerCase();
    }
    original.set(folded.length, text.length);
    return { folded, original };
}

/** Các chỗ khớp, từ trái sang phải, không chồng nhau; vị trí tính trên chữ gốc. */
export function findAll(source: string, needle: string, options: FindOptions): readonly Match[] {
    // Chuỗi rỗng khớp mọi chỗ, tô hết thì chẳng thấy gì.
    if (needle === '') return [];

    const caseSensitive = options.caseSensitive === true;
    const { folded, original } = fold(source, caseSensitive);
    const target = fold(needle, caseSensitive).folded;

    const matches: Match[] = [];
    let from = 0;

    for (;;) {
        const at = folded.indexOf(target, from);
        if (at === -1) break;
        from = at + 1;

        // Khớp nửa chừng một chữ có dấu (`a` trong `á`) thì bỏ: thay nó sẽ để rơi lại dấu.
        const start = original.get(at);
        const end = original.get(at + target.length);
        if (start === undefined || end === undefined) continue;

        if (
            options.wholeWord === true &&
            (WORD_BEFORE.test(source.slice(Math.max(0, start - 2), start)) ||
                WORD_AFTER.test(source.slice(end, end + 2)))
        ) {
            continue;
        }

        matches.push({ start, end });
        from = at + target.length;
    }

    return matches;
}

export function replaceOne(source: string, match: Match, replacement: string): string {
    return source.slice(0, match.start) + replacement + source.slice(match.end);
}

/** Thay mọi chỗ khớp trong một lượt; chữ thay được chép nguyên văn. */
export function replaceAll(
    source: string,
    needle: string,
    replacement: string,
    options: FindOptions,
): string {
    let result = '';
    let copied = 0;
    for (const match of findAll(source, needle, options)) {
        result += source.slice(copied, match.start) + replacement;
        copied = match.end;
    }
    return result + source.slice(copied);
}
