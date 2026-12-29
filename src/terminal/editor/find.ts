// Chép từ broker_intelligence `frontend/src/ide/find.ts` (`750b1eb`); đã sửa: đổi chữ thường không
// làm lệch vị trí.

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

function isWordChar(char: string | undefined): boolean {
    return char !== undefined && /[A-Za-z0-9_]/u.test(char);
}

/** Chữ thường nhưng giữ độ dài: `İ` thường hoá thành hai đơn vị và làm lệch mọi vị trí sau nó. */
function lower(text: string): string {
    return text.replace(/./gu, (char) => {
        const low = char.toLowerCase();
        return low.length === char.length ? low : char;
    });
}

export function findAll(source: string, needle: string, options: FindOptions): readonly Match[] {
    // Chuỗi rỗng khớp mọi chỗ, tô hết thì chẳng thấy gì.
    if (needle === '') return [];

    const haystack = options.caseSensitive === true ? source : lower(source);
    const target = options.caseSensitive === true ? needle : lower(needle);

    const matches: Match[] = [];
    let from = 0;

    for (;;) {
        const start = haystack.indexOf(target, from);
        if (start === -1) break;

        const end = start + target.length;
        from = start + 1;

        if (options.wholeWord === true) {
            if (isWordChar(source[start - 1]) || isWordChar(source[end])) continue;
        }

        matches.push({ start, end });
    }

    return matches;
}

export function replaceOne(source: string, match: Match, replacement: string): string {
    return source.slice(0, match.start) + replacement + source.slice(match.end);
}

/** Thay từ cuối lên, để vị trí còn đúng và thay `a` bằng `aa` vẫn dừng. */
export function replaceAll(
    source: string,
    needle: string,
    replacement: string,
    options: FindOptions,
): string {
    const matches = findAll(source, needle, options);
    let result = source;
    for (let index = matches.length - 1; index >= 0; index -= 1) {
        result = replaceOne(result, matches[index]!, replacement);
    }
    return result;
}
