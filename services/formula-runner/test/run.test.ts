import { performance } from 'node:perf_hooks';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MAX_SOURCE_BYTES } from '../../../src/terminal/formula/protocol';
import { encodeWithin, MAX_REPLY_BYTES, runBytes, runJob, type RunBody } from '../src/run';
import { bodyOf, longHistory, stored } from './fixtures/programs';

afterEach(() => vi.restoreAllMocks());

const run = (over: Partial<RunBody>) => runJob(bodyOf(over));
/** Chạy một phiên bản đã đăng, một mình. */
const runStored = (source: string, over: Partial<RunBody> = {}, sealed = false) =>
    run({ programs: [stored(1, source, { sealed })], ...over });
const draft = (source: string, imports: { alias: string; id: number }[] = []) => ({
    root: { source, imports },
});

function accepted(reply: ReturnType<typeof runJob>) {
    if (!reply.ok) throw new Error(JSON.stringify(reply));
    return reply;
}

const refused = (reason: string, more: object = {}) => ({
    ok: false,
    reason,
    sealedCalls: [],
    ...more,
});

const HIDDEN = `indicator("Hidden")
input src = source(close)
input n = int(5, min = 1, max = 50)
input on = bool(true)
plot(iif(on, sma(src, n) * 0.7391, 0), title = "Line")`;
const hidden = (id: number, over = {}) => stored(id, HIDDEN, { sealed: true, ...over });
/** Một lượt gọi `HIDDEN`, đếm theo cả bộ tham số: chỗ không gửi là mặc định. */
const tried = (given: object, id = 7) => ({
    id,
    args: JSON.stringify(Object.entries({ n: 5, on: 1, src: 'close', ...given })),
});
const CALLER = 'indicator("Mine")\nimport hidden@1.0.0 as h\n';
const BIND = [{ alias: 'h', id: 7 }];

describe('a stored program', () => {
    it('needs no source', () => {
        const reply = accepted(runStored('indicator("A")\nplot(close)'));
        expect(reply.result.output.plots[0]!.values).toHaveLength(700);
        expect(reply.result.times).toHaveLength(700);
        expect(reply.result.causal).toBe(true);
        expect(reply.sealedCalls).toEqual([]);
    });

    it('says when a later bar can change it, however deep the reason is', () => {
        const last = 'indicator("L")\ninput src = source(close)\nplot(lastValue(src))';
        const deep = [
            stored(1, 'indicator("A")\nimport b@1.0.0 as b\nplot(b(close))', {
                imports: [{ alias: 'b', id: 2 }],
            }),
            stored(2, last),
        ];
        expect(accepted(run({ programs: deep })).result.causal).toBe(false);
    });

    it('that fails decoding is FAILED, not a crash', () => {
        const good = stored(1, 'indicator("A")\nplot(close)');
        const endless = Array.from({ length: 9_000 }, (_, i) => ({
            ...good,
            id: i + 1,
            imports: [{ alias: 'x', id: i + 2 }],
        }));
        const cases: unknown[] = [
            [],
            [{ ...good, ir: null }],
            [{ ...good, ir: { instructions: [{ op: 'eval' }] } }],
            [{ ...good, imports: [{ alias: 'x', id: 99 }] }],
            [{ ...good, imports: [{ alias: 'x', id: 1 }] }],
            [{ ...good, imports: null }],
            [null],
            endless,
        ];
        for (const programs of cases) {
            expect(run({ programs: programs as RunBody['programs'] })).toEqual(refused('FAILED'));
        }
    });

    it('calling an import nobody supplied is FAILED, not a silent gap', () => {
        const calls = (body: string) => `indicator("A")\nimport x@1.0.0 as x\n${body}`;
        const sources = [
            calls('plot(x(close))'),
            calls('plot(x.signal(close))'),
            calls('input on = bool(false)\nif on {\n  plot(x(close))\n}'),
        ];
        const inner = stored(2, 'indicator("B")\ninput s = source(close)\nplot(s)');
        for (const source of sources) {
            const bound = { imports: [{ alias: 'x', id: 2 }] };
            const programs = (over: object) => [stored(1, source, over), inner];
            expect(run({ programs: programs({}) }), source).toEqual(refused('FAILED'));
            expect(run({ programs: programs({ imports: [{ alias: 'xx', id: 2 }] }) })).toEqual(
                refused('FAILED'),
            );
            expect(run({ programs: programs(bound) }).ok, source).toBe(true);
            // Cả khi nó nằm dưới một bản nháp hợp lệ.
            const top = draft('indicator("M")\nimport a@1.0.0 as a\nplot(a())', [
                { alias: 'a', id: 1 },
            ]);
            expect(run({ ...top, programs: programs({}) })).toEqual(refused('FAILED'));
        }
    });

    it('bars that make no sense are FAILED, no bars at all are not', () => {
        const source = 'indicator("A")\nplot(close)';
        const bars = { unit: 'VND', bars: [{ date: 5 }] } as unknown as RunBody['bars'];
        expect(runStored(source, { bars })).toEqual(refused('FAILED'));
        const none = accepted(runStored(source, { bars: { unit: 'VND', bars: [] } }));
        expect(none.result).toMatchObject({ times: [], output: { plots: [{ values: [] }] } });
    });
});

describe('an outline', () => {
    const SOURCE = `indicator("O")
input top = int(70)
c = colorWhen(close > 0, "red", "blue")
plot(close * 3, title = "Line", colors = c)
fill(low, high, title = "Band")
hline(top, title = "Top")
plotShape(close > 0, title = "Mark", text = "x")
column("Col", close)
buy(close > 0)`;

    it('carries shape but no values', () => {
        const { result } = accepted(runStored(SOURCE, { bars: null, params: { top: 80 } }));
        expect(result).toMatchObject({
            times: [],
            causal: true,
            output: {
                plots: [{ title: 'Line', values: [null], colors: [null] }],
                fills: [{ title: 'Band', lower: [null], upper: [null] }],
                levels: [{ title: 'Top', level: 80 }],
                shapes: [{ title: 'Mark', points: [] }],
                columns: [{ name: 'Col', values: [null] }],
                buy: [false],
                sell: null,
            },
        });
    });
});

describe('params', () => {
    const SOURCE = `indicator("P")
input n = int(14, min = 2, max = 50)
input k = float(1, min = -2, max = 2)
input on = bool(true)
input label = text("x")
input src = source(close)
input free = close + 1
input zero = int(0, min = 1)
plot(src * n * k)`;
    const reasons = (params: Record<string, unknown>) => {
        const reply = runStored(SOURCE, { params });
        return reply.ok ? 'ok' : reply.reason;
    };

    it('inside the declared bounds are used', () => {
        const values = (params: Record<string, unknown>) =>
            accepted(runStored(SOURCE, { params })).result.output.plots[0]!.values;
        expect(values({ n: 20, src: 'high' })).not.toEqual(values({}));
        for (const good of [
            { n: 2 },
            { n: 50, k: -2 },
            { k: 0.25, on: false, label: 'Chữ' },
            // Mặc định của tác giả nằm ngoài giới hạn của chính nó: gửi lại nó không phải là dò.
            { zero: 0 },
        ])
            expect(reasons(good), JSON.stringify(good)).toBe('ok');
    });

    it('outside the declared bounds are refused', () => {
        for (const bad of [
            { n: 1 },
            { n: 51 },
            { n: 2.5 },
            { n: '14' },
            { n: true },
            { n: null },
            { n: [14] },
            { k: 2.0001 },
            { on: 1 },
            { on: 'true' },
            { label: 5 },
            { src: 5 },
            { free: 1 },
            { zero: -1 },
            { nope: 1 },
            { constructor: 1 },
            { n: 14, other: 1 },
        ])
            expect(reasons(bad), JSON.stringify(bad)).toBe('PARAMS');
        const proto = JSON.parse('{"__proto__":1}');
        expect(runJob({ ...bodyOf({ programs: [stored(1, SOURCE)] }), params: proto })).toEqual(
            refused('PARAMS'),
        );
    });

    it('text is bounded: it comes back in the calls of a hidden root', () => {
        expect(reasons({ label: 'x'.repeat(200) })).toBe('ok');
        expect(reasons({ label: 'x'.repeat(201) })).toBe('PARAMS');
    });

    it('barIndex is not a price source', () => {
        for (const src of ['open', 'high', 'low', 'close', 'volume'])
            expect(reasons({ src }), src).toBe('ok');
        for (const src of ['barIndex', 'time', '@other', 'Close', ''])
            expect(reasons({ src }), src).toBe('PARAMS');
    });

    it('must suit every input that shares the name', () => {
        const twice = `indicator("T")
input on = bool(true)
if on {
  input n = int(5, max = 10)
  plot(sma(close, n))
} else {
  input n = int(5, max = 20)
  plot(ema(close, n))
}`;
        const reason = (n: number) => runStored(twice, { params: { n } });
        expect(reason(10).ok).toBe(true);
        expect(reason(15)).toEqual(refused('PARAMS'));
    });
});

describe('errors', () => {
    it("point at the caller's own line, library errors at nothing", () => {
        const at = (code: string, line: number, column: number) => ({ at: { code, line, column } });
        const called = (count: number) =>
            Array.from({ length: count }, (_, i) => tried({ n: i + 1 }));
        const programs = [
            hidden(7),
            stored(
                8,
                'indicator("Open")\nimport hidden@1.0.0 as h\ninput src = source(close)\nplot(h(src))',
                { imports: BIND },
            ),
        ];
        const own = (body: string) => run({ ...draft(CALLER + body, BIND), programs });
        expect(own('plot(h(close + 1))')).toEqual(refused('ARGUMENT', at('FL5001', 3, 1)));
        // Lần thử nào đã chạy tới chỉ báo ẩn cũng phải được báo, để nơi gọi đếm.
        expect(own('plot(h(close, 1))\nplot(h(close + 1))')).toEqual(
            refused('ARGUMENT', { ...at('FL5001', 4, 1), sealedCalls: called(1) }),
        );
        const nine = Array.from({ length: 9 }, (_, i) => `plot(h(close, ${i + 1}))`).join('\n');
        expect(own(nine)).toEqual(
            refused('CALLS', { ...at('FL5002', 11, 1), sealedCalls: called(8) }),
        );

        const wrapped = 'indicator("M")\nimport open@1.0.0 as w\nplot(w(close + 1))';
        expect(run({ ...draft(wrapped, [{ alias: 'w', id: 8 }]), programs })).toEqual(
            refused('ARGUMENT'),
        );
        // Gốc là một phiên bản đã đăng: người gọi không có dòng nào để chỉ vào.
        const published = stored(9, `${CALLER}plot(h(close + 1))`, { imports: BIND });
        expect(run({ root: { programId: 9 }, programs: [...programs, published] })).toEqual(
            refused('ARGUMENT'),
        );
    });

    it('in a draft that does not compile or link say where', () => {
        expect(run(draft('indicator("X")\nplot(nope)'))).toEqual(
            refused('SOURCE', { at: { code: 'FL2001', line: 2, column: 6 } }),
        );
        expect(run(draft(`${CALLER}plot(h(close))`))).toMatchObject({
            reason: 'SOURCE',
            at: { code: 'FL2001', line: 2 },
        });
    });

    it("a fault only the run can see points at the caller's own line, a stored one at nothing", () => {
        const source = 'indicator("X")\nfn g(x) {\nif x > 0 {\nplot(x)\n}\nx\n}\nplot(g(close))';
        const reply = run(draft(source));
        expect(reply).toMatchObject({ ok: false, reason: 'SOURCE', at: { code: 'FL3001' } });
        expect(runStored(source)).toEqual(refused('FAILED'));
    });

    it('a series given to an open library for one number points at the call, a hidden one at nothing', () => {
        const caller = `${CALLER}plot(h(close))`;
        const calling = (library: string, sealed: boolean) =>
            run({ ...draft(caller, BIND), programs: [stored(7, library, { sealed })] });
        const length = 'indicator("L")\ninput n = int(3)\nplot(sma(close, n))';
        expect(calling(length, false)).toEqual(
            refused('SOURCE', { at: { code: 'FL3001', line: 3, column: 1 } }),
        );
        const faulty =
            'indicator("F")\ninput src = source(close)\nfn up(x) = x > 0\nif up(src) {\nplot(src)\n}';
        expect(calling(faulty, true)).toEqual(
            refused('FAILED', { sealedCalls: [{ id: 7, args: '[["src","close"]]' }] }),
        );
        // Gốc là một phiên bản đã đăng: người gọi không có dòng nào để chỉ vào.
        const programs = [stored(7, length), stored(9, caller, { imports: BIND })];
        expect(run({ root: { programId: 9 }, programs })).toEqual(refused('FAILED'));
    });

    it('a draft over the limit is refused before it is compiled', () => {
        const big = `indicator("X")\nplot(close)\n//${'ế'.repeat(MAX_SOURCE_BYTES / 2)}`;
        expect(run(draft(big))).toEqual(
            refused('SOURCE', { at: { code: 'FL2004', line: 1, column: 1 } }),
        );
    });

    it('a formula over its budget is HEAVY, with no position', () => {
        const lines = Array.from({ length: 600 }, (_, i) => `plot(close + ${i})`);
        const source = `indicator("X")\n${lines.join('\n')}`;
        expect(run(draft(source))).toEqual(refused('HEAVY'));
        expect(runStored(source)).toEqual(refused('HEAVY'));

        const after = `${CALLER}plot(h(close, 3))\n${lines.join('\n')}`;
        const own = { id: 1, args: '[]' };
        const called = tried({ n: 3 });
        const programs = [hidden(7), stored(1, after, { sealed: true, imports: BIND })];
        expect(run({ ...draft(after, BIND), programs })).toEqual(
            refused('HEAVY', { sealedCalls: [called] }),
        );
        expect(run({ programs })).toEqual(refused('HEAVY', { sealedCalls: [own, called] }));
    });
});

describe('hidden programs', () => {
    it('sealed calls come back with their version ids, a hidden root first', () => {
        const root = `indicator("Root")
import hidden@1.0.0 as h
input src = source(close)
input n = int(3)
input on = bool(true)
plot(h(src, n))
plot(h(high, 9, false))`;
        const programs = [stored(1, root, { sealed: true, imports: BIND }), hidden(7)];
        const reply = accepted(run({ programs, params: { src: 'low', on: false } }));
        expect(reply.sealedCalls).toEqual([
            { id: 1, args: '[["n",3],["on",0],["src","low"]]' },
            tried({ n: 3, src: 'low' }),
            tried({ n: 9, on: 0, src: 'high' }),
        ]);
    });

    it('the same settings are one try, whether the defaults are sent or left out', () => {
        const calls = (params: RunBody['params']) =>
            run({ programs: [hidden(1)], params }).sealedCalls;
        for (const params of [{}, { n: 5 }, { on: true }, { src: 'close', n: 5, on: true }])
            expect(calls(params)).toEqual([tried({}, 1)]);
        for (const params of [{ n: 9 }, { n: 9, src: 'close' }])
            expect(calls(params)).toEqual([tried({ n: 9 }, 1)]);
    });

    it('are held to the same rules inside an open wrapper, and when the flag is missing', () => {
        const wrapper = `indicator("W")
import hidden@1.0.0 as h
input x = source(close)
plot(h(x))`;
        const programs = (inner: object) => [
            stored(8, wrapper, { imports: BIND }),
            { ...hidden(7), ...inner },
        ];
        const impulse = 'indicator("M")\nimport w@1.0.0 as w\nplot(w(iif(barIndex == 500, 1, 0)))';
        for (const inner of [{}, { sealed: undefined }]) {
            const body = {
                ...draft(impulse, [{ alias: 'w', id: 8 }]),
                programs: programs(inner) as RunBody['programs'],
            };
            expect(run(body)).toEqual(refused('ARGUMENT'));
        }
        const open = run({
            ...draft(impulse, [{ alias: 'w', id: 8 }]),
            programs: programs({ sealed: false }),
        });
        expect(open.ok).toBe(true);
    });

    it('nothing in a reply tells two formulas with the same picture apart', () => {
        const build = (length: number, extra: string) =>
            stored(
                7,
                `indicator("H")\nbimat_9f2c = sma(close, ${length}) * 0.7391\nplot(iif(bimat_9f2c > 0, 0, 0), title = "Line")${extra}`,
                { sealed: true },
            );
        const call = (program: ReturnType<typeof build>) => {
            const bytes = runBytes(
                Buffer.from(
                    JSON.stringify(
                        bodyOf({
                            ...draft(`${CALLER}plot(nz(h()))\nbuy(close > open)`, BIND),
                            programs: [program],
                        }),
                    ),
                ),
            );
            return bytes!.toString();
        };
        const plain = call(build(37, ''));
        expect(plain).toBe(call(build(113, '\nplot(ema(high, 77), title = "Other")')));
        expect(JSON.parse(plain).ok).toBe(true);
        expect(plain).not.toMatch(/bimat|0\.7391|stats|elapsed|instructions/);
    });

    it('as the root keep their signals to themselves', () => {
        const source = 'indicator("S")\nplot(close)\nbuy(close > open)\nsell(close < open)';
        const signals = (sealed: boolean) => {
            const { buy, sell, filter } = accepted(runStored(source, {}, sealed)).result.output;
            return [buy, sell, filter];
        };
        expect(signals(true)).toEqual([null, null, null]);
        expect(signals(false)[0]).toHaveLength(700);
        const outline = accepted(runStored(source, { bars: null }, true));
        expect(outline.result.output).toMatchObject({ buy: null, sell: null, filter: null });
    });

    it('inside an open wrapper leave the signals of the wrapper, and only those', () => {
        const inner = 'indicator("H")\nplot(close)\nbuy(close > open)\nfilter(close > 0)';
        const caller = `${CALLER}plot(h())\nsell(close < open)`;
        const programs = [stored(7, inner, { sealed: true }), stored(8, caller, { imports: BIND })];
        const alone = accepted(runStored('indicator("S")\nsell(close < open)'));
        for (const body of [{ root: { programId: 8 } }, draft(caller, BIND)]) {
            const { output } = accepted(run({ ...body, programs })).result;
            expect(output.sell).toEqual(alone.result.output.sell);
            expect(output.sell).toContain(true);
            expect([output.buy, output.filter]).toEqual([null, null]);
        }
    });
});

describe('runBytes', () => {
    const bytes = (body: unknown) => Buffer.from(JSON.stringify(body));
    const good = () => bodyOf({ programs: [stored(1, 'indicator("A")\nplot(close)')] });

    it('answers the same JSON as runJob', () => {
        expect(runBytes(bytes(good()))!.toString()).toBe(JSON.stringify(runJob(good())));
    });

    it('refuses a body of the wrong shape', () => {
        const wrong: unknown[] = [
            null,
            [],
            {},
            ...[
                { root: null },
                { root: {} },
                { root: { source: 1, imports: [] } },
                { root: { source: '' } },
                { programs: {} },
                { params: null },
                { params: [] },
                { timeframe: '1H' },
                { timeframe: '1w' },
                { timeframe: '99M' },
                { bars: [] },
                { bars: { unit: 'USD', bars: [] } },
                { bars: { unit: 'VND' } },
            ].map((over) => ({ ...good(), ...over })),
        ];
        for (const body of wrong) expect(runBytes(bytes(body)), JSON.stringify(body)).toBeNull();
        expect(runBytes(Buffer.from('{"root": bi_mat'))).toBeNull();
        expect(runBytes(Buffer.from([0x22, 0xff, 0x22]))).toBeNull();
    });

    it('a result over 4 MB is HEAVY', () => {
        const each = Array.from(
            { length: 16 },
            (_, i) =>
                `plot(close / ${i + 3})\nfill(low / ${i + 3}, high / ${i + 7})\ncolumn("c${i}", open / ${i + 3})`,
        );
        const source = `indicator("X")\n${each.join('\n')}`;
        const at = (count: number) =>
            runBytes(
                bytes(
                    bodyOf({
                        programs: [stored(1, source, { sealed: true })],
                        bars: longHistory(count),
                    }),
                ),
            )!;
        expect(JSON.parse(at(6_500).toString())).toEqual(
            refused('HEAVY', { sealedCalls: [{ id: 1, args: '[]' }] }),
        );
        const fits = at(2_000);
        expect(fits.length).toBeGreaterThan(1_000_000);
        expect(JSON.parse(fits.toString()).ok).toBe(true);
    });

    it('titles of 30 kB on 3,000 plots leave as 60 characters on 16', () => {
        const title = 'T'.repeat(30_000);
        const plots = Array.from({ length: 3_000 }, () => 'plot(1,t)').join('\n');
        const source = `indicator("X")\nt = "${title}"\n${plots}`;
        const started = performance.now();
        const reply = runBytes(
            bytes(bodyOf({ ...draft(source), bars: { unit: 'VND', bars: [] } })),
        )!;
        const { ok, result } = JSON.parse(reply.toString());
        expect(ok).toBe(true);
        expect(result.output.truncated).toBe(true);
        expect(result.output.plots).toHaveLength(16);
        for (const plot of result.output.plots) {
            expect(plot.title).toHaveLength(60);
            expect(plot.plotId.length).toBeLessThanOrEqual(63);
        }
        expect(reply.length).toBeLessThan(10_000);
        expect(performance.now() - started).toBeLessThan(5_000);
    });
});

describe('encodeWithin', () => {
    it('writes what JSON.stringify writes', () => {
        const value = {
            a: [1, -0, 1e-7, 0.1, Number.NaN, null, true, 'Chữ "ký"\n\u2028\ud800'],
            b: { c: undefined, d: [], e: {}, '"f"': [[1], { g: [undefined] }] },
            h: Array.from({ length: 25_000 }, (_, i) => i / 7),
        };
        expect(encodeWithin(value, MAX_REPLY_BYTES)!.toString()).toBe(JSON.stringify(value));
    });

    it('counts bytes, not characters, and allows exactly the limit', () => {
        const value = ['ế'.repeat(10)];
        expect(encodeWithin(value, 34)).toHaveLength(34);
        expect(encodeWithin(value, 33)).toBeNull();
    });

    it('stops long before the whole string exists', () => {
        const wide = Array.from({ length: 200 }, () => Array(100_000).fill(1.23456789));
        const stringify = vi.spyOn(JSON, 'stringify');
        expect(encodeWithin(wide, 4_000_000)).toBeNull();
        const written = stringify.mock.results.reduce(
            (sum, each) => sum + String(each.value).length,
            0,
        );
        expect(written).toBeLessThan(4_200_000);
    });
});
