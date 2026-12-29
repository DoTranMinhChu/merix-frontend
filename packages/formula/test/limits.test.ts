import { describe, expect, it } from 'vitest';
import { compile, encodeProgram, MAX_REGISTERS, run } from '../src/index.js';
import { check } from '../src/checker.js';
import { DIAGNOSTIC_CODES } from '../src/diagnostics.js';
import { lower } from '../src/lower.js';
import { parse } from '../src/parser.js';

const HEADER = 'indicator("T")\ninput n = int(1)\n';
const SWITCH = 'input b = bool(true)\n';
/** Bằng trần mã nguồn của hộp cát: mọi đầu vào ác ý dưới đây dài cỡ này. */
const SOURCE_BYTES = 65_536;
const LONG = 'a'.repeat(30_000);

function codes(source: string): string[] {
    return compile(source).diagnostics.map((item) => item.code);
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

/** Số lần bước hạ mã đọc nút trong cùng của `f1`: đo công mà không cần đồng hồ. */
function innermostReads(source: string): number {
    const program = parse(source);
    const checked = check(program, source);
    const first = program.statements.find((statement) => statement.kind === 'function');
    const body = first?.kind === 'function' ? first.body[0] : undefined;
    if (body?.kind !== 'expression') throw new Error('no helper to count');

    const { kind } = body.expression;
    let reads = 0;
    Object.defineProperty(body.expression, 'kind', {
        get: () => {
            reads += 1;
            return kind;
        },
    });
    lower(program, checked);
    return reads;
}

describe('inlined helpers', () => {
    it('fan-out helpers stop at the register cap', () => {
        const started = performance.now();
        expect(codes(fanOut(8, 8, 'x + 1'))).toEqual([DIAGNOSTIC_CODES.nestingTooDeep]);
        // Đủ rộng cho máy đang bận; không có trần thì hết bộ nhớ trước khi tới đây.
        expect(performance.now() - started).toBeLessThan(5_000);
    });

    it.each([
        ['take registers', 'x + 1'],
        ['fold to constants, and so take no register', '1'],
    ])('stops expanding helpers that %s soon after the cap', (_name, base) => {
        const source = fanOut(8, 8, base);
        expect(codes(source)).toEqual([DIAGNOSTIC_CODES.nestingTooDeep]);
        // Khai triển hết là 8^7, hơn hai triệu lần.
        expect(innermostReads(source)).toBeLessThan(200_000);
    });

    it('points at the statement that hit the cap', () => {
        const source = fanOut(8, 8, 'x + 1');
        const [item] = compile(`${source}\nfn after(x) = x\n`).diagnostics;
        expect(item!.start.offset).toBe(source.lastIndexOf('plot('));

        // Chạm trần sau khi hàm đã trả về: vẫn là dòng gọi, không phải dòng trong hàm.
        const later = `${HEADER}fn f(x) {\ny = x\ny + 1\n}\n${'-close\n'.repeat(MAX_REGISTERS - 20)}plot(f(close)${' + close'.repeat(50)})`;
        expect(compile(later).diagnostics.map((found) => found.start.offset)).toEqual([
            later.lastIndexOf('plot('),
        ]);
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
        expect(codes(fill(unit, before))).toEqual([DIAGNOSTIC_CODES.nestingTooDeep]);
    });

    // Hai loại lệnh không chiếm thanh ghi nào: vài kB mã nguồn từng ra hơn 8 MB.
    it.each([
        ['plots', `fn f() {\nif n > 0 {\n${'plot(n)\n'.repeat(300)}}\n1\n}\n`, 300],
        ['branches', `${SWITCH}fn f() {\n${'if b {}\n'.repeat(1_000)}1\n}\n`, 95],
    ])('does not multiply %s, which take no register', (_name, before, calls) => {
        expect(codes(HEADER + before + 'f()\n'.repeat(calls))).toEqual([
            DIAGNOSTIC_CODES.nestingTooDeep,
        ]);
    });

    it.each([
        ['plots', fill('plot(n)\n')],
        ['empty branches', fill('if b {}\n', SWITCH)],
        // Ngay dưới trần công: chương trình to nhất vẫn được nhận.
        [
            'copied branches',
            `${HEADER}${SWITCH}fn f() {\n${'if b {}\n'.repeat(100)}1\n}\n${'f()\n'.repeat(240)}`,
        ],
        [
            'copied plots',
            `${HEADER}fn f() {\nif n > 0 {\n${'plot(n)\n'.repeat(100)}}\n1\n}\n${'f()\n'.repeat(95)}`,
        ],
    ])('keeps a formula made only of %s, at under 4 MB of JSON', (_name, source) => {
        const { program, diagnostics } = compile(source);
        expect(diagnostics).toEqual([]);
        expect(JSON.stringify(encodeProgram(program!.lowered)).length).toBeLessThan(4_000_000);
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
        expect(compile(source).program).toBeNull();
        expect(codes(source)).toContain(DIAGNOSTIC_CODES.nestingTooDeep);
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
        const result = compile(source);
        expect(result.program).toBeNull();
        // Mỗi lỗi đọc mã nguồn hai lần để tìm dòng, nên số lỗi cũng là số công.
        expect(result.diagnostics.length).toBeGreaterThan(0);
        expect(result.diagnostics.length).toBeLessThanOrEqual(600);
    });
});

describe('ids of plots and columns', () => {
    const ids = (source: string) => {
        const { plots, columns } = run(compile(`indicator("T")\n${source}`).program!, {
            bars: { close: [1] },
        });
        return { plots: plots.map((plot) => plot.plotId), columns: columns.map((c) => c.columnId) };
    };

    it.each([
        ['a short title', 8_000, 'a'],
        ['a title as long as the source allows', 3_000, 'a '.repeat(15_000)],
    ])('thousands of plots may share %s', (_name, count, title) => {
        const source = `indicator("T")\nx = "${title}"\n${'plot(1,x)\n'.repeat(count)}`;
        const program = compile(source).program!;
        const started = performance.now();
        const { plots } = run(program, { bars: { close: [1] } });
        // Tính lại từ đầu cho từng đường thì mất nhiều giây; bây giờ là vài trăm mili giây.
        expect(performance.now() - started).toBeLessThan(2_000);
        expect(plots).toHaveLength(count);
        expect(plots.at(-1)!.plotId.endsWith(`a-${count}`)).toBe(true);
    });

    it('are the first free number after the title, whatever other titles look like', () => {
        const titles = [
            'a',
            'A!',
            'a 2',
            'a-2',
            'a-3',
            'a',
            'a-2-2',
            'a-2',
            'a-9',
            '',
            'plot',
            '★',
        ];
        // Cách chậm mà ai cũng đọc ra được: thử lần lượt từ `-2`.
        const naive = (all: readonly string[]) => {
            const taken = new Set<string>();
            for (const title of all) {
                const base = title.toLowerCase().replace(/[^a-z0-9]+/g, '-');
                const name = base.replace(/^-+|-+$/g, '') || 'plot';
                let id = name;
                for (let n = 2; taken.has(id); n += 1) id = `${name}-${n}`;
                taken.add(id);
            }
            return [...taken];
        };

        let state = 1;
        for (let round = 0; round < 50; round += 1) {
            const all = Array.from({ length: 60 }, () => {
                state = (state * 48_271) % 2_147_483_647;
                return titles[state % titles.length]!;
            });
            // Tên trống thì công cụ tự đặt "plot N", nên ở đây thay bằng tên chỉ có ký hiệu.
            const named = all.map((title) => title || '!');
            const expected = naive(named);
            expect(ids(named.map((title) => `plot(1, "${title}")`).join('\n')).plots).toEqual(
                expected,
            );
            expect(ids(named.map((title) => `column("${title}", 1)`).join('\n')).columns).toEqual(
                expected,
            );
        }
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
