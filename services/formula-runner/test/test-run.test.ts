import {
    rankCells,
    report,
    rulesFor,
    simulate,
    splitIndex,
    type Axis,
    type Cell,
    type TestBar,
} from '@merix/analysis';
import { compile } from '@merix/formula';
import { aggregateBars, sessionDate, sessionTime, toDailyBars } from '@merix/market';
import type { DailyTimeframe } from '@merix/market';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toColumns } from '../../../src/terminal/formula/columns';
import { runProgram } from '../../../src/terminal/formula/engine';
import { runBytes, type RunBody } from '../src/run';
import type { TestInput, TestRunReply } from '../src/test-run';
import { bodyOf, CHART_BARS, stored } from './fixtures/programs';

afterEach(() => vi.restoreAllMocks());

const RULES = { capital: 100_000, size: 1, fee: 0.0015, tax: 0.001, slippage: 0.001 };
const FROM = '2023-06-01';
const STRATEGY = `indicator("Cross")
input fast = int(5, min = 1, max = 60)
input slow = int(20, min = 1, max = 60)
bimat_5d11 = ema(close, fast) * 0.7391
buy(crossover(ema(close, fast), ema(close, slow)))
sell(crossunder(ema(close, fast), ema(close, slow)))
plot(bimat_5d11, title = "Line")`;

function ask(test: Partial<TestInput>, over: Partial<RunBody> = {}): TestRunReply {
    const body = bodyOf({
        root: { source: STRATEGY, imports: [] },
        test: { rules: RULES, from: FROM, grid: null, ...test },
        ...over,
    });
    return JSON.parse(runBytes(Buffer.from(JSON.stringify(body)))!.toString()) as TestRunReply;
}
function accepted<K extends 'test' | 'sweep'>(reply: TestRunReply, kind: K) {
    if (!reply.ok || reply.result.kind !== kind) throw new Error(JSON.stringify(reply));
    return {
        ...(reply.result as Extract<typeof reply.result, { kind: K }>),
        sealedCalls: reply.sealedCalls,
    };
}

/** Đúng việc của trình duyệt: cùng nến, gọi thẳng các gói. */
function inBrowser(timeframe: DailyTimeframe, params: Record<string, number>) {
    const bars: readonly TestBar[] = aggregateBars(toDailyBars(CHART_BARS), timeframe);
    const { program } = compile(STRATEGY);
    const { output } = runProgram(program!, new Map(), params, toColumns(bars), timeframe);
    const rules = rulesFor(timeframe, RULES);
    const first = bars.findIndex((bar) => bar.time >= sessionTime(FROM));
    const part = (from: number, to: number) => {
        const sim = simulate(bars, output.buy!, output.sell!, rules, from, to);
        return { report: report(sim, bars, rules, timeframe, from, to), trades: sim.trades };
    };
    return { bars, first, last: bars.length - 1, part };
}
const plain = (value: unknown) => JSON.parse(JSON.stringify(value));

describe('a test', () => {
    it.each(['1D', '1W', '1M'] as const)(
        'the browser and the server give the same report on %s',
        (timeframe) => {
            const params = timeframe === '1D' ? {} : { fast: 2, slow: 4 };
            const { first, last, part } = inBrowser(timeframe, params);
            const expected = part(first, last);
            expect(expected.trades.length).toBeGreaterThan(0);
            const reply = accepted(ask({}, { timeframe, params }), 'test');
            expect({ report: reply.report, trades: reply.trades }).toEqual(plain(expected));
        },
    );

    it('keeps the flags of filled sessions, which a formula never sees', () => {
        // Phiên nào cũng thiếu giá mở cửa: mọi lần khớp là ở giá đóng cửa, và được đếm.
        const bars = {
            ...CHART_BARS,
            bars: CHART_BARS.bars.map((bar) => ({ ...bar, open: bar.close, ohlcFilled: true })),
        };
        const { report: numbers, trades } = accepted(ask({}, { bars }), 'test');
        const sold = trades.filter((trade) => !trade.open).length;
        expect(numbers.filledOpens).toBe(trades.length + sold);
    });

    it('from after the last session is a test without trades, not an error', () => {
        const { report: numbers, trades } = accepted(ask({ from: '2099-01-01' }), 'test');
        expect(trades).toEqual([]);
        expect(numbers).toMatchObject({ trades: 0, totalReturn: 0, holdReturn: null });
    });

    it('a strategy without sell holds to the end', () => {
        const source = 'indicator("H")\nbuy(close > 0)';
        const { trades } = accepted(ask({}, { root: { source, imports: [] } }), 'test');
        expect(trades).toMatchObject([{ open: true }]);
    });

    it('says what cannot be tested', () => {
        const refused = (source: string) => ask({}, { root: { source, imports: [] } });
        const reply = { ok: false, sealedCalls: [] };
        expect(refused('indicator("N")\nsell(close > 0)\nfilter(close > 0)')).toEqual({
            ...reply,
            reason: 'NOTHING',
        });
        expect(refused('indicator("L")\nbuy(close < lastValue(close))')).toEqual({
            ...reply,
            reason: 'NOT_CAUSAL',
        });
        expect(refused('indicator("S")\nbuy(nope)')).toMatchObject({ reason: 'SOURCE', at: {} });
        expect(ask({}, { params: { fast: 61 } })).toMatchObject({ reason: 'PARAMS' });
        for (const wrong of [{ fee: 0.06 }, { fee: null }, { capital: 0 }, { size: 1.1 }])
            expect(ask({ rules: { ...RULES, ...wrong } as typeof RULES })).toMatchObject({
                reason: 'PARAMS',
            });
    });

    it('a body that asks for it wrongly is refused', () => {
        const bytes = (over: object) =>
            runBytes(
                Buffer.from(
                    JSON.stringify({
                        ...bodyOf({ root: { source: STRATEGY, imports: [] } }),
                        test: { rules: RULES, from: FROM, grid: null },
                        ...over,
                    }),
                ),
            );
        expect(bytes({})).not.toBeNull();
        const wrong = [
            { bars: null },
            { timeframe: '3D' },
            { test: {} },
            { test: { rules: RULES, from: 'x', grid: null } },
            { test: { rules: RULES, from: FROM } },
            { test: { rules: null, from: FROM, grid: null } },
            { test: { rules: RULES, from: FROM, grid: [null] } },
        ];
        for (const over of wrong) expect(bytes(over), JSON.stringify(over)).toBeNull();
        expect(JSON.parse(bytes({ test: null })!.toString()).result.output.plots).toHaveLength(1);
    });
});

describe('a sweep', () => {
    const axis = (name: string, from: number, to: number, step = 1): Axis => ({
        name,
        from,
        to,
        step,
    });

    it('chooses on the first part and shows the held back one, as the browser does', () => {
        const reply = accepted(ask({ grid: [axis('fast', 3, 9, 3)] }), 'sweep');
        const { bars, first, last, part } = inBrowser('1D', { fast: 6 });
        const split = splitIndex(first, last);
        expect(reply.split).toBe(sessionDate(bars[split]!.time));
        expect(reply.cells.find((cell) => cell.params.fast === 6)).toEqual({
            params: { fast: 6 },
            train: plain(part(first, split - 1).report),
            check: plain(part(split, last).report),
            failure: null,
        });
        // Bộ đứng đầu đã được xếp sẵn, theo phần dò.
        expect(reply.cells).toHaveLength(3);
        expect(reply.cells).toEqual(rankCells([...reply.cells].reverse()));
    });

    it('37 cells are refused, 36 are not', () => {
        const refused = { ok: false, reason: 'TOO_MANY_COMBINATIONS', sealedCalls: [] };
        expect(ask({ grid: [axis('fast', 1, 37)] })).toEqual(refused);
        const cells = accepted(
            ask({ grid: [axis('fast', 1, 6), axis('slow', 10, 60, 10)] }),
            'sweep',
        ).cells;
        expect(cells).toHaveLength(36);
        expect(cells.every((cell) => cell.failure === null)).toBe(true);
    });

    it('a grid that makes no sense is refused, one bad cell is only a bad cell', () => {
        const four = ['a', 'b', 'c', 'd'].map((name) => axis(name, 1, 1));
        for (const grid of [
            [],
            [axis('fast', 1, 3, 0)],
            [axis('fast', 1, 1), axis('fast', 2, 2)],
            four,
        ])
            expect(ask({ grid })).toMatchObject({ ok: false, reason: 'PARAMS' });
        const { cells } = accepted(ask({ grid: [axis('fast', 58, 62, 2)] }), 'sweep');
        const failures = Object.fromEntries(cells.map((c: Cell) => [c.params.fast, c.failure]));
        expect(failures).toEqual({ 58: null, 60: null, 62: 'PARAMS' });
        expect(cells.at(-1)).toMatchObject({ train: null, check: null });
    });

    it('all cells share the time of one run', () => {
        let now = 1_000_000;
        const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += 30));
        const { cells } = accepted(ask({ grid: [axis('fast', 1, 36)] }), 'sweep');
        clock.mockRestore();
        expect(cells).toHaveLength(36);
        const heavy = cells.filter((cell) => cell.failure === 'HEAVY').length;
        expect(heavy).toBeGreaterThan(25);
        expect(heavy).toBeLessThan(36);
    });
});

describe('hidden strategies', () => {
    const hidden = {
        root: { programId: 7 },
        programs: [stored(7, STRATEGY, { sealed: true })],
    };
    const keys = (value: object) => Object.keys(value).sort();
    const REPORT = [
        'cagr',
        'filledOpens',
        'holdReturn',
        'maxDrawdown',
        'missed',
        'openProfit',
        'profitFactor',
        'sharpe',
        'totalReturn',
        'trades',
        'winRate',
    ];

    it('hidden replies carry only the listed fields', () => {
        const one = ask({}, hidden);
        const many = ask({ grid: [{ name: 'fast', from: 5, to: 6, step: 1 }] }, hidden);
        if (!one.ok || !many.ok) throw new Error('refused');
        for (const reply of [one, many]) {
            expect(keys(reply)).toEqual(['ok', 'result', 'sealedCalls']);
            expect(JSON.stringify(reply)).not.toMatch(
                /bimat|0\.7391|"buy"|"sell"|equity|plots|stats|elapsed/,
            );
        }
        const test = accepted(one, 'test');
        expect(keys(one.result)).toEqual(['kind', 'report', 'trades']);
        expect(keys(test.report)).toEqual(REPORT);
        expect(keys(test.trades[0]!)).toEqual([
            'entryPrice',
            'entryTime',
            'exitPrice',
            'exitTime',
            'open',
            'profit',
            'quantity',
        ]);
        expect(keys(many.result)).toEqual(['cells', 'kind', 'split']);
        for (const cell of accepted(many, 'sweep').cells) {
            expect(keys(cell)).toEqual(['check', 'failure', 'params', 'train']);
            expect(keys(cell.train!)).toEqual(REPORT);
            expect(keys(cell.check!)).toEqual(REPORT);
        }
    });

    it('a cell that got no time never ran, so it is not reported as a try', () => {
        let now = 1_000_000;
        const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += 300));
        const grid = [{ name: 'fast', from: 1, to: 36, step: 1 }];
        const reply = ask({ grid }, hidden);
        clock.mockRestore();
        const { cells, sealedCalls } = accepted(reply, 'sweep');
        expect(cells).toHaveLength(36);
        expect(cells.at(-1)).toMatchObject({ failure: 'HEAVY' });
        expect(sealedCalls.length).toBeGreaterThan(0);
        expect(sealedCalls.length).toBeLessThan(10);
    });

    it('every cell reports its sealed calls', () => {
        const grid = [{ name: 'fast', from: 5, to: 7, step: 1 }];
        const own = (fast: number) => ({ id: 7, args: `[["fast",${fast}],["slow",30]]` });
        expect(ask({ grid }, { ...hidden, params: { slow: 30 } }).sealedCalls).toEqual([
            own(5),
            own(6),
            own(7),
        ]);

        // Một công thức mở gọi chỉ báo ẩn: tổ hợp hỏng sau khi đã gọi vẫn được đếm.
        const source = `indicator("W")
import h@1.0.0 as h
input n = int(5, min = 1, max = 90)
buy(close > h(n, 20))`;
        const reply = ask(
            { grid: [{ name: 'n', from: 59, to: 61, step: 1 }] },
            { root: { source, imports: [{ alias: 'h', id: 7 }] }, programs: hidden.programs },
        );
        const called = (fast: number) => ({ id: 7, args: `[["fast",${fast}],["slow",20]]` });
        expect(reply.sealedCalls).toEqual([called(59), called(60)]);
        const { cells } = accepted(reply, 'sweep');
        expect(cells.map((cell) => cell.failure)).toEqual([null, null, 'ARGUMENT']);
    });
});
