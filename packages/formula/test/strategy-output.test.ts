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
    expect(
        outcome.diagnostics.filter((item) => item.severity === 'error').map((item) => item.message),
        'unexpected runtime errors',
    ).toEqual([]);
    return outcome;
}

function codes(source: string): string[] {
    return compile(HEADER + source).diagnostics.map((item) => item.code);
}

describe('strategy output', () => {
    it('reports the bars the entry condition held on', () => {
        expect(output('buy(close > 102)').buy).toEqual([false, false, false, true, true]);
    });

    it('reports the exit condition on its own axis', () => {
        const outcome = output('buy(close > 102)\nsell(close > 103)');

        expect(outcome.buy).toEqual([false, false, false, true, true]);
        expect(outcome.sell).toEqual([false, false, false, false, true]);
    });

    it('says nothing when the formula never asked the question', () => {
        const outcome = output('plot(close)');

        expect(outcome.buy).toBeNull();
        expect(outcome.sell).toBeNull();
    });

    it('reads an absent bar as no signal', () => {
        // `ref` lùi quá đầu dãy là khoảng trống.
        expect(output('buy(ref(close, 10) > 0)').buy).toEqual([false, false, false, false, false]);
    });

    it('refuses two entry conditions', () => {
        expect(codes('buy(close > 1)\nbuy(close > 2)')).toContain(
            DIAGNOSTIC_CODES.duplicateDeclaration,
        );
    });

    it('refuses two exit conditions', () => {
        expect(codes('sell(close > 1)\nsell(close > 2)')).toContain(
            DIAGNOSTIC_CODES.duplicateDeclaration,
        );
    });

    it('lets a strategy plot what it is trading on', () => {
        const outcome = output('buy(close > ema(close, 2))\nplot(ema(close, 2))');

        expect(outcome.plots.length).toBe(1);
        expect(outcome.buy?.length).toBe(5);
    });

    it('can be a scan and a strategy at once', () => {
        const outcome = output('filter(close > 102)\nbuy(close > 103)');

        expect(outcome.filter).toEqual([false, false, false, true, true]);
        expect(outcome.buy).toEqual([false, false, false, false, true]);
    });
});
