import { describe, expect, it } from 'vitest';
import { compile, encodeProgram, MAX_REGISTERS, run } from '../src/index.js';
import { DIAGNOSTIC_CODES } from '../src/diagnostics.js';

const HEADER = 'indicator("T")\ninput n = int(1)\n';
/** Bằng trần mã nguồn của hộp cát: mọi đầu vào ác ý dưới đây dài cỡ này. */
const SOURCE_BYTES = 65_536;
const LONG = 'a'.repeat(30_000);

function codes(source: string): string[] {
    return compile(source).diagnostics.map((item) => item.code);
}

/** Biên dịch và đo; trả thêm số mili giây. */
function timed(source: string) {
    const started = performance.now();
    const result = compile(source);
    return { result, elapsed: performance.now() - started };
}

/** `levels` hàm, mỗi hàm gọi hàm trước `calls` lần. */
function fanOut(levels: number, calls: number, base: string): string {
    let source = `${HEADER}fn f1(x) = ${base}\n`;
    for (let level = 2; level <= levels; level += 1) {
        source += `fn f${level}(x) = ${Array.from({ length: calls }, () => `f${level - 1}(x)`).join(' + ')}\n`;
    }
    return `${source}plot(f${levels}(close))`;
}

/** Lặp `unit` cho đầy một công thức cỡ trần mã nguồn. */
function fill(unit: string, before = '', after = ''): string {
    const room = SOURCE_BYTES - HEADER.length - before.length - after.length;
    return HEADER + before + unit.repeat(Math.floor(room / unit.length)) + after;
}

describe('inlined helpers', () => {
    it('fan-out helpers stop at the register cap', () => {
        const { result, elapsed } = timed(fanOut(8, 8, 'x + 1'));
        expect(result.program).toBeNull();
        expect(result.diagnostics.map((item) => item.code)).toEqual([
            DIAGNOSTIC_CODES.nestingTooDeep,
        ]);
        expect(elapsed).toBeLessThan(500);
    });

    it('fan-out helpers that fold to constants, and so take no register, stop too', () => {
        const { result, elapsed } = timed(fanOut(8, 50, '1'));
        expect(result.program).toBeNull();
        expect(result.diagnostics.map((item) => item.code)).toEqual([
            DIAGNOSTIC_CODES.nestingTooDeep,
        ]);
        expect(elapsed).toBeLessThan(500);
    });

    it('takes exactly the cap and refuses one more', () => {
        // `close` chiếm một thanh ghi, mỗi dòng `-close` thêm một.
        const lines = (count: number): string => `indicator("T")\n${'-close\n'.repeat(count)}`;
        const full = compile(lines(MAX_REGISTERS - 1));
        expect(full.program?.lowered.registerCount).toBe(MAX_REGISTERS);
        expect(codes(lines(MAX_REGISTERS))).toEqual([DIAGNOSTIC_CODES.nestingTooDeep]);
    });

    it.each([
        ['a long string', `t = "${LONG}"\n`, 'if n > 0 {\nplot(close, t)\n}\n'],
        ['a long module path', `import a@1.0.0 as m\nf = m.${LONG}\n`, 'f()\n'],
        ['a long field', `fn f(x) = x.${LONG}\nm = macd(close, 12, 26, 9)\n`, 'plot(f(m))\n'],
        ['a long argument name', `import a@1.0.0 as m\nfn f() = m(${LONG} = 1)\n`, 'f()\n'],
        ['a long local name', `fn f(x) {\n${LONG} = x\nx\n}\n`, 'plot(f(close))\n'],
    ])('does not copy %s into thousands of instructions', (_name, before, unit) => {
        const { result } = timed(fill(unit, before));
        const size =
            result.program === null
                ? 0
                : JSON.stringify(encodeProgram(result.program.lowered)).length;
        expect(size).toBeLessThan(4_000_000);
    });
});

describe('source that would overflow the stack', () => {
    it.each([
        ['minus signs', fill('- ', 'plot(', '1)')],
        ['nots', fill('not ', 'plot(', 'true)')],
        ['a chain of sums', fill('close+', 'plot(', 'close)')],
        ['a chain of members', fill('.a', 'import a@1.0.0 as m\nplot(m', ')')],
        ['a chain of calls', fill('()', 'import a@1.0.0 as m\nplot(m', ')')],
        ['a chain of offsets', fill('[0]', 'plot(close', ')')],
        ['a constant offset', fill('0+', 'plot(close[', '0])')],
        ['blocks in blocks', fill('if n>0 {\n')],
        ['blocks in blocks on one line', fill('if n>0 {')],
        [
            'chains inside parentheses',
            `${HEADER}plot(${'('.repeat(100)}1${`${'+1'.repeat(200)})`.repeat(100)})`,
        ],
    ])('answers %s with a diagnostic', (_name, source) => {
        const { result, elapsed } = timed(source);
        expect(result.program).toBeNull();
        expect(result.diagnostics.map((item) => item.code)).toContain(
            DIAGNOSTIC_CODES.nestingTooDeep,
        );
        expect(elapsed).toBeLessThan(1_000);
    });

    it('survives helpers that are each as deep as the parser allows', () => {
        let source = `${HEADER}fn f0(x) = x\n`;
        for (let level = 1; level <= 8; level += 1) {
            source += `fn f${level}(x) = ${'abs('.repeat(120)}f${level - 1}(x${' + 1'.repeat(100)})${')'.repeat(120)}\n`;
        }
        expect(codes(`${source}plot(f7(close))`)).toEqual([DIAGNOSTIC_CODES.nestingTooDeep]);
    });

    it('survives helpers whose blocks are as deep as the parser allows', () => {
        let source = `${HEADER}fn f0(x) = x\n`;
        for (let level = 1; level <= 7; level += 1) {
            source += `fn f${level}(x) {\n${'if n > 0 {\n'.repeat(110)}f${level - 1}(x)\n${'}\n'.repeat(110)}x\n}\n`;
        }
        expect(codes(`${source}plot(f7(close))`)).toEqual([DIAGNOSTIC_CODES.nestingTooDeep]);
    });
});

describe('a flood of mistakes', () => {
    it.each([
        ['stray characters', fill('$')],
        ['unknown names', fill('z\n')],
        ['broken statements', fill(')\n')],
        ['bad calls', fill('sma()\n')],
    ])('keeps %s to a list an editor can show', (_name, source) => {
        const { result, elapsed } = timed(source);
        expect(result.program).toBeNull();
        expect(result.diagnostics.length).toBeGreaterThan(0);
        expect(result.diagnostics.length).toBeLessThanOrEqual(600);
        expect(elapsed).toBeLessThan(1_000);
    });
});

describe('a normal formula', () => {
    it('stays far below the cap', () => {
        const samples = [
            'plot(rsi(close, 14))\nhline(70)\nhline(30)',
            'm = macd(close, 12, 26, 9)\nplot(m.macd)\nplot(m.signal)\nplot(m.histogram, style = "histogram")',
            'b = bbands(close, 20, 2)\nfill(b.lower, b.upper)',
            'fn band(src, n) {\n  basis = sma(src, n)\n  basis + stdev(src, n)\n}\nplot(band(close, 20) - band(open, 20))',
            'if n > 0 {\n  plotShape(close > open, text = "up")\n} else {\n  plot(low)\n}',
        ];
        for (const sample of samples) {
            const result = compile(HEADER + sample);
            expect(result.diagnostics, sample).toEqual([]);
            expect(result.program!.lowered.registerCount, sample).toBeLessThan(MAX_REGISTERS / 100);
        }
    });

    it('may add up a hundred terms', () => {
        const result = compile(`${HEADER}plot(${Array(100).fill('close').join(' + ')})`);
        expect(result.diagnostics).toEqual([]);
        expect(run(result.program!, { bars: { close: [2] } }).plots[0]!.values).toEqual([200]);
    });
});
