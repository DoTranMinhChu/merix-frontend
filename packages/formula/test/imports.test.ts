import { describe, expect, it } from 'vitest';
import { compile, DEFAULT_LIMITS, run } from '../src/index.js';
import type { ImportedProgram } from '../src/runtime/interpreter.js';

const BARS = {
    open: Array.from({ length: 20 }, (_value, i) => 100 + i),
    high: Array.from({ length: 20 }, (_value, i) => 101 + i),
    low: Array.from({ length: 20 }, (_value, i) => 99 + i),
    close: Array.from({ length: 20 }, (_value, i) => 100 + i),
    volume: Array.from({ length: 20 }, () => 1000),
    barIndex: Array.from({ length: 20 }, (_value, i) => i),
};

/** Compile a program and present it as something another may import. */
function published(source: string): ImportedProgram {
    const result = compile(source);
    if (result.program === null) {
        throw new Error(`fixture does not compile: ${result.diagnostics[0]?.message ?? '?'}`);
    }
    return { lowered: result.program.lowered, inputs: result.inputs };
}

function caller(source: string) {
    const result = compile(source);
    if (result.program === null) {
        throw new Error(`caller does not compile: ${result.diagnostics[0]?.message ?? '?'}`);
    }
    return result.program;
}

function callWith(
    source: string,
    imports: Record<string, ImportedProgram>,
    params: Record<string, number> = {},
) {
    return run(caller(source), {
        bars: BARS,
        params,
        imports: new Map(Object.entries(imports)),
    });
}

/** A protected indicator: averages the close, plots it, and nothing else. */
const THEIRS = published(`indicator("Trend Momentum")
input src = source(close)
input length = int(3)
plot(sma(src, length), title = "Average")
plot(sma(src, length) * 2, title = "Doubled")`);

describe('calling an imported indicator', () => {
    it('runs it and yields its first plot', () => {
        const outcome = callWith(
            'indicator("Mine")\nimport team.trend@1.0.0 as trend\nplot(trend(close, 3))',
            { trend: THEIRS },
        );

        expect(outcome.plots[0]!.values.slice(0, 4)).toEqual([null, null, 101, 102]);
    });

    it('yields a named plot when one is asked for', () => {
        const outcome = callWith(
            'indicator("Mine")\nimport team.trend@1.0.0 as trend\nplot(trend.doubled(close, 3))',
            { trend: THEIRS },
        );

        expect(outcome.plots[0]!.values[2]).toBe(202);
    });

    it('hands a text to a text input', () => {
        const either = published(`indicator("Average")
input kind = text("SMA")
plot(iif(kind == "EMA", 1, 0))`);
        const outcome = callWith(
            'indicator("Mine")\nimport team.average@1.0.0 as average\nplot(average("EMA"))\nplot(average())',
            { average: either },
        );

        expect(outcome.plots.map((plot) => plot.values[0])).toEqual([1, 0]);
    });

    it("composes the result into the caller's own arithmetic", () => {
        const outcome = callWith(
            'indicator("Mine")\nimport team.trend@1.0.0 as trend\nplot(close - trend(close, 3))',
            { trend: THEIRS },
        );

        expect(outcome.plots[0]!.values[2]).toBe(1);
    });

    it("binds arguments to the callee's inputs in the order they were declared", () => {
        const outcome = callWith(
            'indicator("Mine")\nimport team.trend@1.0.0 as trend\nplot(trend(open, 2))',
            { trend: THEIRS },
        );

        // length 2 over open: (100 + 101) / 2 at bar 1.
        expect(outcome.plots[0]!.values[1]).toBe(100.5);
    });

    it("falls back to the callee's own defaults for anything unbound", () => {
        const outcome = callWith(
            'indicator("Mine")\nimport team.trend@1.0.0 as trend\nplot(trend())',
            {
                trend: THEIRS,
            },
        );

        // Its own default length of 3 over its own default source of close.
        expect(outcome.plots[0]!.values[2]).toBe(101);
    });
});

describe('what does not cross the boundary', () => {
    it("never passes the caller's parameters to the callee", () => {
        // Both declare `length`. The caller setting its own must not reach inside.
        const outcome = callWith(
            `indicator("Mine")
import team.trend@1.0.0 as trend
input length = int(9)
plot(trend(close))`,
            { trend: THEIRS },
            { length: 9 },
        );

        // The callee used its own default of 3, not the caller's 9: at bar 2 a
        // 3-period average exists and a 9-period one does not.
        expect(outcome.plots[0]!.values[2]).toBe(101);
    });

    it("keeps none of the callee's instructions in the caller's program", () => {
        const mine = caller(
            'indicator("Mine")\nimport team.trend@1.0.0 as trend\nplot(trend(close, 3))',
        );

        const serialized = JSON.stringify(mine.lowered);
        expect(serialized).not.toContain('sma');
        expect(serialized).toContain('trend');
    });

    it("carries no trace of the callee's source", () => {
        const mine = caller(
            'indicator("Mine")\nimport team.trend@1.0.0 as trend\nplot(trend(close, 3))',
        );

        expect(JSON.stringify(mine.lowered)).not.toContain('Trend Momentum');
    });
});

describe('an import that is not there', () => {
    it('yields nothing rather than failing the whole run', () => {
        const outcome = callWith(
            'indicator("Mine")\nimport team.trend@1.0.0 as trend\nplot(trend(close, 3))',
            {},
        );

        expect(outcome.plots[0]!.values.every((value) => value === null)).toBe(true);
    });

    it('yields nothing for a plot the callee does not have', () => {
        const outcome = callWith(
            'indicator("Mine")\nimport team.trend@1.0.0 as trend\nplot(trend.nosuchplot(close, 3))',
            { trend: THEIRS },
        );

        expect(outcome.plots[0]!.values.every((value) => value === null)).toBe(true);
    });

    it('prefers the longest alias that matches, so a prefix cannot shadow one', () => {
        const other = published('indicator("Other")\nplot(close * 10, title = "Ten")');
        const outcome = callWith(
            `indicator("Mine")
import a@1.0.0 as a
import a.b@1.0.0 as b
plot(b(close))`,
            { a: THEIRS, 'a.b': other, b: other },
        );

        expect(outcome.plots[0]!.values[0]).toBe(1000);
    });
});

describe('an import that imports', () => {
    const SMA3 = published('indicator("SMA")\nplot(sma(close, 3))');
    const EMA3 = published('indicator("EMA")\nplot(ema(close * close, 3))');
    /** `a` gọi `x` của chính nó. */
    const A = published('indicator("A")\nimport sma3@1.0.0 as x\nplot(x())');
    const SOURCE = `indicator("Mine")
import a@1.0.0 as a
import ema3@1.0.0 as x
plot(a(), title = "A")
plot(x(), title = "X")`;

    it('nested imports use their own aliases', () => {
        const a = { ...A, imports: new Map([['x', SMA3]]) };
        const outcome = callWith(SOURCE, { a, x: EMA3 });

        expect(outcome.plots[0]!.values).toEqual(
            callWith('indicator("Mine")\nplot(sma(close, 3))', {}).plots[0]!.values,
        );
        expect(outcome.plots[1]!.values).toEqual(
            callWith('indicator("Mine")\nplot(ema(close * close, 3))', {}).plots[0]!.values,
        );
    });

    it('an import without its nested program reads as missing', () => {
        const outcome = callWith(SOURCE, { a: A, x: EMA3 });

        expect(outcome.plots[0]!.values.every((value) => value === null)).toBe(true);
        expect(outcome.plots[1]!.values.some((value) => value !== null)).toBe(true);
    });
});

describe('the budget across a call', () => {
    it("charges the callee's work to the caller's meter", () => {
        const alone = callWith('indicator("Mine")\nplot(close)', {});
        const calling = callWith(
            'indicator("Mine")\nimport team.trend@1.0.0 as trend\nplot(trend(close, 3))',
            { trend: THEIRS },
        );

        expect(calling.stats.instructions).toBeGreaterThan(alone.stats.instructions);
    });

    it("stops a call that would run past the caller's limit", () => {
        const outcome = run(
            caller('indicator("Mine")\nimport team.trend@1.0.0 as trend\nplot(trend(close, 3))'),
            {
                bars: BARS,
                imports: new Map([['trend', THEIRS]]),
                budget: { ...DEFAULT_LIMITS, instructions: 5 },
            },
        );

        expect(outcome.diagnostics.map((item) => item.code)).toContain('FL4001');
        expect(outcome.plots).toEqual([]);
    });

    it('charges a call for the program it sets up, even when it yields nothing', () => {
        // Mỗi lần gọi chép nến và tạo đủ thanh ghi trước khi chạy lệnh nào.
        const inputs = Array.from({ length: 500 }, (_value, i) => `input a${i} = int(1)`);
        const empty = published(`indicator("Empty")\n${inputs.join('\n')}`);
        const calls = 50;
        const outcome = callWith(
            `indicator("Mine")\nimport e@1.0.0 as e\n${'e()\n'.repeat(calls)}`,
            { e: empty },
        );

        expect(empty.lowered.registerCount).toBeGreaterThan(500);
        expect(outcome.stats.instructions).toBeGreaterThan(calls * empty.lowered.registerCount);
    });

    it('looks a long module path up a handful of times, not once per segment', () => {
        let lookups = 0;
        class Counting extends Map<string, ImportedProgram> {
            override get(key: string): ImportedProgram | undefined {
                lookups += 1;
                return super.get(key);
            }
        }
        const steps = Array.from(
            { length: 20 },
            (_value, i) => `p${i + 1} = p${i}${'.a'.repeat(200)}`,
        );
        const outcome = run(
            caller(
                `indicator("Mine")\nimport t@1.0.0 as t\np0 = t.a\n${steps.join('\n')}\nplot(p20())`,
            ),
            { bars: BARS, imports: new Counting([['t', THEIRS]]) },
        );

        expect(outcome.plots[0]!.values.every((value) => value === null)).toBe(true);
        expect(lookups).toBeLessThanOrEqual(8);
    });

    it("charges each call's series to the caller's allocations", () => {
        // Mỗi lần gọi giữ lại một dãy dài bằng số nến: không tính thì hàng nghìn
        // lời gọi giữ hàng trăm MB mà trần bộ nhớ không hay biết.
        const outcome = run(
            caller(
                `indicator("Mine")\nimport t@1.0.0 as t\nplot(${Array(5).fill('t()').join(' + ')})`,
            ),
            {
                bars: BARS,
                imports: new Map([['t', published('indicator("C")\nplot(close)')]]),
                budget: { allocations: 4 },
            },
        );

        expect(outcome.diagnostics.map((item) => item.code)).toEqual(['FL4002']);
    });

    it('stops a chain of imports rather than recursing until the worker dies', () => {
        // A program that calls itself through its own alias — only a resolver bug
        // or corrupt data can produce this, and both exist.
        const own = new Map<string, ImportedProgram>();
        const recursive: ImportedProgram = {
            ...published(
                'indicator("Loop")\nimport self@1.0.0 as self\nplot(self(close), title = "Loop")',
            ),
            imports: own,
        };
        own.set('self', recursive);

        const outcome = run(
            caller('indicator("Mine")\nimport self@1.0.0 as self\nplot(self(close))'),
            {
                bars: BARS,
                imports: new Map([['self', recursive]]),
            },
        );

        // It terminates, and says nothing rather than something wrong.
        expect(outcome.plots[0]!.values.every((value) => value === null)).toBe(true);
    });
});

describe('extend', () => {
    it('calls the parent the same way an import does', () => {
        const outcome = callWith(
            `indicator("Mine")
extend team.trend@1.0.0 as parent
plot(parent(close, 3) + 1, title = "Wrapped")`,
            { parent: THEIRS },
        );

        expect(outcome.plots[0]!.values[2]).toBe(102);
    });

    it('is recorded as a dependency distinct from an import', () => {
        const result = compile(
            'indicator("Mine")\nextend team.trend@1.0.0 as parent\nplot(parent(close))',
        );

        expect(result.imports).toEqual([
            expect.objectContaining({ form: 'extend', path: ['team', 'trend'], version: '1.0.0' }),
        ]);
    });
});

describe('naming the arguments', () => {
    it('binds an argument to the input it names, whatever the order', () => {
        const outcome = callWith(
            `indicator("Mine")
import team.trend@1.0.0 as trend
plot(trend(length = 2, src = open))`,
            { trend: THEIRS },
        );

        expect(outcome.plots[0]!.values[1]).toBe(100.5);
    });

    it('fills the rest positionally around the named ones', () => {
        const outcome = callWith(
            `indicator("Mine")
import team.trend@1.0.0 as trend
plot(trend(open, length = 2))`,
            { trend: THEIRS },
        );

        expect(outcome.plots[0]!.values[1]).toBe(100.5);
    });

    it('ignores a name the callee does not declare, rather than failing', () => {
        const outcome = callWith(
            `indicator("Mine")
import team.trend@1.0.0 as trend
plot(trend(src = close, nosuchinput = 5))`,
            { trend: THEIRS },
        );

        // Still ran, on its own default length.
        expect(outcome.plots[0]!.values[2]).toBe(101);
    });
});
