import { describe, expect, it } from 'vitest';
import {
    compile,
    debug,
    MAX_SEALED_CALLS,
    run,
    type ImportedProgram,
    type RunRequest,
} from '../src/index.js';
import { makeContext } from '../src/builtins/context.js';
import { FUNCTIONS, IMPLEMENTATIONS } from '../src/builtins/registry.js';
import type { BarField } from '../src/ir.js';
import { Budget, DEFAULT_LIMITS } from '../src/runtime/budget.js';

const LENGTH = 20;
const TIMES = Array.from({ length: LENGTH }, (_value, i) => 1_700_000_000_000 + i * 86_400_000);
const column = (of: (i: number) => number) => Array.from({ length: LENGTH }, (_value, i) => of(i));
const BARS = {
    open: column((i) => 100 + i),
    high: column((i) => 103 + i),
    low: column((i) => 98 + i),
    close: column((i) => 101 + i),
    volume: column((i) => 1_000 + i),
    barIndex: column((i) => i),
    time: TIMES,
};

type Imports = Record<string, ImportedProgram>;

function library(source: string, imports: Imports = {}, sealed = false): ImportedProgram {
    const { program, diagnostics } = compile(source);
    if (program === null) throw new Error(`fixture: ${diagnostics[0]?.message ?? '?'}`);
    return {
        lowered: program.lowered,
        inputs: program.inputs,
        imports: new Map(Object.entries(imports)),
        ...(sealed ? { sealed } : {}),
    };
}

const HIDDEN = library(
    `indicator("Hidden")
input src = source(close)
input n = int(1, min = 1, max = 50)
input k = float(1, min = -2, max = 2)
input on = bool(true)
input label = text("x")
plot(iif(on, src * n * k, 0), title = "Line")
plot(src, title = "Raw")`,
    {},
    true,
);

/** Bản mở gọi thẳng `h`, đưa nguyên nguồn nó nhận được. */
const WRAPPER = library(
    'indicator("Open")\nimport hidden@1.0.0 as h\ninput src = source(close)\nplot(h(src))',
    { h: HIDDEN },
);

/** Bộ tham số `HIDDEN` được đếm: thứ người gọi gửi, còn lại là mặc định. */
const counted = (given: object = {}) =>
    JSON.stringify(Object.entries({ k: 1, label: 'x', n: 1, on: 1, src: 'close', ...given }));

const HEAD = 'indicator("Mine")\nimport hidden@1.0.0 as h\nimport open@1.0.0 as w\n';

function call(body: string, request: Partial<RunRequest> = {}) {
    const { program, diagnostics } = compile(HEAD + body);
    if (program === null) throw new Error(`caller: ${diagnostics[0]?.message ?? '?'}`);
    const calls: string[] = [];
    const outcome = run(program, {
        bars: BARS,
        imports: new Map(Object.entries({ h: HIDDEN, w: WRAPPER })),
        onSealedCall: (_program, args) => calls.push(args),
        ...request,
    });
    return { ...outcome, calls, codes: outcome.diagnostics.map((item) => item.code) };
}

/** Dừng hẳn: có mã, không có đường nào, và chương trình ẩn chưa hề được gọi. */
function expectRefused(body: string, request: Partial<RunRequest> = {}): void {
    const { codes, plots, calls } = call(body, request);
    expect({ codes, plots, calls }, body).toEqual({ codes: ['FL5001'], plots: [], calls: [] });
}

describe('what a hidden indicator accepts as a series', () => {
    it('an impulse cannot be passed in', () => {
        expectRefused('plot(close)\nplot(h(iif(barIndex == 5, 1, 0)))');
        expectRefused('plot(close)\nplot(w(iif(barIndex == 5, 1, 0)))');
    });

    it('a constant, barIndex, time or an average cannot be passed for a source', () => {
        for (const source of [
            '1',
            'true',
            '0 / 0',
            '"close"',
            'barIndex',
            'timestamp()',
            'sma(close, 1)',
            'close + 0',
            'close[0]',
            '-close',
            'iif(true, close, close)',
            'nz(close)',
            'lastValue(close)',
            'bbands(close, 5)',
            'bbands(close, 5).middle',
            'colorWhen(close > 0, "red", "blue")',
        ]) {
            expectRefused(`plot(h(${source}))`);
            expectRefused(`plot(h(n = 2, src = ${source}))`);
        }
    });

    it('no other name for it helps', () => {
        for (const body of [
            'f = h\nx = close + 0\nplot(f(x))',
            'f = h.raw\nplot(f(close + 0))',
            'fn g(ind, x) = ind.raw(x)\nplot(g(h, close + 0))',
            'fn g(x) = x * 1\nplot(h(g(close)))',
            'fn g(x) {\n  y = x[0]\n  y\n}\nplot(h(g(close)))',
            // Cái cuối cùng thắng, nên phải kiểm cái được buộc vào chứ không phải cái đầu.
            'plot(h(src = close, src = close + 0))',
            'input on = bool(true)\nif on {\n  plot(h(close + 0))\n}',
            // Kết quả của một chỉ báo ẩn không phải dãy giá, kể cả khi nó vẽ lại đúng `close`.
            'x = w(close + 0)\nplot(x)',
            'plot(w(barIndex))',
        ]) {
            expectRefused(body);
        }
        const { codes, calls } = call('plot(h(h.raw(close)))');
        expect({ codes, calls }).toEqual({ codes: ['FL5001'], calls: [counted()] });
    });

    it('neither does an input of the caller', () => {
        const input = 'input s = source(close)\nplot(h(s))';
        for (const s of ['time', 'barIndex', '@other', 'gone']) {
            expectRefused(input, { params: { s }, series: { '@other': BARS.close } });
        }
        expectRefused('input s = source(close + 0)\nplot(h(s))');
        expect(call(input, { params: { s: 'high' } }).calls).toEqual([counted({ src: 'high' })]);
    });

    it("another instrument's price is refused, even this one's own read back", () => {
        const foreign = { SELF: { ...BARS } };
        expect(call('plot(foreign("SELF", close))', { foreign }).plots[0]!.values).toEqual(
            BARS.close,
        );
        expectRefused('plot(h(foreign("SELF", close)))', { foreign });
    });

    it('a series given to two inputs of one name must suit both', () => {
        const both = library(
            'indicator("B")\ninput on = bool(true)\nif on {\ninput a = source(close)\nplot(a)\n} else {\ninput a = int(1)\nplot(a)\n}',
            {},
            true,
        );
        const imports = new Map([['h', both]]);
        expect(both.inputs.map((input) => input.name)).toEqual(['on', 'a', 'a']);
        expectRefused('plot(h(a = close))', { imports });
        expectRefused('plot(h(a = 1))', { imports });
    });

    it('close passes, also through an open wrapper and a nested sealed one', () => {
        for (const field of ['open', 'high', 'low', 'close', 'volume'] as const) {
            const direct = call(`x = ${field}\nplot(h(x))`);
            expect(direct.codes).toEqual([]);
            expect(direct.plots[0]!.values).toEqual(BARS[field]);
        }

        const nested = library(
            'indicator("N")\nimport hidden@1.0.0 as h\ninput src = source(high)\nplot(h(src))',
            { h: HIDDEN },
            true,
        );
        const imports = new Map([
            ['w', WRAPPER],
            ['h', nested],
        ]);
        const outcome = call('plot(w(low))\nplot(h(open))\nplot(h())', { imports });
        expect(outcome.codes).toEqual([]);
        expect(outcome.plots.map((plot) => plot.values)).toEqual([BARS.low, BARS.open, BARS.high]);
        expect(outcome.calls).toEqual([
            counted({ src: 'low' }),
            '[["src","open"]]',
            counted({ src: 'open' }),
            '[["src","high"]]',
            counted({ src: 'high' }),
        ]);
    });
});

/**
 * Luật dãy giá nhận theo chính mảng, nên nó chỉ đúng khi không hàm dựng sẵn nào trả lại mảng
 * đầu vào (dãy tính ra sẽ lọt) hay ghi vào đó (dãy giá sẽ mang thứ khác).
 */
describe('no built-in hands back or writes into a series it was given', () => {
    it.each([...IMPLEMENTATIONS.keys()])('%s', (name) => {
        const types = FUNCTIONS.get(name)!.parameters.map((parameter) => parameter.type.kind);
        for (const length of [1, 3]) {
            const bars = Object.fromEntries(
                Object.entries(BARS).map(([field, values]) => [field, Float64Array.from(values)]),
            ) as Record<BarField, Float64Array>;
            const given = [Float64Array.from(BARS.high), Float64Array.from(BARS.low), bars.close];
            const context = makeContext(LENGTH, bars, new Budget(DEFAULT_LIMITS, () => 0));

            const args = types.map((kind, i) => (kind === 'series' ? given[i % 3]! : length));
            const result = IMPLEMENTATIONS.get(name)!(context, args, ['SELF', 'close', null]);

            const parts = result instanceof Float64Array ? [result] : Object.values(result);
            for (const part of parts)
                expect([...given, ...Object.values(bars)]).not.toContain(part);
            expect(given.map((series) => [...series])).toEqual([BARS.high, BARS.low, BARS.close]);
            for (const [field, series] of Object.entries(bars)) {
                expect([...series]).toEqual(BARS[field as BarField]);
            }
        }
    });
});

describe('what a hidden indicator accepts as a number', () => {
    it('numbers outside the declared bounds are refused', () => {
        for (const args of [
            'n = 0',
            'n = 51',
            'n = 1.5',
            'n = 0 / 0',
            'k = -2.001',
            'k = 2.001',
            'k = 1 / 0',
            'on = 0.5',
            'on = 2',
            'on = -1',
        ]) {
            expectRefused(`plot(h(${args}))`);
        }
        const free = library('indicator("F")\ninput n = int(1)\nplot(n)', {}, true);
        const imports = new Map([['h', free]]);
        expectRefused('plot(h(0 / 0))', { imports });
        expect(call('plot(h(-7))', { imports }).codes).toEqual([]);
    });

    it('the bounds themselves are allowed', () => {
        const { codes, plots } = call(
            'plot(h(n = 50, k = -2, on = 1))\nplot(h(n = 1, k = 0.5))\nplot(h(on = false))',
        );
        expect(codes).toEqual([]);
        expect(plots.map((plot) => plot.values[0])).toEqual([-10_100, 50.5, 0]);
    });

    it('a series cannot stand in for a number', () => {
        for (const args of ['n = close', 'k = volume', 'on = close > 0', 'n = barIndex']) {
            expectRefused(`plot(h(${args}))`);
        }
    });

    it('nothing can be passed for a text', () => {
        for (const label of ['"y"', '1', 'close']) expectRefused(`plot(h(label = ${label}))`);
    });
});

describe('how often a run may call hidden indicators', () => {
    it('the ninth call stops the run, counted across nesting', () => {
        expect(MAX_SEALED_CALLS).toBe(8);
        // Tám lời gọi vào `h`: bốn trực tiếp, bốn nằm trong bản mở.
        const eight = 'plot(h())\nplot(w())\n'.repeat(4);
        expect(call(eight)).toMatchObject({ codes: [], calls: { length: 8 } });

        for (const ninth of ['plot(h())', 'plot(w())', 'h()']) {
            const { codes, plots, calls } = call(eight + ninth);
            expect({ codes, plots, calls: calls.length }).toEqual({
                codes: ['FL5002'],
                plots: [],
                calls: 8,
            });
        }
    });

    it('starts again with every run', () => {
        for (let i = 0; i < 3; i += 1) expect(call('plot(h())\n'.repeat(8)).codes).toEqual([]);
    });
});

/**
 * Đốt sẵn một lượng ngân sách rồi gọi `h()`: chạy được hay không cho biết `h` tốn bao nhiêu, và
 * dò nhị phân ra đúng số lệnh, từ đó ra độ dài cửa sổ. Nên người gọi chỉ trả cho dãy nó nhận.
 */
describe('what a hidden indicator costs its caller', () => {
    const hidden = (body: string, imports: Imports = {}) =>
        library(`indicator("H")\n${body}`, imports, true);
    /** Đường đầu tiên luôn bằng 0 ở mọi nến, nên kết quả không phân biệt được chúng. */
    const window = (n: number) => `plot(nz(iif(sma(close, ${n}) > 1000000, 1, 0)))`;
    const busy = `${window(9)}
${Array.from({ length: 6 }, (_v, i) => `plot(ema(close, ${i + 2}), title = "p${i}")`).join('\n')}
plotShape(close > open)
fill(low, high)
hline(5)
column("c", close)
buy(close > 0)`;
    const PROGRAMS = [window(3), window(7), busy].map((body) => hidden(body));

    /** Mọi đường đưa tới một chương trình ẩn. */
    const ROUTES: [name: string, imports: (h: ImportedProgram) => Map<string, ImportedProgram>][] =
        [
            ['directly', (h) => new Map([['h', h]])],
            [
                'through an open wrapper',
                (h) =>
                    new Map([
                        ['h', library('indicator("O")\nimport h@1.0.0 as h\nplot(h())', { h })],
                    ]),
            ],
            [
                'through a hidden program',
                (h) => new Map([['h', hidden('import h@1.0.0 as h\nplot(h())', { h })]]),
            ],
        ];

    /** Đủ nặng để trần của người gọi luôn cao hơn cái chương trình ẩn tự dùng. */
    const BURN = `${'plot(sma(close, 10) + sma(open, 10))\n'.repeat(20)}plot(h())`;
    const outcome = (h: ImportedProgram, route: (typeof ROUTES)[number][1], request = {}) => {
        const { elapsedMs: _elapsed, ...rest } = call(BURN, { imports: route(h), ...request });
        return rest;
    };

    it.each(ROUTES)('is the same for every program with the same output, %s', (_name, route) => {
        const [first, ...others] = PROGRAMS.map((h) => outcome(h, route));
        expect(first!.codes).toEqual([]);
        for (const other of others) expect(other).toEqual(first);
    });

    it.each(
        ROUTES.flatMap(([name, route]) =>
            (['instructions', 'allocations', 'outputPoints'] as const).map(
                (limit) => [name, limit, route] as const,
            ),
        ),
    )('stops at the same budget, %s: %s', (_name, limit, route) => {
        const smallest = PROGRAMS.map((h) => {
            let [stops, passes] = [0, 1_000_000];
            while (passes - stops > 1) {
                const middle = Math.floor((stops + passes) / 2);
                const { codes } = outcome(h, route, { budget: { [limit]: middle } });
                if (codes.length === 0) passes = middle;
                else stops = middle;
            }
            // Ngay dưới trần thì chính người gọi bị dừng, và mọi thứ nhìn thấy đều như nhau.
            return { passes, below: outcome(h, route, { budget: { [limit]: stops } }) };
        });
        expect(smallest[0]!.passes).toBe(outcome(PROGRAMS[0]!, route).stats[limit]);
        for (const other of smallest) expect(other).toEqual(smallest[0]);
    });

    it('is the same whether or not it has the plot that was asked for', () => {
        const route = ROUTES[0]![1];
        const has = hidden(`${window(3)}\nplot(close / 0, title = "extra")`);
        const [without, empty] = [PROGRAMS[0]!, has].map((h) =>
            call('x = h.extra()\nplot(x)', { imports: route(h) }),
        );
        expect(without!.stats).toEqual(empty!.stats);
        expect(without!.plots).toEqual(empty!.plots);
    });

    it.each(ROUTES)('says nothing about which limit of its own it ran into, %s', (_name, route) => {
        const heavy = {
            instructions: `plot(${Array(10).fill('sma(close, 10)').join(' + ')})`,
            allocations: `plot(${Array(40).fill('close').join(' + ')})`,
            outputPoints: 'plot(close)\n'.repeat(30),
        };
        const budget = { instructions: 900, allocations: 30, outputPoints: 500 };
        const seen = Object.entries(heavy).map(([limit, body]) => {
            const { elapsedMs: _elapsed, ...rest } = call('plot(h())', {
                imports: route(hidden(body)),
                // Chỉ một trần là thấp: chắc chắn nó dừng vì đúng trần đó.
                budget: { [limit]: budget[limit as keyof typeof budget] },
            });
            return rest;
        });
        expect(seen[0]!.diagnostics).toEqual([
            expect.objectContaining({
                code: 'FL4001',
                message: 'This formula ran too long and was stopped.',
                start: { line: 1, column: 1, offset: 0 },
                end: { line: 1, column: 1, offset: 0 },
            }),
        ]);
        expect(seen[0]!.plots).toEqual([]);
        for (const other of seen) expect(other).toEqual(seen[0]);
    });

    it('still runs on the clock of the whole run', () => {
        let time = 0;
        const limits = { ...DEFAULT_LIMITS, milliseconds: 10, timeCheckInterval: 1 };
        const budget = new Budget(limits, () => time);
        time = 20;
        expect(() => budget.forSealed().forSealed().step()).toThrow('FL4004');
    });
});

describe('what the host is told', () => {
    it('each call reports every input, sorted, the defaults filled in', () => {
        const { calls } = call(`plot(h(high, 3, 1.5))
plot(h(on = false, n = 2, src = low, nosuch = 9))
plot(h.raw())`);
        expect(calls).toEqual([
            '[["k",1.5],["label","x"],["n",3],["on",1],["src","high"]]',
            '[["k",1],["label","x"],["n",2],["on",0],["src","low"]]',
            '[["k",1],["label","x"],["n",1],["on",1],["src","close"]]',
        ]);
    });

    it('a default sent by hand is the same set as one left out', () => {
        const { calls } = call(
            'plot(h())\nplot(h(close))\nplot(h(n = 1))\nplot(h(close, 1, 1, true))',
        );
        expect(new Set(calls)).toEqual(new Set([counted()]));
    });

    it('a default that is not one plain value counts as unknown', () => {
        const odd = library(
            'indicator("O")\ninput on = bool(true)\ninput k = float(1 + 1)\nif on {\ninput n = int(1)\nplot(n)\n} else {\ninput n = int(2)\nplot(n)\n}',
            {},
            true,
        );
        const imports = new Map([['h', odd]]);
        expect(call('plot(h())\nplot(h(n = 2))', { imports }).calls).toEqual([
            '[["k",null],["n",null],["on",1]]',
            '[["k",null],["n",2],["on",1]]',
        ]);
    });

    it('names the program that was called, before it runs', () => {
        const seen: ImportedProgram[] = [];
        const { codes } = call('plot(w())', {
            onSealedCall: (program) => seen.push(program),
            budget: { outputPoints: 0 },
        });
        expect(seen).toEqual([HIDDEN]);
        expect(seen[0]).toBe(HIDDEN);
        expect(codes).toEqual(['FL4001']);
    });

    it("the position is the caller's own line, and 0 inside a library program", () => {
        const at = (body: string) => {
            const [found] = call(body).diagnostics;
            return { code: found!.code, start: found!.start.offset, end: found!.end.offset };
        };
        const line = 'plot(h(close + 0))';
        const start = `${HEAD}x = 1\n`.length;
        expect(at(`x = 1\n${line}\ny = 2`)).toEqual({
            code: 'FL5001',
            start,
            end: start + line.length,
        });
        expect(at('x = 1\nplot(w(close + 0))')).toEqual({ code: 'FL5001', start: 0, end: 0 });

        const eight = 'h()\n'.repeat(8);
        expect(at(`${eight}plot(h())`)).toMatchObject({
            code: 'FL5002',
            start: (HEAD + eight).length,
        });
        expect(at(`${eight}plot(w())`)).toEqual({ code: 'FL5002', start: 0, end: 0 });
    });

    it('a series where one value is needed points at the outermost call, but at nothing past a hidden program', () => {
        const line = 'plot(w(close))';
        const at = (w: ImportedProgram) => {
            const { diagnostics } = call(`x = 1\n${line}\ny = 2`, { imports: new Map([['w', w]]) });
            expect(diagnostics.map((item) => item.code)).toEqual(['FL3001']);
            return [diagnostics[0]!.start.offset, diagnostics[0]!.end.offset];
        };
        const start = `${HEAD}x = 1\n`.length;
        const outermost = [start, start + line.length];

        const length = library('indicator("L")\ninput n = int(3)\nplot(sma(close, n))');
        const through = (i: ImportedProgram) =>
            library(
                'indicator("T")\nimport inner@1.0.0 as i\ninput n = int(3)\nx = 1\nplot(i(n))',
                { i },
            );
        expect(at(length)).toEqual(outermost);
        expect(at(through(length))).toEqual(outermost);
        expect(at(through(through(length)))).toEqual(outermost);

        // Chỉ báo ẩn không nhận dãy nào cho `n`, nên lỗi phải nằm sẵn trong mã của nó.
        const FAULTY =
            'indicator("F")\ninput src = source(close)\nfn up(x) = x > 0\nif up(src) {\nplot(src)\n}';
        const open = library(FAULTY);
        const pass =
            'indicator("P")\nimport inner@1.0.0 as i\ninput src = source(close)\nplot(i(src))';
        const hidden = library(FAULTY, {}, true);
        const hiddenOverOpen = library(pass, { i: open }, true);
        expect(at(library(pass, { i: open }))).toEqual(outermost);
        for (const each of [hidden, hiddenOverOpen]) {
            expect(at(each)).toEqual([0, 0]);
            expect(at(library(pass, { i: each }))).toEqual([0, 0]);
        }
    });
});

describe('everything else', () => {
    it('an unsealed import behaves as before', () => {
        const { sealed: _sealed, ...open } = HIDDEN;
        const imports = new Map([['h', open]]);
        const body = 'plot(h(iif(barIndex == 5, 1, 0), 99, on = 0.5))\n'.repeat(9);
        const { codes, plots, calls } = call(body, { imports });
        expect({ codes, calls }).toEqual({ codes: [], calls: [] });
        expect(plots).toHaveLength(9);
        expect(plots[8]!.values).toEqual(column((i) => (i === 5 ? 99 : 0)));
    });

    it('a debug session ends at the refused call', () => {
        const { program } = compile(`${HEAD}x = h(close + 0)\nplot(x)`);
        const session = debug(program!, { bars: BARS, imports: new Map([['h', HIDDEN]]) });
        session.finish();
        expect(session.finished).toBe(true);
        expect(session.valueOf('x', 0)).toBeNull();
    });
});
