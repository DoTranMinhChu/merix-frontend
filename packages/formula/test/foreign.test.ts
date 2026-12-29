import { describe, expect, it } from 'vitest';
import { compile, run, usesForeign } from '../src/index.js';

const HEADER = 'indicator("T")\n';

const TIMES = [1_000, 2_000, 3_000, 4_000];

function bars(): Record<string, number[]> {
    return {
        open: [100, 101, 102, 103],
        high: [101, 102, 103, 104],
        low: [99, 100, 101, 102],
        close: [100, 110, 120, 130],
        volume: [10, 20, 30, 40],
        barIndex: [0, 1, 2, 3],
        time: [...TIMES],
    };
}

/** VNINDEX, missing the third bar — a halt, or a different calendar. */
const FOREIGN = {
    VNINDEX: {
        time: [1_000, 2_000, 4_000],
        close: [1_000, 1_100, 1_300],
        open: [1_000, 1_100, 1_300],
        high: [1_000, 1_100, 1_300],
        low: [1_000, 1_100, 1_300],
        volume: [1, 1, 1],
    },
};

function output(source: string, foreign = FOREIGN) {
    const compiled = compile(HEADER + source);
    const errors = compiled.diagnostics.filter((item) => item.severity === 'error');
    expect(
        errors.map((item) => item.message),
        'unexpected errors',
    ).toEqual([]);
    return run(compiled.program!, { bars: bars(), foreign });
}

/**
 * Reading another instrument.
 *
 * Relative strength against VNINDEX is a core Vietnamese-market workflow.
 * The hard part is alignment: the other instrument has its own calendar.
 */
describe('foreign symbols', () => {
    it('reads a series from another instrument', () => {
        const result = output('plot(foreign("VNINDEX", close))');
        expect(result.plots[0]!.values[0]).toBe(1_000);
        expect(result.plots[0]!.values[1]).toBe(1_100);
    });

    it('aligns by timestamp, not by index', () => {
        // The foreign series has three bars to this one's four. Aligning by
        // index would put the wrong day's index beside today's price, which is
        // a relative-strength line that is quietly wrong.
        const result = output('plot(foreign("VNINDEX", close))');
        expect(result.plots[0]!.values[3]).toBe(1_300);
    });

    it('is absent where the other instrument did not trade', () => {
        // Never the previous value carried forward: carrying forward silently
        // invents data, and an indicator built on it reports a move that did
        // not happen.
        expect(output('plot(foreign("VNINDEX", close))').plots[0]!.values[2]).toBeNull();
    });

    it('computes relative strength, which is the point', () => {
        const result = output('plot(close / foreign("VNINDEX", close))');
        expect(result.plots[0]!.values[0]).toBeCloseTo(0.1, 9);
    });

    it('is absent throughout for an instrument the host did not supply', () => {
        // Absent rather than an error: a user who cannot read an instrument
        // cannot read it through `foreign` either, and the formula still runs.
        const result = output('plot(foreign("NOPE", close))');
        expect(result.plots[0]!.values.every((value) => value === null)).toBe(true);
    });

    it('is absent for a field the other instrument has no series for', () => {
        const result = output('plot(foreign("VNINDEX", volume))', {
            VNINDEX: { time: [1_000], close: [1] },
        } as never);
        expect(result.plots[0]!.values[0]).toBeNull();
    });

    it('refuses a symbol that is not a literal', () => {
        // The authorization check happens before the run, against the symbols
        // the formula names. A computed symbol could not be checked.
        expect(compile(HEADER + 'plot(foreign(close, close))').diagnostics.length).toBeGreaterThan(
            0,
        );
    });

    it.each([
        ['a plain call', 'plot(foreign("VNINDEX", close))', true],
        ['brackets around the name', 'plot((foreign)("VNINDEX", close))', true],
        ['a comment before the bracket', 'plot(foreign /* x */ ("VNINDEX", close))', true],
        ['a helper', 'fn f(x) = foreign("VNINDEX", close)\nplot(f(1))', true],
        [
            'a helper called by a helper',
            'fn f(x) = foreign("VNINDEX", close)\nfn g(x) = f(x) + 1\nplot(g(1))',
            true,
        ],
        [
            'nested blocks',
            'input on = bool(true)\nif on {\nplot(close)\n} else {\nif on {\nplot(foreign("VNINDEX", close))\n}\n}',
            true,
        ],
        ['no call', 'plot(close)', false],
        ['a commented-out call', '// foreign("VNINDEX", close)\nplot(close)', false],
        ['a string', 'plot(close, title = "foreign(1)")', false],
        ['a member of an import', 'import m@1.0.0 as m\nplot(m.foreign(close))', false],
        // Không ai đọc kết quả thì bộ biên dịch bỏ lời gọi: chương trình không chạy nó.
        ['a result nobody reads', 'x = foreign("VNINDEX", close)\nplot(close)', false],
    ])('usesForeign: %s', (_, source, expected) => {
        const { program } = compile(HEADER + source);
        expect(usesForeign(program!.lowered)).toBe(expected);
    });
});
