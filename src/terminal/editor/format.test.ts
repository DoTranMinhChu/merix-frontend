// Chép từ broker_intelligence `frontend/test/editor-tools.test.ts` (`750b1eb`); ca thêm ở cuối là của MERIX.
import { describe, expect, it } from 'vitest';
import { compile, tokenize } from '@merix/formula';
import { BUILTINS } from '../indicators/registry';
import { formatSource } from './format';
import { STARTERS } from './starter';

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

    it('keeps the relative indent of continuation lines', () => {
        const source =
            'if close > 1 {\n      plot(close,\n           title="x",\n           color = "red"\n      )\n}';
        const formatted = formatSource(source);
        expect(formatted).toBe(
            'if close > 1 {\n  plot(close,\n       title = "x",\n       color = "red"\n  )\n}',
        );
        expect(formatSource(formatted)).toBe(formatted);
    });

    it('keeps a minus that continues a subtraction binary', () => {
        expect(formatSource('x = sma(close\n    -open, 3)')).toBe('x = sma(close\n    - open, 3)');
    });

    it('does not indent a comment that starts a continuation line', () => {
        const source = 'x = sma(close,\n// note\n    3)';
        expect(formatSource(source)).toBe(source);
    });

    it('never touches the inside of a string', () => {
        for (const source of ['x = "a\\\nb+c  {"\ny = 1', 'x = "  a,b  -1"', 'x = "a\rb+c"']) {
            expect(formatSource(source)).toBe(source);
        }
    });
});

const shape = (source: string) => tokenize(source).tokens.map((token) => [token.kind, token.value]);

describe('formatting random conditions', () => {
    // Ngẫu nhiên nhưng lần nào cũng như nhau.
    let state = 20_261_230;
    const random = (below: number) => {
        state = (state * 1_103_515_245 + 12_345) % 2 ** 31;
        return Math.floor((state / 2 ** 31) * below);
    };
    const pick = <T>(list: readonly T[]) => list[random(list.length)]!;
    const value = (depth: number): string[] =>
        depth === 0
            ? [pick(['close', 'open', 'n', '2', '0.5', 'close[1]', 'sma(close,3)'])]
            : pick([
                  () => ['-', ...value(depth - 1)],
                  () => ['(', ...value(depth - 1), ')'],
                  () => [...value(depth - 1), pick(['+', '-', '*', '/', '%']), ...value(depth - 1)],
              ])();
    const condition = (depth: number): string[] =>
        depth === 0
            ? pick([
                  () => [...value(1), pick(['>', '<', '>=', '<=', '==', '!=']), ...value(1)],
                  () => ['m', pick(['==', '!=']), '"a -b"'],
              ])()
            : pick([
                  () => ['not', ...condition(depth - 1)],
                  () => ['(', ...condition(depth - 1), ')'],
                  () => [...condition(depth - 1), pick(['and', 'or']), ...condition(depth - 1)],
              ])();
    /** Khoảng trắng bất kỳ, và chỉ bắt buộc giữa hai chữ. */
    const spaced = (tokens: readonly string[]) =>
        tokens.reduce((text, token) => {
            const glued = /\w$/u.test(text) && /^\w/u.test(token);
            return text + ' '.repeat(random(3) + (glued ? 1 : 0)) + token;
        });
    const meaning = (source: string) => {
        const { program, diagnostics } = compile(source);
        expect(diagnostics, source).toEqual([]);
        return JSON.stringify(program!.lowered, (key, part) => (key === 'span' ? null : part));
    };

    it('keeps what they mean, `not` included', () => {
        for (let round = 0; round < 2_000; round += 1) {
            const source = `indicator("X")\ninput n=float(3)\ninput m=text("a")\nplotShape(${spaced(condition(random(4)))})`;
            const formatted = formatSource(source);
            expect(meaning(formatted), source).toBe(meaning(source));
            expect(formatSource(formatted), source).toBe(formatted);
        }
    });
});

describe('formatting the built-in formulas', () => {
    const sources = [
        ...BUILTINS.map((def) => def.source).filter((s) => s !== null),
        ...Object.values(STARTERS),
    ];

    it('formatting keeps the token stream', () => {
        expect(sources.length).toBeGreaterThan(29);
        for (const source of sources) {
            const formatted = formatSource(source);
            expect(shape(formatted), source).toEqual(shape(source));
            expect(formatSource(formatted), source).toBe(formatted);
        }
    });

    it('starts a new draft with a formula that compiles, in the language of the page', () => {
        const names = Object.entries(STARTERS).map(([locale, source]) => {
            const { diagnostics, declaration, inputs } = compile(source);
            expect(diagnostics, locale).toEqual([]);
            return [locale, declaration?.name, inputs[0]?.title];
        });
        expect(names).toEqual([
            ['vi', 'Chỉ báo của tôi', 'Độ dài'],
            ['en', 'My indicator', 'Length'],
        ]);
    });
});
