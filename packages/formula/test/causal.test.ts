import { describe, expect, it } from 'vitest';
import {
    compile,
    hasRunningTotal,
    isCausal,
    REFERENCE,
    run,
    type FunctionSignature,
    type ImportedProgram,
} from '../src/index.js';

/**
 * Nến 5 phút, sang ngày mới ở nến 106: nến 199 nằm giữa một ngày, nên hàm nhìn sang nến
 * sau sẽ lộ ra.
 */
const close = Array.from({ length: 300 }, (_v, i) => 100 + Math.sin(i / 7) * 6 + Math.sin(i) * 2);
const time = close.map((_v, i) => 1_700_036_000_000 + i * 300_000);
const BARS = {
    open: close.map((value, i) => value - Math.sin(i / 5)),
    high: close.map((value) => value + 1.5),
    low: close.map((value) => value - 1.5),
    close,
    volume: close.map((_v, i) => 1_000 + ((i * 37) % 211)),
    barIndex: close.map((_v, i) => i),
    time,
};
const PREFIX = 200;

function program(source: string) {
    const compiled = compile(`indicator("T")\n${source}`);
    expect(compiled.diagnostics, source).toEqual([]);
    return compiled.program!;
}

/** Kết quả trên `length` nến đầu. */
function outputs(source: string, length: number) {
    const cut = (values: readonly number[]) => values.slice(0, length);
    const outcome = run(program(source), {
        bars: Object.fromEntries(Object.entries(BARS).map(([name, values]) => [name, cut(values)])),
        foreign: { VNINDEX: BARS },
    });
    expect(outcome.diagnostics, source).toEqual([]);
    return outcome.plots.map(({ values, colors }) => ({
        values: values.slice(0, PREFIX),
        colors: colors?.slice(0, PREFIX) ?? null,
    }));
}

/** Đối số theo tên tham số: chuỗi điều kiện khác chuỗi giá, độ dài là số nguyên nhỏ. */
function argument({ name, type }: FunctionSignature['parameters'][number]): string {
    if (name === 'condition') return 'close > open';
    if (name === 'symbol') return '"VNINDEX"';
    if (name === 'b') return 'sma(close, 5)';
    if (name === 'field') return 'high';
    // Có một khoảng trống ở nến đầu, để `na` và `nz` có việc làm.
    if (name === 'value') return 'close[1]';
    if (name === 'slow') return '9';
    if (name === 'lower' || name === 'start' || name === 'increment') return '0.02';
    if (type.kind === 'string') return `"${name}"`;
    if (type.kind === 'int') return '5';
    if (type.kind === 'number') return '2';
    return 'close';
}

/** Công thức vẽ hết những gì một hàm trả về. */
function plotting(signature: FunctionSignature): string {
    const args = signature.parameters.map(argument).join(', ');
    const value = `x = ${signature.name}(${args})\n`;
    const { returns } = signature;
    if (returns.kind === 'colorSeries') return `${value}plot(close, colors = x)`;
    if (returns.kind !== 'record') return `${value}plot(x)`;
    return (
        value +
        Object.keys(returns.fields)
            .map((field) => `plot(x.${field})`)
            .join('\n')
    );
}

const VALUES = REFERENCE.filter((signature) => signature.emitsOutput !== true);

describe('isCausal', () => {
    it('runs every built-in that returns a value', () => {
        expect(VALUES.length).toBeGreaterThan(60);
    });

    it.each(VALUES.map((signature) => [signature.name, plotting(signature)]))(
        'every built-in except the ones it names gives the same prefix: %s',
        (_name, source) => {
            const full = outputs(source, 300);
            const short = outputs(source, PREFIX);
            const drawn = full.some(
                ({ values, colors }) =>
                    values.some((value) => value !== null && value !== 0) &&
                    (colors === null || colors.some((color) => color !== null)),
            );
            expect(drawn, 'drew nothing to compare').toBe(true);

            const same = JSON.stringify(full) === JSON.stringify(short);
            expect(same).toBe(isCausal({ lowered: program(source).lowered }));
        },
    );

    it('names exactly the two that read ahead', () => {
        const reading = VALUES.filter(
            (signature) => !isCausal({ lowered: program(plotting(signature)).lowered }),
        );
        expect(reading.map((signature) => signature.name)).toEqual([
            'isLastBarOfSession',
            'lastValue',
        ]);
    });

    it('lastValue is found inside a branch and inside an import', () => {
        const lowered = (source: string) => program(source).lowered;
        const importing = 'import a@1.0.0 as a\nplot(a())';
        const from = (source: string, imports?: ReadonlyMap<string, ImportedProgram>) => ({
            lowered: lowered(source),
            inputs: [],
            ...(imports === undefined ? {} : { imports }),
        });
        const last = from('plot(lastValue(close))');
        const plain = from('plot(close)');

        expect(isCausal(plain)).toBe(true);
        for (const body of [
            'input on = bool(true)\nif on {\nplot(lastValue(close))\n}',
            'input on = bool(true)\nif on {\nplot(close)\n} else {\nif on {\nhline(lastValue(close))\n}\n}',
            'fn f(x) = x - lastValue(x)\nplot(f(close))',
        ]) {
            expect(isCausal(from(body)), body).toBe(false);
        }

        expect(isCausal(from(importing, new Map([['a', plain]])))).toBe(true);
        expect(isCausal(from(importing, new Map([['a', last]])))).toBe(false);
        const middle = from(importing, new Map([['a', last]]));
        expect(isCausal(from(importing, new Map([['a', middle]])))).toBe(false);
        // Không có chương trình thì lời gọi đọc ra khoảng trống, ở mọi độ dài.
        expect(isCausal(from(importing))).toBe(true);
    });

    it('a running total is found in the formula and in what it imports', () => {
        const from = (body: string, imports?: ReadonlyMap<string, ImportedProgram>) => ({
            lowered: program(body).lowered,
            inputs: [],
            ...(imports === undefined ? {} : { imports }),
        });
        const importing = 'import a@1.0.0 as a\nplot(a())';
        const total = from('plot(cum(volume))');
        expect(hasRunningTotal(total)).toBe(true);
        const branch = 'input on = bool(true)\nfn f(x) = cum(x)\nif on {\nplot(f(close))\n}';
        expect(hasRunningTotal(from(branch))).toBe(true);
        expect(hasRunningTotal(from('plot(sum(volume, 20))'))).toBe(false);
        expect(hasRunningTotal(from(importing, new Map([['a', from('plot(close)')]])))).toBe(false);
        const middle = from(importing, new Map([['a', total]]));
        expect(hasRunningTotal(from(importing, new Map([['a', middle]])))).toBe(true);
        // Đọc tới nến đầu chứ không đọc nến sau.
        expect(isCausal(total)).toBe(true);
    });

    it('ends on a program that imports itself', () => {
        const own = new Map<string, ImportedProgram>();
        const loop = {
            lowered: program('import a@1.0.0 as a\nplot(a())').lowered,
            inputs: [],
            imports: own,
        };
        own.set('a', loop);
        expect(isCausal(loop)).toBe(true);
    });
});
