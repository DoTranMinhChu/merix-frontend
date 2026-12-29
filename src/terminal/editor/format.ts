// Chép từ broker_intelligence `frontend/src/ide/format.ts` (`750b1eb`); đã sửa: chú thích khối và
// chuỗi có `\"` được giữ nguyên, dấu trừ một ngôi dính với số.
import { LITERAL } from './highlight';

const TWO_CHAR = ['==', '!=', '<=', '>='];
const ONE_CHAR = new Set(['+', '-', '*', '/', '%', '<', '>', '=']);
const INDENT = '  ';

/** Dấu `-` đứng sau những thứ này là một ngôi. */
const UNARY_AFTER = /(?:^|[=([{,+\-*/%<>]|\b(?:and|or|not|if|else))$/u;

/** Ký tự vùng dùng riêng, đánh dấu chỗ của chuỗi và chú thích đã cất đi. */
const MARK = '\uE000';
const MARKED = /\uE000(\d+)\uE000/g;

function spaceCode(code: string): string {
    let out = '';
    let index = 0;

    while (index < code.length) {
        const char = code[index]!;
        const pair = code.slice(index, index + 2);

        if (TWO_CHAR.includes(pair)) {
            out = `${out.trimEnd()} ${pair} `;
            index += 2;
            continue;
        }

        if (char === '-' && UNARY_AFTER.test(out.trimEnd())) {
            const before = out.trimEnd();
            out = before === '' || /[([]$/u.test(before) ? `${before}-` : `${before} -`;
            index += 1;
            while (code[index] === ' ') index += 1;
            continue;
        }

        if (ONE_CHAR.has(char)) {
            out = `${out.trimEnd()} ${char} `;
        } else if (char === ',') {
            out = `${out.trimEnd()}, `;
        } else if (!(char === ' ' && out.endsWith(' '))) {
            out += char;
        }
        index += 1;
    }

    return out;
}

/**
 * Sắp gọn công thức mà không đổi nghĩa: khoảng cách quanh toán tử và dấu phẩy, lùi lề theo khối,
 * bỏ khoảng trắng cuối dòng. Định dạng hai lần bằng một lần.
 */
export function formatSource(source: string): string {
    if (source.includes(MARK)) return source;

    const kept: string[] = [];
    const masked = source.replace(LITERAL, (text) => {
        const lineComment = text.startsWith('//');
        kept.push(lineComment ? text.trimEnd() : text);
        const mark = `${MARK}${kept.length - 1}${MARK}`;
        return lineComment ? ` ${mark}` : mark;
    });

    const formatted: string[] = [];
    let depth = 0;

    for (const line of masked.split(/\r\n?|\n/u)) {
        const code = line.replace(/\s+/gu, ' ').trim();
        const closesFirst = code.startsWith('}');
        // Ngoặc đóng nằm ở mức của khối nó kết thúc.
        if (closesFirst) depth = Math.max(0, depth - 1);

        const spaced = spaceCode(code).trim();
        formatted.push(spaced === '' ? '' : INDENT.repeat(depth) + spaced);

        const opens = code.split('{').length - 1;
        const closes = code.split('}').length - 1;
        // Ngoặc đóng đầu dòng đã trừ ở trên, không đếm lại.
        depth = Math.max(0, depth + opens - closes + (closesFirst ? 1 : 0));
    }

    return formatted.join('\n').replace(MARKED, (_mark, index: string) => kept[Number(index)]!);
}
