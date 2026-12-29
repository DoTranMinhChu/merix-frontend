import { describe, expect, it } from 'vitest';
import { compile, run, type RunRequest } from '../src/index.js';

const BARS = {
    open: [1, 1, 1, 1, 1],
    high: [1, 1, 1, 1, 1],
    low: [1, 1, 1, 1, 1],
    close: [10, 20, 30, 40, 50],
    volume: [1, 2, 3, 4, 5],
    barIndex: [0, 1, 2, 3, 4],
};

const SMA = 'indicator("t")\ninput src = source(close)\nplot(sma(src, 3))';

function exec(source: string, extra: Partial<RunRequest> = {}) {
    const compiled = compile(source);
    expect(compiled.program).toBeDefined();
    return run(compiled.program!, { bars: BARS, ...extra });
}

describe('source input binding', () => {
    it('reads a bar field named in a source param', () => {
        const result = exec(SMA, { params: { src: 'volume' } });
        expect(result.plots[0]!.values).toEqual([null, null, 2, 3, 4]);
    });

    it('reads a host series bound by name', () => {
        const result = exec(SMA, {
            params: { src: '@up' },
            series: { '@up': [10, 20, 30, null, 50] },
        });
        const values = result.plots[0]!.values;
        expect(values[2]).toBe(20);
        expect(values[3]).toBeNull();
        expect(values[4]).toBeNull();
    });

    it('an unknown name reads as missing, not as close', () => {
        const result = exec(SMA, { params: { src: '@nope' } });
        expect(result.plots[0]!.values).toEqual([null, null, null, null, null]);
    });

    it('reads the bars a host series does not reach as missing', () => {
        const result = exec('indicator("t")\ninput src = source(close)\nplot(src)', {
            params: { src: '@up' },
            series: { '@up': [7, 8] },
        });
        expect(result.plots[0]!.values).toEqual([7, 8, null, null, null]);
    });

    it("never reads an object's own machinery as a series", () => {
        // A name that every object answers to must still be an unknown name:
        // reading the prototype's value would hand the formula a function.
        for (const name of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
            const result = exec('indicator("t")\ninput src = source(close)\nplot(src)', {
                params: { src: name },
                series: { '@up': [1, 2, 3, 4, 5] },
            });
            expect(result.plots[0]!.values).toEqual([null, null, null, null, null]);
        }
    });

    it("gives an input named like an object's own machinery its default", () => {
        const plain = exec('indicator("t")\nplot(sma(close, 3))').plots[0]!.values;
        for (const name of ['constructor', '__proto__', 'toString', 'valueOf']) {
            const source = `indicator("t")\ninput ${name} = int(3)\nplot(sma(close, ${name}))`;
            expect(exec(source).plots[0]!.values, name).toEqual(plain);
        }
    });

    it("never reads an object's own machinery as a field", () => {
        // `x` không có kiểu trong thân hàm nên bước kiểm kiểu không chặn được.
        const inherited = [1, 2, 3, 4, 5];
        Object.defineProperty(Object.prototype, 'inherited', {
            value: Float64Array.from(inherited),
            configurable: true,
        });
        try {
            const result = exec('indicator("t")\nfn f(x) = x.inherited\nplot(f(macd(close)))');
            expect(result.plots[0]!.values).toEqual([null, null, null, null, null]);
        } finally {
            delete (Object.prototype as Record<string, unknown>)['inherited'];
        }
    });

    it('reads only series the host gave, never one inherited from a prototype', () => {
        // Array-shaped, so an inherited lookup would read real numbers.
        Object.defineProperty(Object.prototype, '@inherited', {
            value: [1, 2, 3, 4, 5],
            configurable: true,
        });
        try {
            const result = exec('indicator("t")\ninput src = source(close)\nplot(src)', {
                params: { src: '@inherited' },
                series: { '@up': [1, 2, 3, 4, 5] },
            });
            expect(result.plots[0]!.values).toEqual([null, null, null, null, null]);
        } finally {
            delete (Object.prototype as Record<string, unknown>)['@inherited'];
        }
    });

    it('leaves text inputs alone', () => {
        const result = exec('indicator("t")\ninput label = text("x")\nplot(close, title = label)', {
            params: { label: 'y' },
        });
        expect(result.plots[0]!.title).toBe('y');
    });

    it('keeps the author default when no param is given', () => {
        const bound = exec(SMA).plots[0]!.values;
        const plain = exec('indicator("t")\nplot(sma(close, 3))').plots[0]!.values;
        expect(bound).toEqual(plain);
    });
});
