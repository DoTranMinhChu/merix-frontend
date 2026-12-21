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

/**
 * `buy` and `sell` — what a formula produces when it is run as a strategy.
 *
 * In the language rather than beside it, for the same reason `filter` is:
 * one formula and four run modes. A strategy expressed as two separate
 * sources would be two formulas that cannot see each other's values, and
 * every real rule — "sell at the same average that said buy" — needs them
 * in one place.
 */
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
        // Null rather than an array of false: a formula with no `buy` is not a
        // strategy that never enters, it is not a strategy.
        const outcome = output('plot(close)');

        expect(outcome.buy).toBeNull();
        expect(outcome.sell).toBeNull();
    });

    it('reads an absent bar as no signal', () => {
        // A bar the formula could not decide about is how a backtest takes
        // trades nobody asked for.
        // `ref` past the start of the series is absent on the first bars.
        expect(output('buy(ref(close, 10) > 0)').buy).toEqual([false, false, false, false, false]);
    });

    it('refuses two entry conditions', () => {
        // Two conditions are two answers with no rule for which wins.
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
        // The same formula, drawn and traded: an author checking a rule wants
        // to see the line it is made of.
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
