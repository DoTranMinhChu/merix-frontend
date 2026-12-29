import { compile, run } from '@merix/formula';
import { describe, expect, it } from 'vitest';
import { answer, check, createEngine, type BarColumns } from './engine';
import { MAX_SOURCE_BYTES, type ProgramBundle } from './protocol';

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
            'indicator("R")\nimport outer@1.0.0 as a\nimport ema@1.0.0 as x\nplot(a(close))\nplot(x(close))',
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
        expect(createEngine().run(bundle(source), {}, barsOf(200_000))).toMatchObject({
            ok: false,
            reason: 'budget',
            diagnostics: [{ code: 'FL4002' }],
        });
    }, 15_000);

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
            bundle('indicator("R")\nimport f@1.0.0 as f\nplot(f(close))', {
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

    it('remembers a linked program by its key', () => {
        const engine = createEngine();
        const first = bundle(SMA);
        engine.describe(first);
        // `host.ts` chỉ gửi khoá ở những lần sau.
        const bare = { ...first, source: '', imports: [], library: [] };
        expect(engine.run(bare, {}, BARS).ok).toBe(true);
        for (let i = 0; i < 24; i += 1) engine.describe(bundle(SMA));
        expect(engine.run(bare, {}, BARS)).toMatchObject({ reason: 'compile' });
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
        for (const bad of [null, {}, { kind: 'check' }, { kind: 'run' }, { kind: 'x' }])
            expect(answer(engine, bad as never)).toMatchObject({ ok: false, reason: 'crashed' });
    });
});
