import { describe, expect, it } from 'vitest';
import { compile, signalsOf } from '../src/index.js';

function signals(source: string) {
    const { program, diagnostics } = compile(`indicator("T")\n${source}`);
    expect(
        diagnostics.filter((item) => item.severity === 'error'),
        source,
    ).toEqual([]);
    return signalsOf(program!.lowered);
}

describe('signalsOf', () => {
    it.each([
        ['filter(close > 1)', ['FILTER']],
        ['column("Close", close)', ['COLUMN']],
        ['buy(close > 1)', ['BUY']],
        ['sell(close > 1)', ['SELL']],
        ['plot(close)', []],
    ])('names what the formula declares: %s', (source, expected) => {
        expect(signals(source)).toEqual(expected);
    });

    it('lists each signal once, in one order, however the formula is written', () => {
        const source =
            'sell(close < 1)\nbuy(close > 1)\ncolumn("A", close)\ncolumn("B", open)\nfilter(close > 1)';
        expect(signals(source)).toEqual(['FILTER', 'COLUMN', 'BUY', 'SELL']);
    });

    it('a call in brackets is found', () => {
        expect(signals('(filter)(close > 1)')).toEqual(['FILTER']);
        expect(signals('buy /* x */ (close > 1)')).toEqual(['BUY']);
    });

    it('a call inside a comment is not', () => {
        expect(signals('// filter(close > 1)\n/* buy(close > 1) */\nplot(close)')).toEqual([]);
        expect(signals('plot(close, title = "filter(close > 1)")')).toEqual([]);
    });

    it('a call inside a block is found, whichever branch runs', () => {
        const source =
            'input on = bool(true)\nif on {\nplot(close)\n} else {\nif on {\nbuy(close > 1)\n}\n}';
        expect(signals(source)).toEqual(['BUY']);
    });

    it("an imported call is not the caller's own", () => {
        expect(signals('import m@1.0.0 as m\nplot(m.filter(close))')).toEqual([]);
        expect(signals('import m@1.0.0 as m\nplot(m(close))\nbuy(m.sell(close) > 0)')).toEqual([
            'BUY',
        ]);
    });
});
