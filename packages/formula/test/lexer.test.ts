import { describe, expect, it } from 'vitest';
import { tokenize, TokenKind, type Token } from '../src/lexer.js';
import { DIAGNOSTIC_CODES } from '../src/diagnostics.js';

function kinds(source: string): TokenKind[] {
    return tokenize(source)
        .tokens.filter((token) => token.kind !== TokenKind.EndOfFile)
        .map((token) => token.kind);
}

function values(source: string): unknown[] {
    return tokenize(source)
        .tokens.filter((token) => token.kind !== TokenKind.EndOfFile)
        .map((token) => token.value);
}

function only(source: string): Token {
    const tokens = tokenize(source).tokens.filter((t) => t.kind !== TokenKind.EndOfFile);
    if (tokens.length !== 1) throw new Error(`expected one token, got ${tokens.length}`);
    return tokens[0]!;
}

describe('numbers', () => {
    it('reads an integer', () => {
        expect(only('42').value).toBe(42);
    });

    it('reads a decimal', () => {
        expect(only('3.5').value).toBe(3.5);
    });

    it('reads a number with underscore separators, as the source may be read by humans', () => {
        expect(only('1_000_000').value).toBe(1_000_000);
    });

    it('does not swallow a trailing dot as part of the number', () => {
        expect(kinds('1.')).toContain(TokenKind.Number);
    });

    it('reports a number with two decimal points', () => {
        expect(tokenize('1.2.3').diagnostics[0]?.code).toBe(DIAGNOSTIC_CODES.invalidNumber);
    });
});

describe('version pins', () => {
    it('reads a three-part version after an at sign', () => {
        expect(values('@1.2.0')).toEqual(['1.2.0']);
    });

    it('gives it its own kind, so the parser never reassembles it from numbers and dots', () => {
        expect(kinds('@1.2.0')).toEqual([TokenKind.Version]);
    });

    it('accepts a major-only pin', () => {
        expect(values('@2')).toEqual(['2']);
    });

    it('keeps 1.10 distinct from 1.1, which numeric parsing would not', () => {
        expect(values('@1.10')).toEqual(['1.10']);
    });

    it('stops at the end of the version, leaving the rest of the line alone', () => {
        expect(values('ta@1.0 as t')).toEqual(['ta', '1.0', 'as', 't']);
    });

    it('leaves a bare at sign as punctuation, for the parser to complain about', () => {
        expect(kinds('@x')).toEqual([TokenKind.Punctuation, TokenKind.Identifier]);
    });

    it('does not read a version where no at sign introduced it', () => {
        expect(kinds('1.2')).toEqual([TokenKind.Number]);
    });
});

describe('strings', () => {
    it('reads a double-quoted string without its quotes', () => {
        expect(only('"hello"').value).toBe('hello');
    });

    it('reads an escaped quote', () => {
        expect(only('"a\\"b"').value).toBe('a"b');
    });

    it('reads an escaped backslash and newline', () => {
        expect(only('"a\\\\b\\nc"').value).toBe('a\\b\nc');
    });

    it('reports an unterminated string', () => {
        expect(tokenize('"never closed').diagnostics[0]?.code).toBe(
            DIAGNOSTIC_CODES.unterminatedString,
        );
    });

    it('does not let an unterminated string swallow the rest of the file', () => {
        const result = tokenize('x = "oops\ny = 1');
        expect(result.tokens.some((token) => token.value === 'y')).toBe(true);
    });
});

describe('identifiers and keywords', () => {
    it('reads an identifier', () => {
        expect(only('closePrice')).toMatchObject({
            kind: TokenKind.Identifier,
            value: 'closePrice',
        });
    });

    it('allows underscores and digits after the first character', () => {
        expect(only('ema_20').value).toBe('ema_20');
    });

    it('recognises keywords', () => {
        for (const word of ['indicator', 'input', 'import', 'extend', 'and', 'or', 'not']) {
            expect(only(word).kind, word).toBe(TokenKind.Keyword);
        }
    });

    it('treats plot as an ordinary identifier, so it can be a call', () => {
        expect(only('plot').kind).toBe(TokenKind.Identifier);
    });

    it('is case sensitive, because the language is', () => {
        expect(only('Indicator').kind).toBe(TokenKind.Identifier);
    });

    it('reads true and false as booleans', () => {
        expect(only('true').value).toBe(true);
        expect(only('false').value).toBe(false);
    });
});

describe('operators and punctuation', () => {
    it('reads the arithmetic operators', () => {
        expect(values('+ - * / %')).toEqual(['+', '-', '*', '/', '%']);
    });

    it('reads the comparisons, preferring the two-character forms', () => {
        expect(values('== != <= >= < >')).toEqual(['==', '!=', '<=', '>=', '<', '>']);
    });

    it('distinguishes assignment from equality', () => {
        expect(values('= ==')).toEqual(['=', '==']);
    });

    it('reads punctuation', () => {
        expect(values('( ) { } , . @ :')).toEqual(['(', ')', '{', '}', ',', '.', '@', ':']);
    });
});

describe('comments and layout', () => {
    it('skips a line comment', () => {
        expect(values('a // this is ignored\nb')).toEqual(['a', '\n', 'b']);
    });

    it('skips a block comment', () => {
        expect(values('a /* ignored */ b')).toEqual(['a', 'b']);
    });

    it('reports an unterminated block comment', () => {
        expect(tokenize('a /* never closed').diagnostics[0]?.code).toBe(
            DIAGNOSTIC_CODES.unterminatedComment,
        );
    });

    it('keeps newlines, because they separate statements', () => {
        expect(kinds('a\nb')).toEqual([
            TokenKind.Identifier,
            TokenKind.Newline,
            TokenKind.Identifier,
        ]);
    });

    it('collapses a run of blank lines into one separator', () => {
        expect(kinds('a\n\n\n\nb')).toEqual([
            TokenKind.Identifier,
            TokenKind.Newline,
            TokenKind.Identifier,
        ]);
    });

    it('ignores spaces and tabs', () => {
        expect(values('  a \t b  ')).toEqual(['a', 'b']);
    });

    it('treats a CRLF newline as one separator', () => {
        expect(kinds('a\r\nb')).toEqual([
            TokenKind.Identifier,
            TokenKind.Newline,
            TokenKind.Identifier,
        ]);
    });
});

describe('positions', () => {
    it('every token carries its span', () => {
        const token = only('  abc  ');
        expect(token.start).toBe(2);
        expect(token.end).toBe(5);
    });

    it('spans are usable to slice the source', () => {
        const source = 'alpha + beta';
        const [first] = tokenize(source).tokens;
        expect(source.slice(first!.start, first!.end)).toBe('alpha');
    });

    it('always ends with an end-of-file token', () => {
        const tokens = tokenize('a');
        expect(tokens.tokens.at(-1)?.kind).toBe(TokenKind.EndOfFile);
    });

    it('produces only an end-of-file token for empty source', () => {
        expect(tokenize('').tokens).toHaveLength(1);
    });
});

describe('error recovery', () => {
    it('reports an unexpected character without throwing', () => {
        const result = tokenize('a # b');
        expect(result.diagnostics[0]?.code).toBe(DIAGNOSTIC_CODES.unexpectedCharacter);
    });

    it('keeps lexing after an unexpected character, so an editor sees every problem', () => {
        const result = tokenize('a # b $ c');
        expect(result.diagnostics).toHaveLength(2);
        expect(result.tokens.filter((t) => t.kind === TokenKind.Identifier)).toHaveLength(3);
    });

    it('never throws, whatever it is given', () => {
        for (const source of ['\u0000', '\\', "'''", '@@@@', '\uD800']) {
            expect(() => tokenize(source), source).not.toThrow();
        }
    });
});
