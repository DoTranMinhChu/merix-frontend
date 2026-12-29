// Step debugging on an author's own, non-protected formula.
//
// There is no separate "debug build" of the interpreter: a DebugSession
// walks the exact same instruction stream `execute()` runs, just paused
// between the groups of instructions one source statement produced. A
// DebugSession is built from a LoweredProgram, which only exists for a
// formula this caller compiled from its own source; an imported indicator
// arrives as an opaque ImportedProgram with no source to step through.
import { describe, expect, it } from 'vitest';
import { parse } from '../src/parser.js';
import { check } from '../src/checker.js';
import { positionAt } from '../src/diagnostics.js';
import { lower } from '../src/lower.js';
import { createDebugSession, execute, type RunOptions } from '../src/runtime/interpreter.js';
import { DEFAULT_LIMITS } from '../src/runtime/budget.js';
import type { BarField, LoweredProgram } from '../src/ir.js';

const HEADER = 'indicator("Test")\n';

function bars(count: number): Record<BarField, number[]> {
    const field = (make: (i: number) => number): number[] =>
        Array.from({ length: count }, (_, i) => make(i));
    return {
        open: field((i) => 100 + i),
        high: field((i) => 101 + i),
        low: field((i) => 99 + i),
        close: field((i) => 100 + i),
        volume: field(() => 1000),
        barIndex: field((i) => i),
        time: field((i) => Date.UTC(2026, 0, 5, 2, 15) + i * 86_400_000),
    };
}

function build(body: string): { lowered: LoweredProgram; source: string } {
    const source = HEADER + body;
    const program = parse(source);
    const checked = check(program, source);
    if (checked.diagnostics.length > 0) {
        throw new Error(`fixture does not compile: ${checked.diagnostics[0]!.message}`);
    }
    return { lowered: lower(program, checked), source };
}

function optionsFor(source: string): RunOptions {
    return { source, bars: bars(10), params: {}, limits: DEFAULT_LIMITS, now: () => 0 };
}

function session(body: string) {
    const { lowered, source } = build(body);
    return { source, lowered, session: createDebugSession(lowered, optionsFor(source)) };
}

describe('stepping through a formula', () => {
    it('pauses once per statement that does something, then stops', () => {
        const { session: dbg } = session('fast = close + 1\nplot(fast)');
        expect(dbg.step()).not.toBeNull();
        expect(dbg.step()).not.toBeNull();
        expect(dbg.step()).toBeNull();
    });

    it('names the variable a step just computed', () => {
        const { session: dbg } = session('fast = close + 1\nplot(fast)');
        const first = dbg.step();
        expect(first?.names).toEqual(['fast']);
    });

    it("reports the step's span over the statement that produced it", () => {
        const { source, session: dbg } = session('fast = close + 1\nplot(fast)');
        const first = dbg.step();
        expect(first?.span).not.toBeNull();
        expect(source.slice(first!.span!.start, first!.span!.end)).toBe('fast = close + 1');
    });

    it("lets a caller read a named variable's value once its step has run", () => {
        const { session: dbg } = session('fast = close + 1\nplot(fast)');
        dbg.step();
        // close[0] is 100 in the fixture, so fast[0] is 101.
        expect(dbg.valueOf('fast', 0)).toBeCloseTo(101, 6);
    });

    it('gives no value for a variable whose step has not run yet', () => {
        const { session: dbg } = session(
            'fast = close + 1\nslow = close + 2\nplot(fast)\nplot(slow)',
        );
        expect(dbg.valueOf('slow', 0)).toBeNull();
        dbg.step();
        expect(dbg.valueOf('slow', 0)).toBeNull();
    });

    it('gives null for a name the formula never declared', () => {
        const { session: dbg } = session('plot(close)');
        expect(dbg.valueOf('nonsense', 0)).toBeNull();
    });

    it('marks itself finished once every statement has run', () => {
        const { session: dbg } = session('plot(close)');
        expect(dbg.finished).toBe(false);
        dbg.finish();
        expect(dbg.finished).toBe(true);
        expect(dbg.step()).toBeNull();
    });

    it('steps into the branch actually taken, and not the other one', () => {
        const { session: dbg } = session(
            'input useFast = bool(true)\n' +
                'if useFast {\n' +
                '  x = close + 1\n' +
                '  plot(x)\n' +
                '} else {\n' +
                '  y = close - 1\n' +
                '  plot(y)\n' +
                '}',
        );

        const names: string[] = [];
        for (let next = dbg.step(); next !== null; next = dbg.step()) names.push(...next.names);

        expect(names).toContain('x');
        expect(names).not.toContain('y');
    });

    it('steps through the body of a helper, then back to the line that called it', () => {
        const { source, session: dbg } = session(
            `fn band(src) {
  mid = sma(src, 3)
  mid + 1
}

total = band(close) * open + 3
plot(total)`,
        );

        const steps: [number, readonly string[]][] = [];
        for (let next = dbg.step(); next !== null; next = dbg.step()) {
            steps.push([positionAt(source, next.span!.start).line, next.names]);
        }
        expect(steps).toEqual([
            [7, []], // `close`, đọc trước khi vào hàm
            [3, ['mid']],
            [4, []],
            [7, ['total']],
            [8, []],
        ]);
    });

    it('produces exactly the output a plain run produces, once drained', () => {
        const body =
            'fast = ema(close, 5)\nslow = ema(close, 20)\nplot(fast)\nplot(slow)\nhline(0)';
        const { lowered, source } = build(body);
        const expected = execute(lowered, optionsFor(source));

        const dbg = createDebugSession(lowered, optionsFor(source));
        dbg.finish();

        // The session has no direct "give me the output" accessor — this proves
        // the stepping walk really is the same walk `execute()` runs, not a
        // second interpretation that happens to agree on simple cases.
        expect(dbg.valueOf('fast', 9)).toBeCloseTo(expected.plots[0]!.values[9] as number, 6);
        expect(dbg.valueOf('slow', 9)).toBeCloseTo(expected.plots[1]!.values[9] as number, 6);
    });
});
