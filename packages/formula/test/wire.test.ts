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
        const raw = { ...original.lowered, instructions: [{ value: -Infinity }] };
        expect(
            decodeProgram(JSON.parse(JSON.stringify(encodeProgram(raw as never)))).instructions,
        ).toEqual([{ value: -Infinity }]);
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
            { ...good, instructions: [{ value: { $n: '7' } }] },
        ]) {
            expect(() => decodeProgram(raw), JSON.stringify(raw)).toThrow(TypeError);
        }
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
