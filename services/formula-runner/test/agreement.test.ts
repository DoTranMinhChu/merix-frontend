import { aggregateBars, toDailyBars } from '@merix/market';
import { describe, expect, it } from 'vitest';
import { toColumns } from '../../../src/terminal/formula/columns';
import { createEngine } from '../../../src/terminal/formula/engine';
import type { ProgramBundle, SafeOutput } from '../../../src/terminal/formula/protocol';
import {
    BOLLINGER,
    emaFormula,
    PIVOTS,
    rsiFormula,
} from '../../../src/terminal/indicators/catalogue';
import { runJob, type RunBody } from '../src/run';
import { bodyOf, CHART_BARS, stored } from './fixtures/programs';

const SIGNALS = `indicator("Signals")
input n = int(9, min = 1)
up = crossover(close, ema(close, n))
plotShape(up, shape = "triangleUp", text = "Mua", price = low)
column("Volume", volume)
column("Bar", barIndex)
buy(up)
plot(close, colors = colorWhen(up, "green", "red"))
`;

/** Đúng đường của trình duyệt: nến API → nến engine → gộp khung → engine trong worker. */
function inBrowser(timeframe: string, bundle: Partial<ProgramBundle>) {
    const bars = aggregateBars(toDailyBars(CHART_BARS), timeframe);
    const ran = createEngine().run(
        { key: 'k', source: '', imports: [], library: [], ...bundle },
        {},
        toColumns(bars),
        timeframe,
    );
    if (!ran.ok) throw new Error(JSON.stringify(ran));
    return { times: bars.map((bar) => bar.time), output: ran.output };
}

function onServer(over: Partial<RunBody>): { times: readonly number[]; output: SafeOutput } {
    const reply = runJob(bodyOf(over));
    if (!reply.ok) throw new Error(JSON.stringify(reply));
    return { times: reply.result.times, output: reply.result.output };
}

describe('agrees with the browser on every timeframe', () => {
    const formulas = {
        EMA: emaFormula(20, '#F59E0B'),
        RSI: rsiFormula(14, '#A78BFA'),
        Bollinger: BOLLINGER,
        Pivots: PIVOTS,
        signals: SIGNALS,
        interval: 'indicator("I")\nplot(interval())',
    };
    for (const [name, source] of Object.entries(formulas)) {
        it.each(['1D', '3D', '1W', '2W', '1M', '6M'])(`${name} on %s`, (timeframe) => {
            const expected = inBrowser(timeframe, { source });
            expect(expected.output.plots[0]!.values).toHaveLength(expected.times.length);

            expect(onServer({ programs: [stored(1, source)], timeframe })).toEqual(expected);
            expect(onServer({ root: { source, imports: [] }, timeframe })).toEqual(expected);
        });
    }

    it.each([
        ['1D', 1440],
        ['3D', 3 * 1440],
        ['1W', 7 * 1440],
        ['2W', 14 * 1440],
        ['1M', 30 * 1440],
        ['6M', 180 * 1440],
    ])('interval() on %s is %i minutes, wherever the bars start', (timeframe, minutes) => {
        const source = 'indicator("I")\nplot(interval())';
        // Bỏ dần từng phiên đầu: có lần hai nến đầu cách nhau qua cuối tuần, có lần chỉ còn một
        // nến.
        for (const from of [0, 1, 2, 3, 4, CHART_BARS.bars.length - 1]) {
            const bars = { ...CHART_BARS, bars: CHART_BARS.bars.slice(from) };
            const { output } = onServer({ root: { source, imports: [] }, timeframe, bars });
            expect(new Set(output.plots[0]!.values)).toEqual(new Set([minutes]));
        }
    });

    it('a hidden formula called from an open one gives the numbers an open one gives', () => {
        const caller = 'indicator("C")\nimport trend@1.0.0 as t\nplot(t(close, 9) - t(high, 21))';
        const callee =
            'indicator("T")\ninput src = source(close)\ninput n = int(5, min = 1)\nplot(ema(src, n))';
        const expected = inBrowser('1W', {
            source: caller,
            imports: [{ alias: 't', versionId: 2 }],
            library: [{ versionId: 2, source: callee, imports: [] }],
        });
        expect(expected.output.plots[0]!.values.some((value) => value !== null)).toBe(true);

        const wrapper = stored(1, caller, { imports: [{ alias: 't', id: 2 }] });
        for (const sealed of [false, true]) {
            const programs = [wrapper, stored(2, callee, { sealed })];
            expect(onServer({ programs, timeframe: '1W' })).toEqual(expected);
        }
    });
});
