import { describe, expect, it } from 'vitest';
import { compile, COMPILER_VERSION, run } from '../src/index.js';

/**
 * What a few formulas give, to the last digit.
 *
 * A hidden version runs the program frozen when it was published; an open one is
 * compiled again from its source. A red test here means the same text now gives
 * another result: raise `COMPILER_VERSION` (and `version` in `package.json`) before
 * writing the new numbers down, and publish hidden versions again.
 */
const CLOSE = [20, 21, 20.5, 22, 23.5, 23, 22, 24, 25, 24.5, 26, 25];
const BARS = {
    open: CLOSE.map((value, i) => CLOSE[i - 1] ?? value),
    high: CLOSE.map((value) => value + 1),
    low: CLOSE.map((value) => value - 0.5),
    close: CLOSE,
    volume: CLOSE.map((_, i) => 1_000 + 100 * i),
    barIndex: CLOSE.map((_, i) => i),
    time: CLOSE.map((_, i) => Date.UTC(2026, 0, 5) + i * 86_400_000),
};

const FORMULAS: Record<string, readonly (number | null)[]> = {
    'plot(ema(close, 3))': [
        null,
        null,
        20.5,
        21.25,
        22.375,
        22.6875,
        22.34375,
        23.171875,
        24.0859375,
        24.29296875,
        25.146484375,
        25.0732421875,
    ],
    'plot(rsi(close, 3))': [
        null,
        null,
        null,
        83.33333333333334,
        90.47619047619048,
        74.50980392156863,
        48.71794871794872,
        74.84276729559748,
        81.79749715585893,
        67.75029446407538,
        81.80851770646468,
        56.972977975198965,
    ],
    'plot(rsi(ema(close, 3), 4))': [
        null,
        null,
        null,
        null,
        null,
        null,
        86.41975308641975,
        90.54441260744986,
        93.46534653465346,
        94.02294224189978,
        95.9313210648888,
        92.55033261377153,
    ],
    'plot(atr(3))': [
        null,
        null,
        1.6666666666666667,
        1.9444444444444446,
        2.1296296296296298,
        1.9197530864197532,
        1.7798353909465021,
        2.186556927297668,
        2.124371284865112,
        1.916247523243408,
        2.110831682162272,
        1.9072211214415147,
    ],
    'm = macd(close, 2, 4, 3)\nplot(m.histogram)': [
        null,
        null,
        null,
        null,
        null,
        -0.11814814814815,
        -0.3028888888888884,
        0.05288395061728346,
        0.13257810699588357,
        -0.07551623593964296,
        0.07532971888431672,
        -0.16175876827312885,
    ],
    'b = bbands(close, 4, 1.5)\nplot(b.upper)': [
        null,
        null,
        null,
        21.984264959331178,
        23.46846588560844,
        23.96846588560844,
        23.599278579257494,
        24.234264959331178,
        25.177050983124843,
        25.583206296089557,
        25.984264959331178,
        25.942293551913878,
    ],
    's = supertrend(1, 3)\nplot(s.line)': [
        null,
        null,
        22.416666666666668,
        22.416666666666668,
        21.62037037037037,
        21.62037037037037,
        21.62037037037037,
        22.06344307270233,
        23.125628715134887,
        23.125628715134887,
        24.13916831783773,
        24.13916831783773,
    ],
    'plot(iif(not close > open and close > 20.5, 1, 0))': [0, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0, 1],
    'input kind = text("EMA")\nif kind == "EMA" {\nplot(ema(close, 2))\n} else {\nplot(close)\n}': [
        null,
        20.5,
        20.5,
        21.5,
        22.833333333333336,
        22.944444444444443,
        22.314814814814817,
        23.438271604938272,
        24.479423868312757,
        24.493141289437588,
        25.49771376314586,
        25.165904587715286,
    ],
    'fn gap(a, b) = (a - b) / b * 100\nplot(gap(close, close[2]))': [
        null,
        null,
        2.5,
        4.761904761904762,
        14.634146341463413,
        4.545454545454546,
        -6.382978723404255,
        4.3478260869565215,
        13.636363636363635,
        2.083333333333333,
        4,
        2.0408163265306123,
    ],
    'plot(-close % 7 + interval() / 1440)': [-5, 1, -5.5, 0, -1.5, -1, 0, -2, -3, -2.5, -4, -3],
};

describe(`compiler ${COMPILER_VERSION}`, () => {
    it('is the version these numbers were written down with', () => {
        expect(COMPILER_VERSION).toBe('0.2.0');
    });

    it.each(Object.entries(FORMULAS))('%s', (body, expected) => {
        const { program, diagnostics } = compile(`indicator("F")\n${body}`);
        expect(diagnostics).toEqual([]);
        const out = run(program!, { bars: BARS, intervalMinutes: 1440 });
        expect(out.plots[0]!.values).toEqual(expected);
    });
});
