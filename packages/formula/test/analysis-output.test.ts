import { describe, expect, it } from 'vitest';
import { compile, run } from '../src/index.js';
import { DIAGNOSTIC_CODES } from '../src/diagnostics.js';

const HEADER = 'indicator("T")\n';

function bars(length: number): Record<string, number[]> {
    return {
        open: Array.from({ length }, (_value, i) => 100 + i),
        high: Array.from({ length }, (_value, i) => 101 + i),
        low: Array.from({ length }, (_value, i) => 99 + i),
        close: Array.from({ length }, (_value, i) => 100 + i),
        volume: Array.from({ length }, (_value, i) => 1_000 + i),
        barIndex: Array.from({ length }, (_value, i) => i),
        time: Array.from({ length }, (_value, i) => 1_700_000_000_000 + i * 86_400_000),
    };
}

function output(source: string, length = 5) {
    const compiled = compile(HEADER + source);
    const errors = compiled.diagnostics.filter((item) => item.severity === 'error');
    expect(
        errors.map((item) => item.message),
        'unexpected errors',
    ).toEqual([]);

    const outcome = run(compiled.program!, { bars: bars(length) });
    const fatal = outcome.diagnostics.filter((item) => item.severity === 'error');
    expect(
        fatal.map((item) => item.message),
        'unexpected runtime errors',
    ).toEqual([]);
    return outcome;
}

function codes(source: string): string[] {
    return compile(HEADER + source).diagnostics.map((item) => item.code);
}

describe('analysis output', () => {
    describe('filter', () => {
        it('reports the bars where the condition held', () => {
            const result = output('filter(close > 102)');
            expect(result.filter).toEqual([false, false, false, true, true]);
        });

        it('treats an absent value as not matching', () => {
            const result = output('filter(sma(close, 3) > 100)');
            expect(result.filter?.slice(0, 2)).toEqual([false, false]);
        });

        it('is absent when the formula declares none', () => {
            expect(output('plot(close)').filter).toBeNull();
        });

        it('refuses a second filter', () => {
            expect(codes('filter(close > 1)\nfilter(close > 2)')).toContain(
                DIAGNOSTIC_CODES.duplicateDeclaration,
            );
        });

        it('refuses a filter that is not a condition', () => {
            expect(codes('filter("yes")')).toContain(DIAGNOSTIC_CODES.typeMismatch);
        });
    });

    describe('column', () => {
        it('carries a name and a value per bar', () => {
            const result = output('column("Close", close)');
            expect(result.columns).toHaveLength(1);
            expect(result.columns[0]!.name).toBe('Close');
            expect(result.columns[0]!.values).toEqual([100, 101, 102, 103, 104]);
        });

        it('keeps the order they were written in', () => {
            const result = output('column("A", close)\ncolumn("B", volume)\ncolumn("C", high)');
            expect(result.columns.map((entry) => entry.name)).toEqual(['A', 'B', 'C']);
        });

        it('takes a format and a decimal count', () => {
            const result = output('column("Change", close, format = "percent", decimals = 1)');
            expect(result.columns[0]!.format).toBe('percent');
            expect(result.columns[0]!.decimals).toBe(1);
        });

        it('defaults to a plain number', () => {
            const result = output('column("X", close)');
            expect(result.columns[0]!.format).toBe('number');
            expect(result.columns[0]!.decimals).toBeNull();
        });

        it('takes a colour scale, for reading a table at a glance', () => {
            const result = output('column("Change", close, colorScale = "diverging")');
            expect(result.columns[0]!.colorScale).toBe('diverging');
        });

        it('falls back rather than failing on a computed format it does not know', () => {
            const result = output('f = "nonsense"\ncolumn("X", close, format = f)');
            expect(result.columns[0]!.format).toBe('number');
        });

        it('gives each column a stable id, even when two share a name', () => {
            const result = output('column("X", close)\ncolumn("X", volume)');
            const ids = result.columns.map((entry) => entry.columnId);
            expect(new Set(ids).size).toBe(2);
        });

        it('refuses a column with no name', () => {
            expect(codes('column(close)')).toContain(DIAGNOSTIC_CODES.wrongArgumentCount);
        });
    });

    describe('the two together', () => {
        it('is what a scan is: a condition and the numbers to show beside it', () => {
            const result = output(
                'filter(close > 102)\ncolumn("Close", close)\ncolumn("Vol", volume)',
            );

            expect(result.filter).toEqual([false, false, false, true, true]);
            expect(result.columns).toHaveLength(2);
        });

        it('coexists with plots, because one formula serves both', () => {
            const result = output('plot(close)\nfilter(close > 102)\ncolumn("Close", close)');

            expect(result.plots).toHaveLength(1);
            expect(result.filter).not.toBeNull();
            expect(result.columns).toHaveLength(1);
        });
    });
});
