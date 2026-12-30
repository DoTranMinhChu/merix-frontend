import { rulesFor, type TestBar } from '@merix/analysis';
import { compile, run } from '@merix/formula';
import { describe, expect, it, vi } from 'vitest';
import { BUILTINS } from '../indicators/registry';
import { toColumns } from './columns';
import { answer, check, createEngine, type BarColumns } from './engine';
import { MAX_SOURCE_BYTES, type ProgramBundle, type TestJob, type TestPart } from './protocol';

const DAY = 86_400_000;
function barsOf(count: number): BarColumns {
    const column = (make: (i: number) => number) =>
        Float64Array.from({ length: count }, (_, i) => make(i));
    const price = (i: number) => 100 + 10 * Math.sin(i / 5) + i / 10;
    return {
        time: column((i) => i * DAY),
        open: column(price),
        high: column((i) => price(i) + 1),
        low: column((i) => price(i) - 1),
        close: column((i) => price(i) + 0.5),
        volume: column((i) => 1_000 + i),
    };
}
const BARS = barsOf(60);

let keys = 0;
const bundle = (source: string, over: Partial<ProgramBundle> = {}): ProgramBundle => ({
    key: `k${++keys}`,
    source,
    imports: [],
    library: [],
    ...over,
});
/** Chạy thẳng bằng gói `@merix/formula`, để so với engine. */
function direct(source: string) {
    const { program } = compile(source);
    const list = (column: Float64Array) => Array.from(column);
    return run(program!, {
        bars: {
            open: list(BARS.open),
            high: list(BARS.high),
            low: list(BARS.low),
            close: list(BARS.close),
            volume: list(BARS.volume),
            time: list(BARS.time),
        },
    }).plots.map((plot) => plot.values);
}

const SMA = 'indicator("S")\ninput n = int(5)\nplot(sma(close, n))';
const EMA = 'indicator("E")\ninput n = int(5)\nplot(ema(close, n))';

describe('check', () => {
    it('describes a formula without running it', () => {
        const out = check(
            'indicator("Của tôi", overlay = true)\nimport rsi_plus@1.2.0 as r\n' +
                'input n = int(14, title = "Chu kỳ", min = 1)\nfn twice(a) = a * 2\nplot(twice(r(close, n)))',
        );
        expect(out).toMatchObject({
            ok: true,
            valid: true,
            title: 'Của tôi',
            overlay: true,
            diagnostics: [],
            usesForeign: false,
            inputs: [{ name: 'n', defaultValue: 14, title: 'Chu kỳ', min: 1 }],
            functions: [{ name: 'twice', parameters: ['a'] }],
            imports: [{ alias: 'r', slug: 'rsi_plus', version: '1.2.0' }],
        });
    });

    it('answers for a broken formula too', () => {
        const out = check('indicator("X")\nplot(nope)');
        expect(out).toMatchObject({ ok: true, valid: false, title: 'X' });
        expect(out.diagnostics[0]).toMatchObject({ code: 'FL2001', name: 'nope' });
    });

    it('refuses a source over the byte limit without compiling it', () => {
        const fits = `indicator("X")\nplot(close)\n//`;
        expect(check(fits + 'x'.repeat(MAX_SOURCE_BYTES - fits.length)).valid).toBe(true);
        // Ít ký tự hơn trần, nhưng nhiều byte hơn.
        const heavy = check(fits + 'ế'.repeat(MAX_SOURCE_BYTES / 2));
        expect(heavy.valid).toBe(false);
        expect(heavy.diagnostics).toHaveLength(1);
        expect(heavy.diagnostics[0]!.code).toBe('FL2004');
    });

    it('cleans every string that reaches the page', () => {
        const out = check(
            'indicator("a\u202eb")\ninput n = int(1, title = "c\u202ed")\n' +
                'input t = text("e\u202ef")\nplot(close \u202e)',
        );
        expect(JSON.stringify(out)).not.toContain('\u202e');
        expect(out).toMatchObject({
            title: 'ab',
            inputs: [{ title: 'cd' }, { defaultValue: 'ef' }],
        });
        expect(check(`indicator("${'x'.repeat(10_000)}")\nplot(close)`).title).toHaveLength(60);
    });

    it('bounds what a hostile source can make the page list', () => {
        const junk = check('$'.repeat(60_000));
        expect(junk.diagnostics.length).toBeLessThanOrEqual(200);
        const name = 'x'.repeat(60_000);
        expect(
            check(`indicator("X")\nplot(${name})`).diagnostics[0]!.message.length,
        ).toBeLessThanOrEqual(200);
        const inputs = Array.from({ length: 3_000 }, (_, i) => `input i${i} = 1`).join('\n');
        expect(check(`indicator("X")\n${inputs}\nplot(close)`).inputs).toHaveLength(100);
    });

    it('keeps input bounds a control can use and drops the rest', () => {
        const zeros = '0'.repeat(300);
        const inputs = (args: string) =>
            check(`indicator("X")\ninput n = float(1, ${args})\nplot(n)`).inputs[0];
        const wild = inputs(`min = -1${zeros}, max = 1${zeros}, step = 0.${zeros}1`);
        expect(wild).toEqual({
            name: 'n',
            type: { kind: 'number' },
            defaultValue: 1,
            span: expect.anything(),
        });
        expect(inputs(`step = 1${zeros}`)).not.toHaveProperty('step');
        expect(inputs('min = -5, max = 5, step = 0.01')).toMatchObject({
            min: -5,
            max: 5,
            step: 0.01,
        });
    });

    it('sees foreign() in the formula', () => {
        expect(check('indicator("X")\nplot(foreign("VNM", close))').usesForeign).toBe(true);
    });
});

describe('createEngine', () => {
    it('runs a formula like the formula package does', () => {
        const out = createEngine().run(bundle(SMA), {}, BARS);
        expect(out).toMatchObject({ ok: true, output: { truncated: false } });
        expect(out.ok && out.output.plots.map((plot) => plot.values)).toEqual(direct(SMA));
    });

    it('describes a formula with a sample of what it draws', () => {
        const source = 'indicator("X", overlay = true)\nplot(close, title = "A")\nhline(70, "Cao")';
        const out = createEngine().describe(bundle(source));
        expect(out).toMatchObject({
            ok: true,
            title: 'X',
            overlay: true,
            sample: { plots: [{ title: 'A' }], levels: [{ level: 70, title: 'Cao' }] },
        });
    });

    it('links nested libraries by alias', () => {
        // Gốc và `a` cùng dùng bí danh `x` cho hai chương trình khác nhau.
        const root = bundle(
            'indicator("R")\nimport outer@1.0.0 as a\nimport ema@1.0.0 as x\nplot(a(close))\nplot(x(5))',
            {
                imports: [
                    { alias: 'a', versionId: 1 },
                    { alias: 'x', versionId: 2 },
                ],
                library: [
                    {
                        versionId: 1,
                        source: 'indicator("A")\ninput src = source(close)\nimport sma@1.0.0 as x\nplot(x())',
                        imports: [{ alias: 'x', versionId: 3 }],
                    },
                    { versionId: 2, source: EMA, imports: [] },
                    { versionId: 3, source: SMA, imports: [] },
                ],
            },
        );
        const out = createEngine().run(root, {}, BARS);
        expect(out.ok).toBe(true);
        if (!out.ok) return;
        expect(out.output.plots[0]!.values).toEqual(direct(SMA)[0]);
        expect(out.output.plots[1]!.values).not.toEqual(out.output.plots[0]!.values);
    });

    it('a missing import is a compile failure that names it', () => {
        const source = 'indicator("R")\nimport gone@1.0.0 as g\nplot(g(close))';
        const out = createEngine().describe(bundle(source));
        expect(out).toMatchObject({
            ok: false,
            reason: 'compile',
            diagnostics: [
                { code: 'FL2001', severity: 'error', name: 'g', start: { line: 2, column: 1 } },
            ],
        });
    });

    it.each([
        ['is not in the library', []],
        ['does not compile', [{ versionId: 1, source: 'plot(', imports: [] }]],
        [
            'is too large',
            [{ versionId: 1, source: `${SMA}\n//${'x'.repeat(MAX_SOURCE_BYTES)}`, imports: [] }],
        ],
        [
            'imports itself through another one',
            [
                {
                    versionId: 1,
                    source: 'indicator("A")\nimport b@1.0.0 as b\nplot(b(close))',
                    imports: [{ alias: 'b', versionId: 2 }],
                },
                {
                    versionId: 2,
                    source: 'indicator("B")\nimport a@1.0.0 as a\nplot(a(close))',
                    imports: [{ alias: 'a', versionId: 1 }],
                },
            ],
        ],
    ])('an import that %s is reported on its own line of the root', (_name, library) => {
        const source = 'indicator("R")\nimport dep@1.0.0 as d\nplot(d(close))';
        const out = createEngine().run(
            bundle(source, { imports: [{ alias: 'd', versionId: 1 }], library }),
            {},
            BARS,
        );
        expect(out).toMatchObject({
            ok: false,
            reason: 'compile',
            diagnostics: [{ name: 'd', start: { line: 2 } }],
        });
    });

    it('a source over the limit is refused in a bundle as well', () => {
        const big = `${SMA}\n//${'x'.repeat(MAX_SOURCE_BYTES)}`;
        expect(createEngine().run(bundle(big), {}, BARS)).toMatchObject({
            ok: false,
            reason: 'compile',
            diagnostics: [{ code: 'FL2004' }],
        });
    });

    it('prototype names are ordinary aliases, inputs and params', () => {
        const root = bundle(
            'indicator("R")\nimport sma@1.0.0 as constructor\nimport ema@1.0.0 as __proto__\n' +
                'input toString = int(3)\ninput valueOf = int(4)\n' +
                'plot(constructor(5))\nplot(__proto__(5))\nplot(close * 0 + toString)\nplot(close * 0 + valueOf)',
            {
                imports: [
                    { alias: 'constructor', versionId: 1 },
                    { alias: '__proto__', versionId: 2 },
                ],
                library: [
                    { versionId: 1, source: SMA, imports: [] },
                    { versionId: 2, source: EMA, imports: [] },
                ],
            },
        );
        const params = JSON.parse('{"__proto__": 9, "valueOf": 7, "hasOwnProperty": 1}');
        const out = createEngine().run(root, params, BARS);
        expect(out.ok).toBe(true);
        if (!out.ok) return;
        expect(out.output.plots[0]!.values).toEqual(direct(SMA)[0]);
        expect(out.output.plots[1]!.values).toEqual(direct(EMA)[0]);
        expect(out.output.plots[2]!.values[0]).toBe(3);
        expect(out.output.plots[3]!.values[0]).toBe(7);

        // Bí danh không khai trong gói thì thiếu, không rơi về `Object.prototype`.
        const bare = 'indicator("R")\nimport x@1.0.0 as constructor\nplot(constructor(close))';
        expect(createEngine().run(bundle(bare), {}, BARS)).toMatchObject({ reason: 'compile' });
    });

    it('params that are not plain values fall back to the default', () => {
        const source = 'indicator("X")\ninput n = int(3)\nplot(close * 0 + n)';
        for (const n of [{ colors: ['url(x)'] }, [1], null, () => 1]) {
            const out = createEngine().run(bundle(source), { n } as never, BARS);
            expect(out.ok && out.output.plots[0]!.values[0]).toBe(3);
        }
        const huge = createEngine().run(bundle(SMA), { n: 1e300 }, BARS);
        expect(huge.ok && huge.output.plots[0]!.values.every((v) => v === null)).toBe(true);
    });

    it('a getter that throws is a failure, not an exception', () => {
        const params = Object.defineProperty({}, 'n', {
            enumerable: true,
            get() {
                throw new Error('x'.repeat(100_000));
            },
        });
        const engine = createEngine();
        const out = engine.run(bundle(SMA), params, BARS);
        expect(out).toEqual({ ok: false, reason: 'crashed', diagnostics: [] });
        expect(engine.run(bundle(SMA), {}, BARS).ok).toBe(true);
    });

    it('bars with missing, uneven or absurd values are gaps', () => {
        const uneven = {
            ...BARS,
            close: BARS.close.slice(0, 30),
            volume: new Float64Array(500),
            open: Float64Array.from(BARS.open, (v, i) => [NaN, Infinity, 1e300][i] ?? v),
        };
        const out = createEngine().run(
            bundle('indicator("X")\nplot(close)\nplot(volume)\nplot(open * 10)'),
            {},
            uneven,
        );
        expect(out.ok).toBe(true);
        if (!out.ok) return;
        for (const plot of out.output.plots) expect(plot.values).toHaveLength(60);
        expect(out.output.plots[0]!.values.slice(29, 31)).toEqual([BARS.close[29], null]);
        expect(out.output.plots[2]!.values.slice(0, 3)).toEqual([null, null, null]);
        expect(createEngine().run(bundle(SMA), {}, barsOf(0)).ok).toBe(true);
    });

    it('numbers the bars from zero', () => {
        const out = createEngine().run(bundle('indicator("X")\nplot(barIndex)'), {}, BARS);
        expect(out.ok && out.output.plots[0]!.values).toEqual(Array.from(BARS.time, (_, i) => i));
    });

    it('a bar without a volume is a gap, not a zero', () => {
        const flat = { open: 1, high: 1, low: 1, close: 1, isClosed: true };
        const columns = toColumns([
            { ...flat, time: 0, volume: 5 },
            { ...flat, time: DAY },
        ]);
        const out = createEngine().run(bundle('indicator("X")\nplot(volume)'), {}, columns);
        expect(out.ok && out.output.plots[0]!.values).toEqual([5, null]);
    });

    it('an endless-looking formula stops by budget', () => {
        const lines = Array.from({ length: 400 }, (_, i) => `plot(highest(close, ${2_000 + i}))`);
        const out = createEngine().run(
            bundle(`indicator("X")\n${lines.join('\n')}`),
            {},
            barsOf(5_000),
        );
        expect(out).toMatchObject({ ok: false, reason: 'budget' });
        expect(out.ok === false && out.diagnostics[0]!.code).toMatch(/^FL400\d$/);
    }, 15_000);

    it('a long history lowers how many series fit, so memory stays bounded', () => {
        const lines = Array.from({ length: 400 }, (_, i) => `a${i} = close + ${i}`);
        const sum = Array.from({ length: 200 }, (_, i) => `a${i}`).join(' + ');
        const source = `indicator("X")\n${lines.join('\n')}\nplot(${sum})`;
        expect(createEngine().run(bundle(source), {}, BARS).ok).toBe(true);
        // Đồng hồ đứng yên: trên máy đang bận, trần giờ có thể tới trước trần bộ nhớ.
        const clock = vi.spyOn(Date, 'now').mockReturnValue(0);
        const out = createEngine().run(bundle(source), {}, barsOf(200_000));
        clock.mockRestore();
        expect(out).toMatchObject({
            ok: false,
            reason: 'budget',
            diagnostics: [{ code: 'FL4002' }],
        });
    }, 15_000);

    it('a fault only the run can see is a fault in the code, not a formula too heavy', () => {
        const source = 'indicator("X")\nfn g(x) {\nif x > 0 {\nplot(x)\n}\nx\n}\nplot(g(close))';
        expect(createEngine().run(bundle(source), {}, BARS)).toMatchObject({
            ok: false,
            reason: 'compile',
            diagnostics: [{ code: 'FL3001' }],
        });
    });

    it('interval() is the timeframe, in a run and in a debug session, even on one bar', () => {
        const program = bundle('indicator("I")\nx = interval()\nplot(x)');
        const engine = createEngine();
        for (const bars of [BARS, barsOf(1)]) {
            const out = engine.run(program, {}, bars, '1W');
            expect(out.ok && new Set(out.output.plots[0]!.values)).toEqual(new Set([10_080]));
            engine.debugStart(program, {}, bars, '1W');
            expect(engine.debugStep('end', 0)).toMatchObject({
                values: [{ name: 'x', value: 10_080 }],
            });
        }
    });

    it('thousands of plots and shapes are cut', () => {
        const source = `indicator("X")\nup = close > 0\n${'plot(1)\n'.repeat(1_000)}${'plotShape(up)\n'.repeat(1_000)}`;
        const out = createEngine().run(bundle(source), {}, BARS);
        expect(out.ok).toBe(true);
        if (!out.ok) return;
        expect(out.output).toMatchObject({ truncated: true });
        expect(out.output.plots).toHaveLength(16);
        expect(out.output.shapes).toHaveLength(8);
    });

    it('describe looks for foreign() in every program it linked', () => {
        const foreign = 'indicator("F")\nplot(foreign("VNM", close))';
        const root = (library: ProgramBundle['library']) =>
            bundle('indicator("R")\nimport f@1.0.0 as f\nplot(f(5))', {
                imports: [{ alias: 'f', versionId: 1 }],
                library,
            });
        const inner = 'indicator("M")\nimport g@1.0.0 as g\nplot(g(close))';
        const nested = root([
            { versionId: 1, source: inner, imports: [{ alias: 'g', versionId: 2 }] },
            { versionId: 2, source: foreign, imports: [] },
        ]);
        expect(createEngine().describe(nested)).toMatchObject({ ok: true, usesForeign: true });
        // Có trong gói nhưng không ai gọi tới thì không tính.
        const unused = root([
            { versionId: 1, source: SMA, imports: [] },
            { versionId: 2, source: foreign, imports: [] },
        ]);
        expect(createEngine().describe(unused)).toMatchObject({ ok: true, usesForeign: false });
    });

    it('describe tells a running total, in the formula or in what it calls', () => {
        const total = 'indicator("O")\nplot(cum(volume))';
        const calling = bundle('indicator("R")\nimport o@1.0.0 as o\nplot(o())', {
            imports: [{ alias: 'o', versionId: 1 }],
            library: [{ versionId: 1, source: total, imports: [] }],
        });
        for (const each of [bundle(total), calling])
            expect(createEngine().describe(each)).toMatchObject({ ok: true, runningTotal: true });
        expect(createEngine().describe(bundle(SMA))).toMatchObject({ runningTotal: false });
    });

    it('remembers a linked program by its key', () => {
        const engine = createEngine();
        const first = bundle(SMA);
        engine.describe(first);
        // `host.ts` chỉ gửi khoá ở những lần sau.
        const bare = { ...first, source: '', imports: [], library: [] };
        expect(engine.run(bare, {}, BARS).ok).toBe(true);
        expect(engine.held()).toEqual([first.key]);
        for (let i = 0; i < 24; i += 1) engine.describe(bundle(SMA));
        expect(engine.held()).toHaveLength(24);
        expect(engine.held()).not.toContain(first.key);
        expect(engine.run(bare, {}, BARS)).toMatchObject({ reason: 'compile' });
    });

    it('tries a failed program again only when the whole bundle comes back', () => {
        const engine = createEngine();
        const broken = bundle('indicator("R")\nimport f@1.0.0 as f\nplot(f(5))', {
            imports: [{ alias: 'f', versionId: 1 }],
        });
        const bare = { ...broken, source: '', imports: [] };
        const fixed = { ...broken, library: [{ versionId: 1, source: SMA, imports: [] }] };
        expect(engine.describe(broken)).toMatchObject({ reason: 'compile' });
        expect(engine.describe(bare)).toMatchObject({
            reason: 'compile',
            diagnostics: [{ name: 'f' }],
        });
        expect(engine.describe(fixed).ok).toBe(true);
        expect(engine.describe(bare).ok).toBe(true);
    });
});

describe('memory of linked programs', () => {
    /** 4 kB mã nguồn, gần 20.000 lệnh: hầu hết là nhánh `if` rỗng được chép vào từng chỗ gọi. */
    const DENSE = [
        'indicator("D")',
        'fn p(a) {',
        ...Array.from({ length: 40 }, () => 'if a > 0 {}'),
        'a',
        '}',
        ...Array.from({ length: 230 }, (_, i) => `x${i} = p(close + ${i})`),
        'plot(close)',
    ].join('\n');
    const importing = (sources: readonly string[]) =>
        bundle(
            `indicator("R")\n${sources.map((_, i) => `import l${i}@1.0.0 as l${i}\n`).join('')}plot(close)`,
            {
                imports: sources.map((_, i) => ({ alias: `l${i}`, versionId: i })),
                library: sources.map((source, i) => ({ versionId: i, source, imports: [] })),
            },
        );
    const dense = (count: number) => importing(Array.from({ length: count }, () => DENSE));

    it('refuses a bundle whose programs are too much together, at the import that crossed', () => {
        const engine = createEngine();
        expect(engine.describe(dense(2)).ok).toBe(true);
        const heavy = dense(35);
        const refused = {
            ok: false,
            reason: 'compile',
            // Trình soạn dựa vào `name` để nói đây là lỗi của các import (`editor/diagnostics.ts`).
            diagnostics: [{ code: 'FL2004', name: 'l2', severity: 'error', start: { line: 4 } }],
        };
        expect(engine.describe(heavy)).toMatchObject(refused);
        expect(engine.run(heavy, {}, BARS)).toMatchObject(refused);
        // Khoá khác không bị vạ lây.
        expect(engine.run(bundle(SMA), {}, BARS).ok).toBe(true);
    });

    it('points at the import in the root when the weight is deeper down', () => {
        const { library } = dense(3);
        const outer = 'indicator("O")\nimport a@1.0.0 as a\nimport b@1.0.0 as b\nplot(close)';
        const nested = bundle(
            'indicator("R")\nimport s@1.0.0 as s\nimport o@1.0.0 as o\nplot(o(close))',
            {
                imports: [
                    { alias: 's', versionId: 0 },
                    { alias: 'o', versionId: 9 },
                ],
                library: [
                    ...library,
                    {
                        versionId: 9,
                        source: outer,
                        imports: [
                            { alias: 'a', versionId: 1 },
                            { alias: 'b', versionId: 2 },
                        ],
                    },
                ],
            },
        );
        const out = createEngine().describe(nested);
        expect(out).toMatchObject({ reason: 'compile' });
        expect(!out.ok && out.diagnostics.map((d) => [d.code, d.start.line])).toEqual([
            ['FL2004', 3],
        ]);
    });

    it('leaves the whole catalogue far below the limit, all at once', () => {
        const sources = BUILTINS.flatMap((def) => (def.source ? [def.source] : []));
        expect(sources.length).toBeGreaterThan(25);
        // Mười lần cả bộ chỉ báo dựng sẵn trong một gói.
        const all = Array.from({ length: 10 }, () => sources).flat();
        expect(createEngine().describe(importing(all)).ok).toBe(true);
    });

    it('forgets old programs by weight too, never the newest', () => {
        const engine = createEngine();
        const light = bundle(SMA);
        engine.describe(light);
        const heavy = Array.from({ length: 7 }, () => dense(2));
        for (const each of heavy) expect(engine.describe(each).ok).toBe(true);
        const held = engine.held();
        expect(held.length).toBeLessThanOrEqual(5);
        expect(held.length).toBeGreaterThanOrEqual(2);
        expect(held).toEqual(heavy.slice(-held.length).map((each) => each.key));
    });
});

describe('debugging', () => {
    const SOURCE = 'indicator("X")\na = close * 2\nb = sma(a, 3)\nplot(b)';

    it('debug steps show the values run would give', () => {
        const engine = createEngine();
        const program = bundle(SOURCE);
        expect(engine.debugStart(program, {}, BARS)).toEqual({
            line: null,
            names: [],
            done: false,
            values: [
                { name: 'a', value: null },
                { name: 'b', value: null },
            ],
        });
        const ran = engine.run(program, {}, BARS);
        const want = ran.ok ? ran.output.plots[0]!.values[10] : undefined;

        const lines: (number | null)[] = [];
        let step = engine.debugStep('next', 10);
        while ('line' in step && !step.done) {
            lines.push(step.line);
            step = engine.debugStep('next', 10);
        }
        expect(lines).toEqual([2, 3, 4]);
        expect(step).toMatchObject({
            done: true,
            values: [
                { name: 'a', value: BARS.close[10]! * 2 },
                { name: 'b', value: want },
            ],
        });
    });

    it('runs to the end in one go', () => {
        const engine = createEngine();
        engine.debugStart(bundle(SOURCE), {}, BARS);
        expect(engine.debugStep('end', 10)).toMatchObject({
            done: true,
            line: null,
            values: [{ value: BARS.close[10]! * 2 }, {}],
        });
        expect(engine.debugStep('next', 1e300)).toMatchObject({
            done: true,
            values: [{ value: null }, {}],
        });
    });

    it('lets go of a session that is stopped', () => {
        const engine = createEngine();
        engine.debugStart(bundle(SOURCE), {}, BARS);
        const stopped = { line: null, names: [], done: true, values: [] };
        expect(engine.debugStop()).toEqual(stopped);
        expect(engine.debugStep('next', 0)).toMatchObject({ ok: false, reason: 'missing' });
        // Dừng khi không có gì để dừng cũng không phải là lỗi.
        expect(engine.debugStop()).toEqual(stopped);
    });

    it('says so when there is nothing to step through or the formula cannot finish', () => {
        const engine = createEngine();
        expect(engine.debugStep('next', 0)).toMatchObject({ ok: false, reason: 'missing' });
        engine.debugStart(bundle(SOURCE), {}, BARS);
        expect(engine.debugStart(bundle('plot('), {}, BARS)).toMatchObject({ reason: 'compile' });
        expect(engine.debugStep('next', 0)).toMatchObject({ ok: false, reason: 'missing' });
        const heavy = `indicator("X")\n${'plot(close)\n'.repeat(200)}`;
        // Phiên gỡ lỗi không nói được là nó bị dừng, nên phải biết trước khi bước đầu tiên.
        expect(engine.debugStart(bundle(heavy), {}, barsOf(5_000))).toMatchObject({
            reason: 'budget',
        });
    });
});

describe('strategy tests', () => {
    /** Nến ngày: không có `first`, `sessions`. Giá đi lên đều, mỗi phiên đều có biên độ. */
    const rows: TestBar[] = Array.from({ length: 40 }, (_, i) => ({
        time: i * DAY,
        open: 10 + i,
        high: 11 + i,
        low: 9 + i,
        close: 10.5 + i,
        volume: 1_000,
        isClosed: true,
    }));
    const rules = rulesFor('1D', { capital: 100_000, size: 1, fee: 0, tax: 0, slippage: 0 });
    const ALWAYS = 'indicator("B")\nbuy(close > 0)\nplot(close, title = "Secret")';
    const request = (source: string, over: Partial<TestJob> = {}) => ({
        kind: 'test' as const,
        bundle: bundle(source),
        params: {},
        bars: { key: 'rows', rows },
        rules,
        timeframe: '1D' as const,
        ranges: [[0, 39]] as const,
        trades: true,
        ...over,
    });
    const parts = (reply: ReturnType<typeof answer>) => {
        if (!Array.isArray(reply)) throw new Error(JSON.stringify(reply));
        return reply as readonly TestPart[];
    };

    it('a test returns reports, not signals', () => {
        const reply = parts(answer(createEngine(), request(ALWAYS)));
        // Không có `sell()`: mua một lần rồi giữ tới nến cuối.
        expect(reply).toHaveLength(1);
        expect(Object.keys(reply[0]!).sort()).toEqual(['report', 'trades']);
        expect(reply[0]!.trades).toMatchObject([{ entryTime: DAY, entryPrice: 11, open: true }]);
        expect(JSON.stringify(reply)).not.toContain('Secret');
        const quiet = parts(answer(createEngine(), request(ALWAYS, { trades: false })));
        expect(quiet).toEqual([{ report: reply[0]!.report, trades: [] }]);
    });

    it('train and check parts start with fresh capital', () => {
        const engine = createEngine();
        const both = [
            [0, 27],
            [28, 39],
        ] as const;
        const [train, checked] = parts(answer(engine, request(ALWAYS, { ranges: both })));
        const [alone] = parts(answer(engine, request(ALWAYS, { ranges: [[28, 39]] })));
        expect(checked).toEqual(alone);
        expect(train!.trades[0]!.entryTime).toBe(DAY);
        // Tín hiệu của nến 27 thuộc phần dò, nên phần kiểm lại mua sớm nhất ở nến 29.
        expect(checked!.trades).toMatchObject([{ entryTime: 29 * DAY, entryPrice: 39 }]);
    });

    it('remembers the bars by key, and says it holds them', () => {
        const engine = createEngine();
        const whole = answer(engine, request(ALWAYS));
        expect(engine.held()).toContain('rows');
        expect(answer(engine, request(ALWAYS, { bars: { key: 'rows', rows: [] } }))).toEqual(whole);
        const other = { key: 'other', rows: rows.slice(0, 20) };
        answer(engine, request(ALWAYS, { bars: other, ranges: [[0, 19]] }));
        expect(engine.held()).toContain('other');
        expect(engine.held()).not.toContain('rows');
    });

    it('refuses a formula that reads the last bar, also inside an import', () => {
        const own = 'indicator("L")\nbuy(close > lastValue(close))';
        expect(answer(createEngine(), request(own))).toMatchObject({ reason: 'replay' });
        const caller = bundle('indicator("L")\nimport ahead@1.0.0 as a\nbuy(close > a())', {
            imports: [{ alias: 'a', versionId: 1 }],
            library: [
                {
                    versionId: 1,
                    source: 'indicator("A")\nplot(lastValue(close))',
                    imports: [],
                },
            ],
        });
        const reply = answer(createEngine(), { ...request(own), bundle: caller });
        expect(reply).toMatchObject({ reason: 'replay' });
    });

    it('a formula that runs out of its budget is a failure, not a test without orders', () => {
        const heavy = `indicator("X")\nbuy(close > 0)\n${'plot(close)\n'.repeat(200)}`;
        const long = Array.from({ length: 5_000 }, (_, i) => ({ ...rows[0]!, time: i * DAY }));
        const reply = answer(createEngine(), request(heavy, { bars: { key: 'long', rows: long } }));
        expect(reply).toMatchObject({ reason: 'budget' });
    });
});

describe('answer', () => {
    it('routes every kind of request and never throws', () => {
        const engine = createEngine();
        const program = bundle(SMA);
        const common = { bundle: program, params: {}, bars: BARS };
        expect(answer(engine, { kind: 'check', source: SMA })).toMatchObject({ valid: true });
        expect(answer(engine, { kind: 'describe', bundle: program })).toHaveProperty('sample');
        expect(answer(engine, { kind: 'run', ...common })).toHaveProperty('output');
        expect(answer(engine, { kind: 'debugStart', ...common })).toHaveProperty('done', false);
        expect(answer(engine, { kind: 'debugStep', to: 'end', barIndex: 0 })).toHaveProperty(
            'done',
            true,
        );
        expect(answer(engine, { kind: 'debugStop' })).toHaveProperty('done', true);
        expect(answer(engine, { kind: 'debugStep', to: 'end', barIndex: 0 })).toMatchObject({
            reason: 'missing',
        });
        for (const bad of [null, {}, { kind: 'check' }, { kind: 'run' }, { kind: 'x' }])
            expect(answer(engine, bad as never)).toMatchObject({ ok: false, reason: 'crashed' });
    });
});
