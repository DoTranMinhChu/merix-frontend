import { describe, expect, it } from 'vitest';
import { compile, run } from '../src/index.js';
import { check } from '../src/checker.js';
import { DIAGNOSTIC_CODES } from '../src/diagnostics.js';
import { lower } from '../src/lower.js';
import { parse } from '../src/parser.js';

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

    /**
     * Tên trong thân hàm có nghĩa ở nơi hàm được viết, không phải ở nơi nó được gọi.
     *
     * Đổi tên một tham số vì vậy không được đổi kết quả. Mỗi cặp dưới đây chỉ khác
     * nhau ở tên một tham số của hàm gọi, và vế sau không trùng tên nào.
     */
    describe('where a name is looked up', () => {
        it('reads the name its author saw, not the parameter of whoever calls it', () => {
            const long = (body: string): readonly (number | null)[] => values(body, 30);
            const plotted = long(
                'len = 20\nfn ma(x) = sma(x, len)\nfn f(len) = ma(close)\nplot(f(3))',
            );
            expect(plotted).toEqual(long('plot(sma(close, 20))'));
            expect(plotted).not.toEqual(long('plot(sma(close, 3))'));
        });

        it.each([
            [
                'through several helpers with one parameter name between them',
                (p: string) => `k = 10
fn a(x) = x * k
fn b(x) = a(x) + k
fn c(${p}) = b(${p}) + ${p}
plot(c(1))`,
                21,
            ],
            [
                'when the caller shadows the name and uses it too',
                (p: string) => `k = 10
fn a(x) = x + k
fn b(${p}) {
  half = ${p} / 2
  a(half) + ${p}
}
plot(b(4))`,
                16,
            ],
            [
                'for a bar series',
                (p: string) => `fn last() = close * 1\nfn f(${p}) = last()\nplot(f(open + 50))`,
                100,
            ],
            [
                'for another helper',
                (p: string) => `fn one() = 1\nfn two() = one() + 1\nfn f(${p}) = two()\nplot(f(9))`,
                2,
            ],
            [
                'for a helper declared inside a block',
                (p: string) => `k = 10
input on = bool(true)
if on {
  j = 5
  fn a(x) = x + j + k
  fn b(${p}, j2) = a(${p})
  plot(b(1, 2))
}`,
                16,
            ],
        ])('does so %s', (_name, source, first) => {
            const plain = values(source('unique'));
            expect(plain[0]).toBe(first);
            for (const clash of ['k', 'j', 'x', 'close', 'one', 'half']) {
                const clashing = compile(HEADER + source(clash));
                // Tên trùng một hàm hay biến cùng phạm vi thì bước kiểm có quyền từ chối.
                if (clashing.program === null) continue;
                expect(values(source(clash)), clash).toEqual(plain);
            }
        });

        it('calls the import its author named, not a value the caller passed', () => {
            const imported = compile('indicator("I")\ninput src = source(close)\nplot(src * 2)');
            const imports = new Map([
                ['m', { lowered: imported.program!.lowered, inputs: imported.inputs }],
            ]);
            const outcome = run(
                compile(
                    `${HEADER}import a@1.0.0 as m
fn twice(x) = m(x)
fn whole(x) = abs(x)
fn f(m) = twice(close)
fn g(abs) = whole(close)
plot(f(3))
plot(g(m))`,
                ).program!,
                { bars: bars(3), imports },
            );
            expect(outcome.plots.map((plot) => plot.values)).toEqual([
                [200, 202, 204],
                [100, 101, 102],
            ]);
        });

        it('reports a name that exists only in a caller, as it does any unknown name', () => {
            const caller = 'fn a(x) = x + only\nfn b(only) = a(1)\nplot(b(2))';
            expect(codes(caller)).toEqual([DIAGNOSTIC_CODES.unknownIdentifier]);
            const local = 'fn a(x) = x + only\nfn b(x) {\n  only = 2\n  a(x)\n}\nplot(b(2))';
            expect(codes(local)).toEqual([DIAGNOSTIC_CODES.unknownIdentifier]);
        });
    });

    describe('what it refuses', () => {
        it.each([
            ['a helper', 'fn h(x) = x + 1\nfn g(h) = h(1)\nplot(g(2))', 'h'],
            ['a built-in', 'fn g(abs) = abs(close)\nplot(g(2))', 'abs'],
            ['an output', 'fn g(plot) {\nif 1 > 0 {\nplot(close)\n}\nplot\n}\nplot(g(2))', 'plot'],
            ['nothing else', 'fn g(p) = p(1)\nplot(g(2))', 'p'],
        ])('refuses to call a parameter named like %s', (_name, body, parameter) => {
            // Tham số là một giá trị. Bỏ qua thì chỗ gọi lặng lẽ thành khoảng trống.
            const found = compile(HEADER + body).diagnostics;
            expect(found.map((item) => [item.code, item.name])).toEqual([
                [DIAGNOSTIC_CODES.notCallable, parameter],
            ]);
        });

        it('refuses it under another name too', () => {
            expect(codes('fn g(p) {\n  q = p\n  q(1)\n}\nplot(g(2))')).toEqual([
                DIAGNOSTIC_CODES.notCallable,
            ]);
        });

        const CALLS = 'import a@1.0.0 as m\nfn f(x) = x * 2\n';

        it.each([
            ['what a helper returned', 'x = f(close)\ny = x(1)', 'x'],
            ['what an import returned', 'x = m(close)\ny = x(1)', 'x'],
            ['arithmetic on a helper', 'x = f(close) + 1\ny = x(1)', 'x'],
            ['arithmetic on an import', 'x = 1 - m(close)\ny = x(1)', 'x'],
            ['a negated plot of an import', 'x = -m.line\ny = x(1)', 'x'],
            ['a call to an import, directly', 'y = m(close)(1)', undefined],
            ['a call to a helper, directly', 'y = f(close)(1)', undefined],
            ['arithmetic, directly', 'y = (f(close) + 1)(1)', undefined],
        ])('refuses to call %s', (_name, body, name) => {
            // Một giá trị thì không gọi được. Bỏ qua thì `y` lặng lẽ thành khoảng trống.
            const found = compile(HEADER + CALLS + body).diagnostics;
            expect(found.map((item) => [item.code, item.name])).toEqual([
                [DIAGNOSTIC_CODES.notCallable, name],
            ]);
            expect(found[0]!.message).toBe(`${name ?? 'This value'} is not a function.`);
        });

        it.each([
            ['a plot of an import under another name', 'g = m.line\nplot(g(close))'],
            ['an import under another name', 'g = m\nplot(g(close))'],
            [
                'a plot of an import given to a helper',
                'fn g(ind) = ind.line(close)\nplot(g(m) + 1)',
            ],
        ])('still calls %s', (_name, body) => {
            const theirs = compile(`${HEADER}plot(close * 2, title = "line")`).program!;
            const outcome = run(compile(HEADER + CALLS + body).program!, {
                bars: bars(3),
                imports: new Map([['m', { lowered: theirs.lowered, inputs: theirs.inputs }]]),
            });
            const added = body.includes('+ 1') ? 1 : 0;
            expect(outcome.plots[0]!.values).toEqual([200, 202, 204].map((value) => value + added));
        });

        it.each([
            ['what an import returned', 'x = m(close)\ny = x.line', 'x.line'],
            ['an import, directly', 'y = m(close).line', 'm(close).line'],
            ['a plot of an import', 'y = m.line(close).line', 'm.line(close).line'],
            ['a plot of an import a helper was given', 'fn g(i) = i.line(close).x\ny = 1', null],
            ['what a helper computed', 'y = f(close).line', 'f(close).line'],
            ['a series a helper returned', 'fn g(x) = sma(x, 5)\ny = g(close).line', null],
            ['arithmetic', 'y = (f(close) + 1).line', null],
            ['a negated value', 'y = (-m.line).line', null],
            ['a part it then calls', 'y = m(close).line(1)', 'm(close).line'],
        ])('refuses to read a part of %s', (_name, body, at) => {
            const source = HEADER + CALLS + body;
            const found = compile(source).diagnostics;
            expect(found.map((item) => [item.code, item.message])).toEqual([
                [
                    DIAGNOSTIC_CODES.typeMismatch,
                    expect.stringMatching(
                        /^Type mismatch: (this value|series) has no parts to read\.$/,
                    ),
                ],
            ]);
            const { start, end } = found[0]!;
            if (at !== null) expect(source.slice(start.offset, end.offset)).toBe(at);
        });

        it.each([
            ['a record a helper returned', 'fn g(x) = bbands(x, 2)\nplot(g(close).middle)'],
            ['a record given to a helper', 'fn g(b) = b.middle\nplot(g(bbands(close, 2)))'],
            [
                'a record through two helpers',
                'fn g(x) = bbands(x, 2)\nfn k(x) {\n  b = g(x)\n  b\n}\nx = k(close)\nplot(x.middle)',
            ],
            ['an import a helper returned', 'fn g(i) = i\nx = g(m)\nplot(x.line(close))'],
        ])('still reads a part of %s', (_name, body) => {
            const theirs = compile(`${HEADER}plot(sma(close, 2), title = "line")`).program!;
            const compiled = compile(HEADER + CALLS + body);
            expect(compiled.diagnostics).toEqual([]);
            const outcome = run(compiled.program!, {
                bars: bars(3),
                imports: new Map([['m', { lowered: theirs.lowered, inputs: theirs.inputs }]]),
            });
            expect(outcome.plots[0]!.values).toEqual([null, 100.5, 101.5]);
        });

        it('lowers such a call to nothing, never to the built-in it is named like', () => {
            const source = `${HEADER}fn g(abs) = abs(close)\nplot(g(2))`;
            const program = parse(source);
            const lowered = lower(program, check(program, source));
            expect(lowered.instructions.map((instruction) => instruction.op)).not.toContain('call');
        });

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
