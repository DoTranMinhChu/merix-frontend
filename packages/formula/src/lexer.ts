import { DIAGNOSTIC_CODES, MAX_DIAGNOSTICS, diagnostic, type Diagnostic } from './diagnostics.js';

export const TokenKind = {
    Number: 'number',
    String: 'string',
    Boolean: 'boolean',
    Identifier: 'identifier',
    Version: 'version',
    Keyword: 'keyword',
    Operator: 'operator',
    Punctuation: 'punctuation',
    Newline: 'newline',
    EndOfFile: 'eof',
} as const;

export type TokenKind = (typeof TokenKind)[keyof typeof TokenKind];

export interface Token {
    readonly kind: TokenKind;
    readonly value: string | number | boolean;
    readonly start: number;
    readonly end: number;
}

export interface LexResult {
    readonly tokens: readonly Token[];
    readonly diagnostics: readonly Diagnostic[];
}

export const KEYWORDS: ReadonlySet<string> = new Set([
    'indicator',
    'strategy',
    'input',
    'import',
    'extend',
    'and',
    'or',
    'not',
    'if',
    'else',
    'fn',
]);

/** Phải thử trước toán tử một ký tự. */
const TWO_CHAR_OPERATORS = ['==', '!=', '<=', '>='];
const ONE_CHAR_OPERATORS = '+-*/%<>=';
const PUNCTUATION = '(){}[],.@:';

function isDigit(code: number): boolean {
    return code >= 48 && code <= 57;
}

function isIdentifierStart(code: number): boolean {
    return (code >= 97 && code <= 122) || (code >= 65 && code <= 90) || code === 95;
}

function isIdentifierPart(code: number): boolean {
    return isIdentifierStart(code) || isDigit(code);
}

/** Không ném lỗi và không dừng ở lỗi đầu tiên. */
export function tokenize(source: string): LexResult {
    const tokens: Token[] = [];
    const diagnostics: Diagnostic[] = [];
    let index = 0;

    const push = (kind: TokenKind, value: string | number | boolean, start: number): void => {
        tokens.push({ kind, value, start, end: index });
    };

    const report = (
        code: (typeof DIAGNOSTIC_CODES)[keyof typeof DIAGNOSTIC_CODES],
        start: number,
        name = '',
    ): void => {
        if (diagnostics.length >= MAX_DIAGNOSTICS) return;
        diagnostics.push(diagnostic(code, source, start, index, name));
    };

    while (index < source.length) {
        const start = index;
        const char = source[index]!;
        const code = source.charCodeAt(index);

        if (char === ' ' || char === '\t') {
            index += 1;
            continue;
        }

        // Nhiều dòng trống liền nhau chỉ là một dấu ngăn câu lệnh.
        if (char === '\n' || char === '\r') {
            while (index < source.length && (source[index] === '\n' || source[index] === '\r')) {
                index += 1;
            }
            const last = tokens.at(-1);
            if (last !== undefined && last.kind !== TokenKind.Newline) {
                push(TokenKind.Newline, '\n', start);
            }
            continue;
        }

        if (char === '/' && source[index + 1] === '/') {
            while (index < source.length && source[index] !== '\n') index += 1;
            continue;
        }

        if (char === '/' && source[index + 1] === '*') {
            index += 2;
            let closed = false;
            while (index < source.length) {
                if (source[index] === '*' && source[index + 1] === '/') {
                    index += 2;
                    closed = true;
                    break;
                }
                index += 1;
            }
            if (!closed) report(DIAGNOSTIC_CODES.unterminatedComment, start);
            continue;
        }

        // Phiên bản đọc thành chữ: 1.10 và 1.1 là hai phiên bản khác nhau.
        if (char === '@' && isDigit(source.charCodeAt(index + 1))) {
            index += 1;
            const digitsStart = index;
            while (index < source.length) {
                const next = source.charCodeAt(index);
                if (isDigit(next)) {
                    index += 1;
                    continue;
                }
                // Dấu chấm chỉ thuộc phiên bản khi có chữ số theo sau: `ta@1.` kết thúc ở `1`.
                if (source[index] === '.' && isDigit(source.charCodeAt(index + 1))) {
                    index += 1;
                    continue;
                }
                break;
            }
            push(TokenKind.Version, source.slice(digitsStart, index), start);
            continue;
        }

        if (isDigit(code)) {
            let seenDot = false;
            let invalid = false;
            let text = '';

            while (index < source.length) {
                const next = source[index]!;
                if (isDigit(source.charCodeAt(index))) {
                    text += next;
                    index += 1;
                    continue;
                }
                if (next === '_') {
                    index += 1;
                    continue;
                }
                if (next === '.') {
                    if (seenDot) {
                        invalid = true;
                        index += 1;
                        continue;
                    }
                    seenDot = true;
                    text += next;
                    index += 1;
                    continue;
                }
                break;
            }

            if (invalid) {
                report(DIAGNOSTIC_CODES.invalidNumber, start, source.slice(start, index));
                continue;
            }
            push(TokenKind.Number, Number(text), start);
            continue;
        }

        if (char === '"') {
            index += 1;
            let text = '';
            let closed = false;

            while (index < source.length) {
                const next = source[index]!;
                // Dừng ở cuối dòng, để một chuỗi quên đóng không nuốt cả phần còn lại.
                // `\` ở cuối dòng thì đi tiếp.
                if (next === '\n') break;
                if (next === '"') {
                    index += 1;
                    closed = true;
                    break;
                }
                if (next === '\\') {
                    const escaped = source[index + 1];
                    text +=
                        escaped === 'n'
                            ? '\n'
                            : escaped === 't'
                              ? '\t'
                              : escaped === undefined
                                ? ''
                                : escaped;
                    index += 2;
                    continue;
                }
                text += next;
                index += 1;
            }

            if (!closed) {
                report(DIAGNOSTIC_CODES.unterminatedString, start);
                continue;
            }
            push(TokenKind.String, text, start);
            continue;
        }

        if (isIdentifierStart(code)) {
            while (index < source.length && isIdentifierPart(source.charCodeAt(index))) index += 1;
            const text = source.slice(start, index);

            if (text === 'true' || text === 'false') {
                push(TokenKind.Boolean, text === 'true', start);
            } else if (KEYWORDS.has(text)) {
                push(TokenKind.Keyword, text, start);
            } else {
                push(TokenKind.Identifier, text, start);
            }
            continue;
        }

        const twoChar = source.slice(index, index + 2);
        if (TWO_CHAR_OPERATORS.includes(twoChar)) {
            index += 2;
            push(TokenKind.Operator, twoChar, start);
            continue;
        }

        if (ONE_CHAR_OPERATORS.includes(char)) {
            index += 1;
            push(TokenKind.Operator, char, start);
            continue;
        }

        if (PUNCTUATION.includes(char)) {
            index += 1;
            push(TokenKind.Punctuation, char, start);
            continue;
        }

        index += 1;
        report(DIAGNOSTIC_CODES.unexpectedCharacter, start, JSON.stringify(char));
    }

    tokens.push({ kind: TokenKind.EndOfFile, value: '', start: index, end: index });
    return { tokens, diagnostics };
}
