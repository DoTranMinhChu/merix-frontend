import { describe, expect, it } from 'vitest';
import { compile, run } from '../src/index.js';
import { DIAGNOSTIC_CODES } from '../src/diagnostics.js';

const HEADER = 'indicator("T")\n';

function bars(length: number): Record<string, number[]> {
    return {
        open: Array.from({ length }, (_value, i) => 100 + i),
        high: Array.from({ length }, (_value, i) => 101 + i),
        low: Array.from({ length }, (_value, i) => 99 + i),
        close: Array.from({ length }, (_value, i) => 100 + i),
        volume: Array.from({ length }, () => 1_000),
        barIndex: Array.from({ length }, (_value, i) => i),
        time: Array.from({ length }, (_value, i) => 1_700_000_000_000 + i * 86_400_000),
    };
}

function codes(source: string): string[] {
    return compile(HEADER + source).diagnostics.map((item) => item.code);
}

function values(source: string, length = 6): readonly (number | null)[] {
    const compiled = compile(HEADER + source);
    const errors = compiled.diagnostics.filter((item) => item.severity === 'error');
    expect(
        errors.map((item) => item.message),
        'unexpected errors',
    ).toEqual([]);

    const outcome = run(compiled.program!, { bars: bars(length) });
    const fatal = outcome.diagnostics.filter((item) => item.severity === 'error');
    expect(
        fatal.map((item) => item.message),
        'unexpected runtime errors',
    ).toEqual([]);
    return outcome.plots[0]?.values ?? [];
}

/**
 * Functions an author writes inside their own formula.
 *
 * The language could already call into an imported indicator, which is a
 * different thing: that crosses a permission boundary and a version pin. This
 * is the ordinary case — the same three lines used four times in one formula,
 * named once.
 *
 * They are inlined at every call site rather than given a call frame. The IR
 * has eleven opcodes, no call stack, and a budget metered per step; keeping
 * all three true is worth more than the instructions a frame would save, and
 * it is only possible because recursion is refused outright.
 */
describe('user-defined functions', () => {
    describe('the single-expression form', () => {
        it('computes what the body says', () => {
            expect(values('fn double(x) = x * 2\nplot(double(close))')).toEqual([
                200, 202, 204, 206, 208, 210,
            ]);
        });

        it('takes more than one parameter', () => {
            expect(values('fn mid(a, b) = (a + b) / 2\nplot(mid(high, low))')).toEqual([
                100, 101, 102, 103, 104, 105,
            ]);
        });

        it('takes none at all', () => {
            expect(values('fn hl2() = (high + low) / 2\nplot(hl2())')).toEqual([
                100, 101, 102, 103, 104, 105,
            ]);
        });

        it('may call a built-in', () => {
            const result = values('fn avg(src, n) = sma(src, n)\nplot(avg(close, 2))');
            expect(result[0]).toBeNull();
            expect(result[1]).toBeCloseTo(100.5, 9);
        });

        it('may call another function defined before it', () => {
            expect(
                values('fn double(x) = x * 2\nfn quad(x) = double(double(x))\nplot(quad(close))'),
            ).toEqual([400, 404, 408, 412, 416, 420]);
        });

        it('is called twice with different arguments, independently', () => {
            expect(values('fn double(x) = x * 2\nplot(double(close) - double(low))')).toEqual([
                2, 2, 2, 2, 2, 2,
            ]);
        });
    });

    describe('the block form', () => {
        it('takes locals and returns its last expression', () => {
            expect(
                values(`fn band(src, n) {
  basis = sma(src, n)
  basis + 1
}
plot(band(close, 2))`)[1],
            ).toBeCloseTo(101.5, 9);
        });

        it('keeps its locals to itself', () => {
            // A helper that leaked its working into the formula would make two
            // calls to it interfere, which is the bug this rule exists to stop.
            expect(
                codes(`fn helper(x) {
  scratch = x * 2
  scratch
}
plot(helper(close) + scratch)`),
            ).toContain(DIAGNOSTIC_CODES.unknownIdentifier);
        });

        it('sees the names declared before it', () => {
            expect(
                values('factor = 3\nfn scaled(x) {\n  x * factor\n}\nplot(scaled(close))'),
            ).toEqual([300, 303, 306, 309, 312, 315]);
        });

        it('lets a parameter shadow an outer name, inside the body only', () => {
            expect(
                values('factor = 3\nfn scaled(factor) = factor * 2\nplot(scaled(close) + factor)'),
            ).toEqual([203, 205, 207, 209, 211, 213]);
        });
    });

    describe('what it refuses', () => {
        it('refuses a call with the wrong number of arguments', () => {
            expect(codes('fn double(x) = x * 2\nplot(double(close, 3))')).toContain(
                DIAGNOSTIC_CODES.wrongArgumentCount,
            );
        });

        it('refuses a function that calls itself', () => {
            // There are no loops in this language and no call stack in the runtime.
            // Recursion would be the one way to write something that does not
            // finish, which is the whole reason both of those are true.
            expect(codes('fn loop(x) = loop(x)\nplot(close)')).toContain(
                DIAGNOSTIC_CODES.recursion,
            );
        });

        it('refuses two functions that call each other', () => {
            // `b` is unknown where `a` is written, which is the honest complaint:
            // the pair cannot be declared in an order where both see each other.
            expect(codes('fn a(x) = b(x)\nfn b(x) = a(x)\nplot(close)')).toContain(
                DIAGNOSTIC_CODES.unknownFunction,
            );
        });

        it('refuses a second definition of the same name', () => {
            expect(codes('fn f(x) = x\nfn f(x) = x + 1\nplot(f(close))')).toContain(
                DIAGNOSTIC_CODES.duplicateDeclaration,
            );
        });

        it('refuses a name a built-in already has', () => {
            // A formula where `sma` means something other than `sma` is a formula
            // nobody else on the desk can read.
            expect(codes('fn sma(x) = x\nplot(close)')).toContain(
                DIAGNOSTIC_CODES.duplicateDeclaration,
            );
        });

        it('refuses two parameters with one name', () => {
            expect(codes('fn f(x, x) = x\nplot(f(close, close))')).toContain(
                DIAGNOSTIC_CODES.duplicateDeclaration,
            );
        });

        it('refuses a plot inside a function', () => {
            // The output belongs to the formula. A helper that drew would make the
            // number of plots depend on how many times it happened to be called.
            expect(codes('fn f(x) {\n  plot(x)\n  x\n}\nplot(f(close))')).toContain(
                DIAGNOSTIC_CODES.unexpectedToken,
            );
        });

        it('refuses an input inside a function', () => {
            expect(codes('fn f(x) {\n  input n = int(3)\n  x\n}\nplot(f(close))')).toContain(
                DIAGNOSTIC_CODES.unexpectedToken,
            );
        });

        it('refuses a call before the definition', () => {
            // Top to bottom, like every other name in this language.
            expect(codes('plot(later(close))\nfn later(x) = x')).toContain(
                DIAGNOSTIC_CODES.unknownFunction,
            );
        });

        it('refuses a block whose last statement is not a value', () => {
            expect(codes('fn f(x) {\n  y = x\n}\nplot(f(close))')).toContain(
                DIAGNOSTIC_CODES.typeMismatch,
            );
        });

        it('refuses a function used as a value', () => {
            expect(codes('fn f(x) = x\nplot(f)')).toContain(DIAGNOSTIC_CODES.typeMismatch);
        });

        it('stops inlining before it runs away', () => {
            // Each call substitutes a body. Deeply nested helpers multiply, and a
            // formula that compiled for a minute would be a denial of service
            // written in four lines.
            let source = 'fn f0(x) = x * 2\n';
            for (let level = 1; level <= 24; level += 1) {
                source += `fn f${level}(x) = f${level - 1}(x) + f${level - 1}(x)\n`;
            }
            source += 'plot(f24(close))';

            expect(codes(source)).toContain(DIAGNOSTIC_CODES.nestingTooDeep);
        });
    });

    describe("the editor's view", () => {
        it('lists a declared function for completion', () => {
            const compiled = compile(HEADER + 'fn myHelper(x) = x * 2\nplot(myHelper(close))');
            expect(compiled.functions.map((entry) => entry.name)).toContain('myHelper');
        });

        it('says how many parameters it takes', () => {
            const compiled = compile(HEADER + 'fn mid(a, b) = (a + b) / 2\nplot(mid(high, low))');
            expect(compiled.functions.find((entry) => entry.name === 'mid')?.parameters).toEqual([
                'a',
                'b',
            ]);
        });
    });
});
