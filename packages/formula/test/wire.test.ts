import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
    compile,
    COMPILER_VERSION,
    decodeProgram,
    encodeProgram,
    KEYWORDS,
    MAX_REGISTERS,
    run,
} from '../src/index.js';

const LENGTH = 60;
const BARS = {
    open: Array.from({ length: LENGTH }, (_value, i) => 100 + Math.sin(i)),
    high: Array.from({ length: LENGTH }, (_value, i) => 102 + Math.sin(i)),
    low: Array.from({ length: LENGTH }, (_value, i) => 98 + Math.sin(i)),
    close: Array.from({ length: LENGTH }, (_value, i) => 100 + 3 * Math.sin(i / 2)),
    volume: Array.from({ length: LENGTH }, () => 1_000),
};

function program(body: string) {
    const result = compile(`indicator("T")\n${body}`);
    expect(result.diagnostics).toEqual([]);
    return result.program!;
}

/** Chương trình sau một vòng qua JSON, như khi đọc lại từ DB. */
function thawed(body: string) {
    const original = program(body);
    const text = JSON.stringify(encodeProgram(original.lowered));
    return { original, text, copy: { ...original, lowered: decodeProgram(JSON.parse(text)) } };
}

describe('a program on the wire', () => {
    it.each([
        ['RSI', 'input n = int(14, min = 1)\nplot(rsi(close, n), title = "RSI")\nhline(70)'],
        ['MACD', 'm = macd(close, 12, 26, 9)\nplot(m.macd)\nplot(m.signal)\nplot(m.histogram)'],
        // `1 / 0` gộp thành hằng vắng mặt: đúng thứ JSON thường đổi thành `null`.
        [
            'an absent constant',
            'input n = int(1)\nx = 1 / 0\nplot(nz(x, 7) + close)\nif n > 0 {\n  plot(x)\n}',
        ],
    ])('a program survives JSON: %s', (_name, body) => {
        const { original, copy } = thawed(body);
        const now = (): number => 0;
        expect(copy.lowered).toEqual(original.lowered);
        expect(run(copy, { bars: BARS, now })).toEqual(run(original, { bars: BARS, now }));
    });

    it('spells out each number JSON has no word for', () => {
        const { original, text, copy } = thawed(
            `input a = float(${'9'.repeat(400)})\nx = 1 / 0\nplot(a + x)`,
        );
        expect(text).toContain('{"$n":"NaN"}');
        expect(text).toContain('{"$n":"Infinity"}');
        expect(copy.lowered).toEqual(original.lowered);
        const instructions = [{ op: 'constant' as const, dest: 0, value: -Infinity }];
        const raw = { ...original.lowered, instructions };
        expect(decodeProgram(JSON.parse(JSON.stringify(encodeProgram(raw)))).instructions).toEqual(
            instructions,
        );
    });

    it('carries positions, not the syntax tree they came from', () => {
        // Mỗi lệnh mang cả câu lệnh của nó thì 200 số hạng đóng băng thành vài MB.
        const { original, text } = thawed(
            `input n = int(14)\nplot(${Array(200).fill('close').join(' + ')} + n)`,
        );
        const spans = [...original.lowered.instructions, ...original.lowered.inputs].map((item) =>
            Object.keys(item.span ?? {}),
        );
        expect(new Set(spans.map(String))).toEqual(new Set(['start,end']));
        expect(text.length).toBeLessThan(40_000);
    });

    it('decodeProgram rejects a non-object', () => {
        const good = encodeProgram(program('plot(close)').lowered) as Record<string, unknown>;
        for (const raw of [
            null,
            undefined,
            3,
            'x',
            [],
            {},
            { $n: 'NaN' },
            { ...good, instructions: null },
            { ...good, instructions: [null] },
            { ...good, inputs: {} },
            { ...good, debugNames: undefined },
            { ...good, registerCount: -1 },
            { ...good, registerCount: 1.5 },
            { ...good, registerCount: MAX_REGISTERS + 1 },
            { ...good, instructions: [{ op: 'constant', dest: 0, value: { $n: '7' } }] },
            { ...good, tooDeep: { start: 0, end: 1 } },
        ]) {
            expect(() => decodeProgram(raw), JSON.stringify(raw)).toThrow(TypeError);
        }
    });

    it('decodeProgram rejects nesting deep enough to overflow the stack', () => {
        const good = encodeProgram(program('plot(close)').lowered) as Record<string, unknown>;
        const nested = JSON.parse(`${'['.repeat(200_000)}${']'.repeat(200_000)}`) as unknown;
        expect(() => decodeProgram(nested)).toThrow(TypeError);
        expect(() => decodeProgram({ ...good, instructions: nested })).toThrow(TypeError);

        // Đọc được mà chạy mới tràn thì cũng là hỏng: `run` hứa không ném lỗi.
        let branch: unknown[] = [];
        for (let level = 0; level < 1_000; level += 1) {
            branch = [{ op: 'branch', test: 0, consequent: branch, alternate: [] }];
        }
        expect(() => decodeProgram({ ...good, instructions: branch })).toThrow(TypeError);
    });

    it.each([
        ['an unknown opcode', { op: 'jump', dest: 0 }],
        ['no opcode', { dest: 0, value: 1 }],
        ['a register that is a name', { op: 'constant', dest: 'length', value: 1 }],
        ['a register past the end', { op: 'constant', dest: 9_999, value: 1 }],
        ['a register before the start', { op: 'constant', dest: -1, value: 1 }],
        ['a constant that is text', { op: 'constant', dest: 0, value: '1' }],
        ['text that is a number', { op: 'text', dest: 0, value: 1 }],
        ['an unknown bar field', { op: 'bar', dest: 0, field: 'constructor' }],
        ['an input with no fallback', { op: 'input', dest: 0, name: 'n' }],
        ['an unknown unary operator', { op: 'unary', dest: 0, operator: '+', operand: 0 }],
        ['an unknown operator', { op: 'binary', dest: 0, operator: 'toString', left: 0, right: 0 }],
        ['an operator with one side', { op: 'binary', dest: 0, operator: '+', left: 0 }],
        ['a reference to nothing', { op: 'ref', dest: 0, source: 0 }],
        ['a field with no name', { op: 'field', dest: 0, source: 0 }],
        ['arguments that are text', { op: 'call', dest: 0, name: 'sma', args: 'ab', pure: true }],
        ['an unknown built-in', { op: 'call', dest: 0, name: 'nope', args: [], pure: true }],
        ['too many arguments', { op: 'call', dest: 0, name: 'abs', args: [0, 0], pure: true }],
        ['a call neither pure nor not', { op: 'call', dest: 0, name: 'abs', args: [0] }],
        [
            'argument names that are numbers',
            { op: 'call', dest: 0, name: 'm', args: [0], argNames: [1], pure: false },
        ],
        ['an output with no arguments', { op: 'emit', form: 'plot' }],
        ['an unknown output', { op: 'emit', form: 'rsi', args: [0] }],
        ['a branch with no bodies', { op: 'branch', test: 0 }],
        [
            'a bad instruction inside a branch',
            { op: 'branch', test: 0, consequent: [{ op: 'jump' }], alternate: [] },
        ],
        ['a position that is text', { op: 'constant', dest: 0, value: 1, span: 'x' }],
    ])('decodeProgram rejects %s', (_name, instruction) => {
        const good = encodeProgram(program('plot(close)').lowered) as Record<string, unknown>;
        expect(() => decodeProgram({ ...good, instructions: [instruction] })).toThrow(TypeError);
    });

    it.each([
        ['an empty input', { inputs: [{}] }],
        [
            'an input of an unknown type',
            {
                inputs: [
                    { name: 'n', type: { kind: 'x' }, defaultValue: 1, span: { start: 0, end: 1 } },
                ],
            },
        ],
        ['a name for a register that is not there', { debugNames: [{ register: 99, name: 'x' }] }],
        ['a register with no name', { debugNames: [{ register: 0 }] }],
    ])('decodeProgram rejects %s', (_name, change) => {
        const good = encodeProgram(program('plot(close)').lowered) as Record<string, unknown>;
        expect(() => decodeProgram({ ...good, ...change })).toThrow(TypeError);
    });

    it('either refuses a damaged program or runs it without throwing', () => {
        const good = JSON.stringify(
            encodeProgram(
                program(
                    `import a@1.0.0 as a
input n = int(3, min = 1)
input s = source(close)
input on = bool(true)
b = bbands(s, n, 2)
c = colorWhen(close > open, "red", "blue")
if on {
  plot(b.upper[1], title = "U", colors = c)
} else {
  plotShape(not (close > open), text = "x")
}
fill(b.lower, -b.upper)
plot(a(close, k = n) + foreign("X", close))`,
                ).lowered,
            ),
        );
        const junk = [undefined, null, 'length', '__proto__', -1, 1.5, 0, 9_999, {}, [], [null]];
        /** Mọi đường dẫn tới một giá trị bên trong. */
        const paths = (value: unknown, path: string[] = []): string[][] =>
            typeof value === 'object' && value !== null
                ? Object.entries(value).flatMap(([key, inner]) => [
                      [...path, key],
                      ...paths(inner, [...path, key]),
                  ])
                : [];

        let ran = 0;
        for (const path of paths(JSON.parse(good))) {
            for (const value of junk) {
                const raw = JSON.parse(good) as Record<string, unknown>;
                let at = raw;
                for (const key of path.slice(0, -1)) at = at[key] as Record<string, unknown>;
                at[path.at(-1)!] = value;

                let lowered;
                try {
                    lowered = decodeProgram(raw);
                } catch (error) {
                    expect(error, path.join('.')).toBeInstanceOf(TypeError);
                    continue;
                }
                const copy = { lowered, inputs: lowered.inputs, imports: [], source: '' };
                expect(
                    () => run(copy, { bars: { close: [1, 2, 3], open: [2, 2, 2] } }),
                    `${path.join('.')} = ${JSON.stringify(value)}`,
                ).not.toThrow();
                ran += 1;
            }
        }
        expect(ran).toBeGreaterThan(0);
    });
});

describe('what the package says about itself', () => {
    it('names the version in its package.json', () => {
        const manifest = JSON.parse(
            readFileSync(new URL('../package.json', import.meta.url), 'utf8'),
        ) as { version: string };
        expect(COMPILER_VERSION).toBe(manifest.version);
    });

    it('lists the words a formula cannot use as names', () => {
        expect([...KEYWORDS]).toContain('indicator');
        for (const word of KEYWORDS) {
            expect(compile(`indicator("T")\n${word} = 1`).program, word).toBeNull();
        }
    });
});
