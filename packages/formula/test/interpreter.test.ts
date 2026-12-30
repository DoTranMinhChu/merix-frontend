import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from '../src/parser.js';
import { check } from '../src/checker.js';
import { lower } from '../src/lower.js';
import { execute, type RunOptions } from '../src/runtime/interpreter.js';
import { DEFAULT_LIMITS } from '../src/runtime/budget.js';
import { DIAGNOSTIC_CODES } from '../src/diagnostics.js';
import type { BarField } from '../src/ir.js';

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
        // Monday 2026-01-05, one bar a day, so the time group has something real
        // to read even in tests that are not about it.
        time: field((i) => Date.UTC(2026, 0, 5, 2, 15) + i * 86_400_000),
    };
}

function build(body: string) {
    const source = HEADER + body;
    const program = parse(source);
    const checked = check(program, source);
    if (checked.diagnostics.length > 0) {
        throw new Error(`fixture does not compile: ${checked.diagnostics[0]!.message}`);
    }
    return { lowered: lower(program, checked), source };
}

function run(body: string, options: Partial<RunOptions> = {}) {
    const { lowered, source } = build(body);
    return execute(lowered, {
        source,
        bars: bars(40),
        params: {},
        limits: DEFAULT_LIMITS,
        now: () => 0,
        ...options,
    });
}

/** The contract already uses null for a gap, so this is just a copy. */
function plain(values: readonly (number | null)[]): (number | null)[] {
    return [...values];
}

describe('running a formula', () => {
    it('produces the plot it was asked for', () => {
        const result = run('plot(close)');
        expect(result.plots).toHaveLength(1);
        expect(plain(result.plots[0]!.values).slice(0, 3)).toEqual([100, 101, 102]);
    });

    it('produces one entry per plot, in the order they were written', () => {
        const result = run('plot(close, title = "A")\nplot(open, title = "B")');
        expect(result.plots.map((plot) => plot.title)).toEqual(['A', 'B']);
    });

    it('falls back to a readable title when none was given', () => {
        expect(run('plot(close)').plots[0]!.title).not.toBe('');
    });

    it('carries the style a plot asked for', () => {
        const result = run('plot(close, color = "#ff0000", width = 3)');
        expect(result.plots[0]!.style).toMatchObject({ color: '#ff0000', width: 3 });
    });

    it('carries every modifier 04 §5.1 names', () => {
        const result = run(
            'plot(close, style = "histogram", pane = "own", opacity = 0.5,' +
                ' lineStyle = "dashed", baseline = 0, offset = 2, trackPrice = true)',
        );

        expect(result.plots[0]).toMatchObject({ kind: 'histogram', pane: 'own' });
        expect(result.plots[0]!.style).toMatchObject({
            opacity: 0.5,
            lineStyle: 'dashed',
            baseline: 0,
            offset: 2,
            trackPrice: true,
        });
    });

    it('falls back to a line for a style nobody implements, rather than drawing nothing', () => {
        expect(run('plot(close, style = "spirograph")').plots[0]!.kind).toBe('line');
    });

    it('gives each plot a stable id derived from its title', () => {
        const result = run('plot(close, title = "EMA 20")\nplot(open, title = "EMA 20")');
        expect(result.plots.map((plot) => plot.plotId)).toEqual(['ema-20', 'ema-20-2']);
    });

    it('numbers untitled lines by their place in the source, whichever of them ran', () => {
        const titles = (body: string, params: RunOptions['params'] = {}) => {
            const { plots, levels, fills, shapes } = run(body, { params });
            return [...plots, ...levels, ...fills, ...shapes].map((each) => each.title);
        };

        expect(titles('plot(close)\nhline(1)\nplot(open, title = "Mở")\nplot(high)')).toEqual([
            'plot 1',
            'Mở',
            'plot 3',
            'level 1',
        ]);

        const every =
            'input on = bool(true)\n' +
            'if on {\nplot(close)\nhline(1)\nfill(1, 2)\nplotShape(close > open)\n}\n' +
            'plot(open)\nhline(2)\nfill(3, 4)\nplotShape(close > 0)';
        expect(titles(every)).toEqual([
            'plot 1',
            'plot 2',
            'level 1',
            'level 2',
            'fill 1',
            'fill 2',
            'shape 1',
            'shape 2',
        ]);
        expect(titles(every, { on: false })).toEqual(['plot 2', 'level 2', 'fill 2', 'shape 2']);

        const either =
            'input on = bool(true)\nif on {\nplot(close)\n} else {\nplot(open)\n}\nplot(high)';
        expect(titles(either)).toEqual(['plot 1', 'plot 3']);
        expect(titles(either, { on: false })).toEqual(['plot 2', 'plot 3']);

        // Mức không có giá trị thì không vẽ, nhưng vẫn giữ số của nó.
        expect(titles('hline(0 / 0)\nhline(5)')).toEqual(['level 2']);
    });

    it('sorts output by what a renderer does with it, not by the call that made it', () => {
        const result = run(
            'plot(close)\nhline(50)\nfill(30, 70)\nplotShape(close > open, "triangleUp")',
        );

        expect(result.plots).toHaveLength(1);
        expect(result.levels).toHaveLength(1);
        expect(result.fills).toHaveLength(1);
        expect(result.shapes).toHaveLength(1);
    });

    it('reports a reference level as a level, not as a flat plot', () => {
        const result = run('hline(50, title = "Midline", color = "#888")');
        expect(result.levels[0]).toMatchObject({ level: 50, title: 'Midline' });
        expect(result.plots).toEqual([]);
    });

    it('draws no level for a value that is absent', () => {
        expect(run('hline(0 / 0)').levels).toEqual([]);
    });

    it('carries both bounds of a band, so a renderer needs no lookup', () => {
        const result = run('fill(30, 70, color = "#333", opacity = 0.1, title = "Neutral")');

        expect(result.fills[0]).toMatchObject({ title: 'Neutral', opacity: 0.1 });
        expect(new Set(result.fills[0]!.lower)).toEqual(new Set([30]));
        expect(new Set(result.fills[0]!.upper)).toEqual(new Set([70]));
    });

    it('fills between two series as readily as between two levels', () => {
        const result = run('fill(sma(close, 3) - 2, sma(close, 3) + 2)');
        expect(result.fills[0]!.lower[4]).toBeCloseTo((result.fills[0]!.upper[4] ?? 0) - 4, 10);
    });

    it('reports a marker series sparsely — only the bars that fired', () => {
        const result = run('plotShape(barIndex == 3, "triangleUp", "belowBar")');

        expect(result.shapes[0]!.points.map((point) => point.index)).toEqual([3]);
        expect(result.shapes[0]).toMatchObject({ shape: 'triangleUp', location: 'belowBar' });
    });

    it("carries a marker's price when the formula gave one", () => {
        const result = run('plotShape(barIndex == 2, price = low)');
        expect(result.shapes[0]!.points[0]!.price).toBe(101);
    });

    it('computes arithmetic over the bars', () => {
        expect(plain(run('plot(close - open)').plots[0]!.values).slice(0, 2)).toEqual([0, 0]);
    });

    it('computes an indicator over the bars', () => {
        const result = run('plot(sma(close, 3))');
        expect(plain(result.plots[0]!.values).slice(0, 4)).toEqual([null, null, 101, 102]);
    });

    it('reads an earlier bar', () => {
        expect(plain(run('plot(close[1])').plots[0]!.values).slice(0, 3)).toEqual([null, 100, 101]);
    });

    it('reads a field of a multi-series result', () => {
        const result = run('m = macd(close)\nplot(m.histogram)');
        expect(result.plots[0]!.values).toHaveLength(40);
    });

    it('reports what the run cost', () => {
        const result = run('plot(ema(close, 5))');
        expect(result.stats.instructions).toBeGreaterThan(0);
        expect(result.stats.allocations).toBeGreaterThan(0);
    });
});

describe('determinism', () => {
    it('gives the same answer twice', () => {
        const body =
            'input n = int(7)\nfast = ema(close, n)\nplot(fast)\nplotShape(crossover(fast, sma(close, 3)))';
        const first = run(body);
        const second = run(body);
        expect(first.plots.map((plot) => plain(plot.values))).toEqual(
            second.plots.map((plot) => plain(plot.values)),
        );
    });

    it('gives the same answer whether or not the clock moves', () => {
        let clock = 0;
        const moving = run('plot(ema(close, 5))', { now: () => (clock += 7) });
        const still = run('plot(ema(close, 5))');
        expect(plain(moving.plots[0]!.values)).toEqual(plain(still.plots[0]!.values));
    });
});

describe('inputs', () => {
    it("uses an input's default when the host supplies nothing", () => {
        const result = run('input n = int(3)\nplot(sma(close, n))');
        expect(plain(result.plots[0]!.values).slice(0, 3)).toEqual([null, null, 101]);
    });

    it("uses the host's value when it supplies one", () => {
        const result = run('input n = int(3)\nplot(sma(close, n))', { params: { n: 2 } });
        expect(plain(result.plots[0]!.values).slice(0, 3)).toEqual([null, 100.5, 101.5]);
    });

    it('takes a branch an input decides', () => {
        const body = 'input fast = bool(true)\nif fast {\n  plot(close)\n} else {\n  plot(open)\n}';
        expect(run(body, { params: { fast: false } }).plots[0]!.values[0]).toBe(100);
        expect(run(body, { params: { fast: true } }).plots[0]!.values[0]).toBe(100);
    });

    it('plots only the branch that was taken', () => {
        const body =
            'input useHigh = bool(true)\nif useHigh {\n  plot(high)\n} else {\n  plot(low)\n}';
        expect(run(body, { params: { useHigh: true } }).plots[0]!.values[0]).toBe(101);
        expect(run(body, { params: { useHigh: false } }).plots[0]!.values[0]).toBe(99);
    });
});

describe('comparing two texts', () => {
    const first = (body: string, m: string) =>
        run(`input m = text("EMA")\n${body}`, { params: { m } }).plots[0]!.values[0];

    it.each(['EMA', 'SMA'])('decides an if and an iif, with the input at %s', (m) => {
        const [equal, unequal] = m === 'EMA' ? [101, 99] : [99, 101];
        for (const [operator, value] of [
            ['==', equal],
            ['!=', unequal],
        ] as const) {
            const test = `m ${operator} "EMA"`;
            expect(first(`if ${test} {\nplot(high)\n} else {\nplot(low)\n}`, m)).toBe(value);
            expect(first(`plot(iif(${test}, high, low))`, m)).toBe(value);
        }
    });

    it('two texts written out compare as well', () => {
        expect(run('plot(iif("a" == "a", 1, 0))').plots[0]!.values[0]).toBe(1);
        expect(run('plot(iif("a" != "a", 1, 0))').plots[0]!.values[0]).toBe(0);
    });
});

describe('a series where one value is needed', () => {
    const LINE = 'fn up(x) = x > 111\n';

    it.each([
        ['an if', 'if up(close) {\nplot(close)\n} else {\nplot(open)\n}', 'up(close)'],
        ['a level', 'fn same(x) = x\nhline(same(close))', 'hline(same(close))'],
        ['a length', 'fn average(n) = sma(close, n)\nplot(average(high))', 'plot(average(high))'],
        [
            'a multiplier',
            'fn band(k) = bbands(close, 5, k)\nb = band(high)\nplot(b.upper)',
            'b = band(high)',
        ],
    ])('%s stops the run and says where', (_name, body, at) => {
        const source = HEADER + LINE + body;
        const { diagnostics, plots, levels } = run(LINE + body);
        expect({ plots, levels }).toEqual({ plots: [], levels: [] });
        expect(diagnostics).toMatchObject([
            { code: DIAGNOSTIC_CODES.typeMismatch, start: { offset: source.indexOf(at) } },
        ]);
    });

    it('says what the checker says for the same line written directly', () => {
        const source = `${HEADER}if close > 111 {\nplot(close)\n}`;
        const direct = check(parse(source), source).diagnostics[0]!;
        const helped = run(`${LINE}if up(close) {\nplot(close)\n}`).diagnostics[0]!;
        expect([helped.code, helped.message]).toEqual([direct.code, direct.message]);
    });

    it('a helper that gives one value still decides', () => {
        const body = `${LINE}if up(lastValue(close)) {\nplot(close, title = "yes")\n}`;
        expect(run(body).plots.map((plot) => plot.title)).toEqual(['yes']);
    });
});

describe('budgets', () => {
    it('stops a formula that allocates past its limit', () => {
        const result = run('plot(ema(close, 5))', {
            limits: { ...DEFAULT_LIMITS, allocations: 1 },
        });
        expect(result.diagnostics.map((item) => item.code)).toContain(
            DIAGNOSTIC_CODES.allocationBudget,
        );
    });

    it('stops a formula that runs past its instruction limit', () => {
        const result = run('plot(ema(close, 5))', {
            limits: { ...DEFAULT_LIMITS, instructions: 3 },
        });
        expect(result.diagnostics.map((item) => item.code)).toContain(
            DIAGNOSTIC_CODES.instructionBudget,
        );
    });

    it('stops a formula that plots more than its output limit', () => {
        const result = run('plot(close)\nplot(open)', {
            limits: { ...DEFAULT_LIMITS, outputPoints: 10 },
        });
        expect(result.diagnostics.map((item) => item.code)).toContain(
            DIAGNOSTIC_CODES.outputBudget,
        );
    });

    it('stops a formula that runs past its time limit', () => {
        let clock = 0;
        const result = run('plot(ema(close, 5))', {
            limits: { ...DEFAULT_LIMITS, milliseconds: 1, timeCheckInterval: 1 },
            now: () => (clock += 100),
        });
        expect(result.diagnostics.map((item) => item.code)).toContain(DIAGNOSTIC_CODES.timeBudget);
    });

    it('returns no partial plot when it was stopped', () => {
        const result = run('plot(close)\nplot(open)', {
            limits: { ...DEFAULT_LIMITS, outputPoints: 10 },
        });
        expect(result.plots).toEqual([]);
    });

    it('still reports what it spent before it stopped', () => {
        const result = run('plot(ema(close, 5))', {
            limits: { ...DEFAULT_LIMITS, instructions: 3 },
        });
        expect(result.stats.instructions).toBeGreaterThan(0);
    });
});

describe('what a formula cannot reach', () => {
    it('has no way to name a global, because the instruction set has no such instruction', () => {
        const body = 'plot(close)';
        const { lowered } = build(body);
        const names = JSON.stringify(lowered);
        for (const forbidden of ['globalThis', 'process', 'fetch', 'window', 'require']) {
            expect(names).not.toContain(forbidden);
        }
    });

    it('treats an unknown instruction name as nothing rather than looking it up', () => {
        const { lowered } = build('plot(close)');
        const tampered = {
            ...lowered,
            instructions: [
                { op: 'call' as const, dest: 50, name: 'constructor', args: [], pure: true },
                ...lowered.instructions,
            ],
            registerCount: 60,
        };
        const result = execute(tampered, {
            source: '',
            bars: bars(5),
            params: {},
            limits: DEFAULT_LIMITS,
            now: () => 0,
        });
        expect(result.plots).toHaveLength(1);
    });

    it('does not let a tampered register index reach outside its own frame', () => {
        const { lowered } = build('plot(close)');
        const tampered = {
            ...lowered,
            instructions: [
                ...lowered.instructions,
                { op: 'emit' as const, form: 'plot' as const, args: [9999] },
            ],
        };
        const result = execute(tampered, {
            source: '',
            bars: bars(5),
            params: {},
            limits: DEFAULT_LIMITS,
            now: () => 0,
        });
        expect(result.plots[1]!.values.every((value) => value === null)).toBe(true);
    });
});

describe('the package itself', () => {
    function sources(directory: string): string[] {
        return readdirSync(directory).flatMap((entry) => {
            const path = join(directory, entry);
            if (statSync(path).isDirectory()) return sources(path);
            return path.endsWith('.ts') ? [path] : [];
        });
    }

    const files = sources(join(import.meta.dirname, '..', 'src'));

    /**
     * A file with its comments stripped.
     *
     * The prose explains what the code refuses to do, and naming a thing is not
     * doing it — a scan that reads comments reports the explanation as the
     * offence.
     */
    function strip(text: string): string {
        return text.replaceAll(/\/\*[\s\S]*?\*\//g, ' ').replaceAll(/\/\/.*$/gm, ' ');
    }

    function code(file: string): string {
        return strip(readFileSync(file, 'utf8'));
    }

    const HOST_FACILITY = /\b(process|globalThis|window|document|fetch|require)\b/;

    it('has sources to scan, so an empty scan cannot pass by accident', () => {
        expect(files.length).toBeGreaterThan(8);
    });

    it.each([
        ['eval', /\beval\s*\(/],
        ['new Function', /new\s+Function\s*\(/],
        ['the vm module', /["']node:vm["']|require\(\s*["']vm["']\s*\)/],
        ['a dynamic import', /\bimport\s*\(/],
        ['the Function constructor by name', /\bFunction\s*\[/],
    ])('executes no JavaScript of its own: no %s', (_label, pattern) => {
        const offenders = files.filter((file) => pattern.test(code(file)));
        expect(offenders).toEqual([]);
    });

    it('reaches for no host facility a worker would not have', () => {
        const offenders = files.filter((file) => HOST_FACILITY.test(code(file)));
        expect(offenders).toEqual([]);
    });

    it('would notice a host facility if one appeared, and only in code', () => {
        expect(HOST_FACILITY.test(strip('const x = globalThis.fetch;'))).toBe(true);
        expect(HOST_FACILITY.test(strip('/* a window of bars */'))).toBe(false);
        expect(HOST_FACILITY.test(strip('// explains the window\nconst x = 1;'))).toBe(false);
    });
});
