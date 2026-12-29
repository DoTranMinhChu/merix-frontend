// Chép từ broker_intelligence `frontend/src/ide/highlight.ts` (`750b1eb`); đã thêm `LITERAL` và
// `blankLiterals` cho định dạng, chữ ký và gợi ý dùng chung.
import { tokenize, TokenKind } from '@merix/formula';

export interface HighlightSpan {
    readonly text: string;
    readonly className: string;
}

const CLASS_FOR: Record<string, string> = {
    [TokenKind.Number]: 'tok-number',
    [TokenKind.String]: 'tok-string',
    [TokenKind.Boolean]: 'tok-boolean',
    [TokenKind.Identifier]: 'tok-identifier',
    [TokenKind.Keyword]: 'tok-keyword',
    [TokenKind.Operator]: 'tok-operator',
    [TokenKind.Punctuation]: 'tok-punct',
    [TokenKind.Version]: 'tok-version',
};

/** Giữa hai token chỉ có khoảng trắng và chú thích. */
const COMMENT = /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*/g;

/** Chú thích và chuỗi, kể cả cái chưa đóng: phần mã nguồn không phải cú pháp. */
export const LITERAL = /\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\n]*|"(?:\\[\s\S]|[^"\\\n])*\\?"?/g;

/** Thay chú thích và chuỗi bằng khoảng trắng; độ dài và chỗ xuống dòng giữ nguyên. */
export function blankLiterals(source: string): string {
    return source.replace(LITERAL, (text) => text.replace(/[^\n]/g, ' '));
}

/**
 * Tô màu theo bộ tách từ của chính ngôn ngữ. Mỗi ký tự nằm trong đúng một đoạn, theo thứ tự, nên
 * lớp tô khớp từng ký tự với `textarea` bên dưới.
 */
export function highlight(source: string): HighlightSpan[] {
    const spans: HighlightSpan[] = [];
    const push = (text: string, className: string): void => {
        if (text !== '') spans.push({ text, className });
    };

    const gap = (text: string): void => {
        let cursor = 0;
        for (const match of text.matchAll(COMMENT)) {
            push(text.slice(cursor, match.index), 'tok-plain');
            push(match[0], 'tok-comment');
            cursor = match.index + match[0].length;
        }
        push(text.slice(cursor), 'tok-plain');
    };

    let cursor = 0;
    for (const token of tokenize(source).tokens) {
        if (token.kind === TokenKind.EndOfFile || token.kind === TokenKind.Newline) continue;
        if (token.start > cursor) gap(source.slice(cursor, token.start));
        push(source.slice(token.start, token.end), CLASS_FOR[token.kind] ?? 'tok-plain');
        cursor = Math.max(cursor, token.end);
    }
    if (source.length > cursor) gap(source.slice(cursor));

    return spans;
}
