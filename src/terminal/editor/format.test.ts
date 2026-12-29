// Chép từ broker_intelligence `frontend/test/editor-tools.test.ts` (`750b1eb`); ca thêm ở cuối là của MERIX.
import { describe, expect, it } from 'vitest';
import { compile, tokenize } from '@merix/formula';
import { BUILTINS } from '../indicators/registry';
import { formatSource } from './format';
import { STARTER } from './starter';

describe('formatting', () => {
    it('puts one space around a binary operator', () => {
        expect(formatSource('x=close+1')).toBe('x = close + 1');
    });

    it('puts one space after a comma and none before', () => {
        expect(formatSource('plot(sma(close ,20))')).toBe('plot(sma(close, 20))');
    });

    it('leaves a string alone', () => {
        expect(formatSource('plot(close, title = "a,b+c")')).toBe('plot(close, title = "a,b+c")');
    });

    it('leaves a comment alone', () => {
        expect(formatSource('x = 1 // a,b+c')).toBe('x = 1 // a,b+c');
    });

    it('indents a block body', () => {
        expect(formatSource('if close > 1 {\nplot(close)\n}')).toBe(
            'if close > 1 {\n  plot(close)\n}',
        );
    });

    it('strips trailing whitespace', () => {
        expect(formatSource('x = 1   \ny = 2')).toBe('x = 1\ny = 2');
    });

    it('leaves already-formatted source untouched', () => {
        const formatted = 'x = close + 1\nplot(sma(close, 20))';
        expect(formatSource(formatted)).toBe(formatted);
    });

    it('does not choke on an unfinished line', () => {
        expect(() => formatSource('plot(sma(close,')).not.toThrow();
    });

    it('leaves block comments alone, braces and all', () => {
        const source = '/* a+b {\n   c-d */\nx = 1';
        expect(formatSource(source)).toBe(source);
    });

    it('is not confused by an escaped quote or a brace in a string', () => {
        const source = 'x = "a\\"+{"\ny = 1';
        expect(formatSource(source)).toBe(source);
    });

    it('keeps a unary minus against its number', () => {
        expect(formatSource('x=-1\ny = close*(- 2)\nz = sma(close,-3)-4\nif x<-1 or - x>0 {')).toBe(
            'x = -1\ny = close * (-2)\nz = sma(close, -3) - 4\nif x < -1 or -x > 0 {',
        );
    });

    it('separates a trailing comment from the code', () => {
        expect(formatSource('x=1//a+b  ')).toBe('x = 1 //a+b');
    });
});

const shape = (source: string) => tokenize(source).tokens.map((token) => [token.kind, token.value]);

describe('formatting the built-in formulas', () => {
    const sources = [...BUILTINS.map((def) => def.source).filter((s) => s !== null), STARTER];

    it('formatting keeps the token stream', () => {
        expect(sources.length).toBeGreaterThan(29);
        for (const source of sources) {
            const formatted = formatSource(source);
            expect(shape(formatted), source).toEqual(shape(source));
            expect(formatSource(formatted), source).toBe(formatted);
        }
    });

    it('starts a new draft with a formula that compiles', () => {
        expect(compile(STARTER).diagnostics).toEqual([]);
        expect(STARTER).toContain('indicator("My indicator"');
    });
});
