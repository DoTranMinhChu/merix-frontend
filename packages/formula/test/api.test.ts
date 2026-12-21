import { describe, expect, it } from 'vitest';
import {
    compile,
    debug,
    debugNames,
    run,
    DIAGNOSTIC_CODES,
    typeName,
    type CompiledProgram,
} from '../src/index.js';

const HEADER = 'indicator("Test")\n';

function bars(count: number) {
    const field = (make: (i: number) => number): number[] =>
        Array.from({ length: count }, (_, i) => make(i));
    return {
        open: field((i) => 100 + i),
        high: field((i) => 101 + i),
        low: field((i) => 99 + i),
        close: field((i) => 100 + i),
        volume: field(() => 1000),
        barIndex: field((i) => i),
    };
}

function compiled(body: string): CompiledProgram {
    const result = compile(HEADER + body);
    if (result.program === null) {
        throw new Error(`fixture does not compile: ${result.diagnostics[0]?.message ?? '?'}`);
    }
    return result.program;
}

function codes(body: string): string[] {
    return compile(HEADER + body).diagnostics.map((item) => item.code);
}

describe('compile', () => {
    it('accepts a formula and hands back something runnable', () => {
        const result = compile(`${HEADER}plot(close)`);
        expect(result.diagnostics).toEqual([]);
        expect(result.program).not.toBeNull();
    });

    it('refuses to hand back a program that has errors', () => {
        expect(compile(`${HEADER}plot(nope)`).program).toBeNull();
    });

    it('reports every mistake, not only the first', () => {
        expect(codes('plot(nope)\nplot(alsoNope)\nplot(stillNope)')).toHaveLength(3);
    });

    it('reports mistakes from every stage together', () => {
        const reported = codes('x = "unterminated\ny = )\nplot(nope)');
        expect(reported).toContain(DIAGNOSTIC_CODES.unterminatedString);
        expect(reported).toContain(DIAGNOSTIC_CODES.unexpectedToken);
        expect(reported).toContain(DIAGNOSTIC_CODES.unknownIdentifier);
    });

    it('lists mistakes in the order a reader meets them', () => {
        const lines = compile(`${HEADER}plot(nope)\nplot(alsoNope)`).diagnostics.map(
            (item) => item.start.line,
        );
        expect(lines).toEqual([...lines].sort((a, b) => a - b));
    });

    it('reports an empty formula rather than accepting it', () => {
        expect(compile('').diagnostics.map((item) => item.code)).toContain(
            DIAGNOSTIC_CODES.missingIndicatorDeclaration,
        );
    });

    it('describes the controls the host should render', () => {
        const result = compile(
            `${HEADER}input length = int(14)\ninput src = source(close)\nplot(sma(src, length))`,
        );
        expect(result.inputs.map((input) => input.name)).toEqual(['length', 'src']);
        expect(result.inputs.map((input) => typeName(input.type))).toEqual(['int', 'series']);
    });

    it('names what the formula depends on, with the version it was pinned to', () => {
        const result = compile(`${HEADER}import team.base@1.2.0 as base\nplot(base.line(close))`);
        expect(result.imports).toEqual([
            expect.objectContaining({ name: 'base', path: ['team', 'base'], version: '1.2.0' }),
        ]);
    });

    it.each([
        ['nothing at all', ''],
        ['only whitespace', '   \n\n  '],
        ['an unterminated string', 'indicator("'],
        ['a thousand open parentheses', `indicator("t")\nx = ${'('.repeat(1000)}`],
        ['bytes that are not a formula', '\u0000\u0001\u{1F600}~`|&;'],
        ['a keyword on its own', 'import'],
        ['an unclosed block', 'indicator("t")\nif 1 > 2 {'],
    ])('does not throw on %s', (_label, source) => {
        expect(() => compile(source)).not.toThrow();
    });
});

describe('run', () => {
    it('produces a plot per plot statement', () => {
        const outcome = run(compiled('plot(close, title = "Price")'), { bars: bars(10) });
        expect(outcome.plots).toHaveLength(1);
        expect(outcome.plots[0]!.title).toBe('Price');
    });

    it('produces a value per bar, densely', () => {
        const outcome = run(compiled('plot(close)'), { bars: bars(10) });
        expect(outcome.plots[0]!.values).toHaveLength(10);
    });

    it('carries values aligned to the range, with no per-point object', () => {
        const outcome = run(compiled('plot(close)'), { bars: bars(5) });
        expect(outcome.plots[0]!.values).toEqual([100, 101, 102, 103, 104]);
    });

    it('names the plot, its kind and its pane, which is what a renderer needs', () => {
        const outcome = run(compiled('plot(close, title = "Price")'), { bars: bars(3) });
        expect(Object.keys(outcome.plots[0]!).sort()).toEqual([
            'colors',
            'kind',
            'pane',
            'plotId',
            'style',
            'title',
            'values',
        ]);
    });

    it('groups levels, fills and shapes apart from plots', () => {
        const outcome = run(compiled('plot(close)'), { bars: bars(3) });
        expect(outcome.levels).toEqual([]);
        expect(outcome.fills).toEqual([]);
        expect(outcome.shapes).toEqual([]);
    });

    it('reports a warm-up bar as no value rather than as a number', () => {
        const outcome = run(compiled('plot(sma(close, 3))'), { bars: bars(5) });
        expect(outcome.plots[0]!.values).toEqual([null, null, 101, 102, 103]);
    });

    it('never hands the chart a value that is not a number', () => {
        const outcome = run(compiled('plot(close / 0)'), { bars: bars(5) });
        for (const value of outcome.plots[0]!.values) {
            expect(value === null || Number.isFinite(value)).toBe(true);
        }
    });

    it("uses an input's default when the host supplies nothing", () => {
        const outcome = run(compiled('input n = int(3)\nplot(sma(close, n))'), { bars: bars(5) });
        expect(outcome.plots[0]!.values[2]).toBe(101);
    });

    it("uses the host's value when it supplies one", () => {
        const outcome = run(compiled('input n = int(3)\nplot(sma(close, n))'), {
            bars: bars(5),
            params: { n: 2 },
        });
        expect(outcome.plots[0]!.values[1]).toBe(100.5);
    });

    it('reports a parameter the formula has no input for', () => {
        const outcome = run(compiled('input n = int(3)\nplot(sma(close, n))'), {
            bars: bars(5),
            params: { nope: 1 },
        });
        expect(outcome.diagnostics.map((item) => item.code)).toContain(
            DIAGNOSTIC_CODES.unknownParameter,
        );
    });

    it('still runs when a parameter is unknown, because a stale name is not a broken formula', () => {
        const outcome = run(compiled('input n = int(3)\nplot(sma(close, n))'), {
            bars: bars(5),
            params: { nope: 1 },
        });
        expect(outcome.diagnostics.every((item) => item.severity === 'warning')).toBe(true);
        expect(outcome.plots).toHaveLength(1);
    });

    it('says nothing about a parameter the formula does declare', () => {
        const outcome = run(compiled('input n = int(3)\nplot(sma(close, n))'), {
            bars: bars(5),
            params: { n: 4 },
        });
        expect(outcome.diagnostics).toEqual([]);
    });

    it('honours a tighter budget than the default', () => {
        const outcome = run(compiled('plot(ema(close, 5))'), {
            bars: bars(50),
            budget: { instructions: 3 },
        });
        expect(outcome.diagnostics.map((item) => item.code)).toContain(
            DIAGNOSTIC_CODES.instructionBudget,
        );
        expect(outcome.plots).toEqual([]);
    });

    it('reports what the run cost', () => {
        const outcome = run(compiled('plot(ema(close, 5))'), { bars: bars(50) });
        expect(outcome.stats.instructions).toBeGreaterThan(0);
    });

    it('gives the same output twice', () => {
        const program = compiled('input n = int(5)\nplot(ema(close, n), title = "E")');
        const first = run(program, { bars: bars(30) });
        const second = run(program, { bars: bars(30) });
        expect(JSON.stringify(first.plots)).toBe(JSON.stringify(second.plots));
    });

    it('runs on no bars at all without complaint', () => {
        const outcome = run(compiled('plot(close)'), { bars: { close: [] } });
        expect(outcome.plots[0]!.values).toEqual([]);
    });

    it('does not throw when the host supplies no bars at all', () => {
        expect(() => run(compiled('plot(close)'), { bars: {} })).not.toThrow();
    });
});

describe('debug', () => {
    it('steps through the same program run() executes, with the same bars and inputs', () => {
        const program = compiled('input n = int(3)\nfast = ema(close, n)\nplot(fast, title = "E")');
        const request = { bars: bars(10), params: { n: 3 } };

        const outcome = run(program, request);
        const session = debug(program, request);
        session.finish();

        expect(session.valueOf('fast', 9)).toBeCloseTo(outcome.plots[0]!.values[9] as number, 6);
    });

    it("reports each step's source span against the compiled program's own source", () => {
        const program = compiled('fast = close + 1\nplot(fast)');
        const session = debug(program, { bars: bars(5) });

        const first = session.step();
        expect(first?.span).not.toBeNull();
        expect(program.source.slice(first!.span!.start, first!.span!.end)).toBe('fast = close + 1');
    });

    it('names every variable in declaration order, without repeats', () => {
        const program = compiled(
            'input n = int(3)\nfast = ema(close, n)\nslow = ema(close, 20)\nplot(fast, title = "F")',
        );
        expect(debugNames(program)).toEqual(['n', 'fast', 'slow']);
    });
});
