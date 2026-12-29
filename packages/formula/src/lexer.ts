import { DIAGNOSTIC_CODES, MAX_DIAGNOSTICS, diagnostic, type Diagnostic } from './diagnostics.js';

/**
 * Token kinds.
 *
 * A const object rather than an enum: the project compiles with
 * erasableSyntaxOnly, which forbids constructs that emit runtime code of their
 * own. The usage is identical and the type is narrower.
 */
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

/**
 * Words the grammar reserves.
 *
 * `plot`, `hline` and `plotShape` are deliberately absent: they are ordinary
 * calls into the built-in registry, so a future library can add its own
 * plotting helpers without the lexer needing to know about them.
 */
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

/** Two-character operators are matched before their one-character prefixes. */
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

/**
 * Source to tokens.
 *
 * Never throws and never stops at the first problem: an editor showing one
 * error at a time makes a broker fix a formula one round trip per mistake, so
 * lexing records a diagnostic, skips the offending character and carries on.
 */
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

        // Spaces and tabs carry no meaning.
        if (char === ' ' || char === '\t') {
            index += 1;
            continue;
        }

        // Newlines separate statements. A run of them is still one separator —
        // blank lines between statements are formatting, not structure.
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

        // A version pin: `@1.2.0`. Read whole, as text, because a version is a
        // sequence of numbers and not a number — 1.10 and 1.1 are different
        // versions, and anything that parses them numerically conflates them.
        if (char === '@' && isDigit(source.charCodeAt(index + 1))) {
            index += 1;
            const digitsStart = index;
            while (index < source.length) {
                const next = source.charCodeAt(index);
                if (isDigit(next)) {
                    index += 1;
                    continue;
                }
                // A dot belongs to the version only when another digit follows it,
                // so `ta@1.` ends the version rather than eating what comes next.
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
                // Underscores group digits for readability and carry no value.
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
                // A newline ends the attempt: letting an unterminated string run to the
                // end of the file turns one typo into a file-wide cascade of errors.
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
