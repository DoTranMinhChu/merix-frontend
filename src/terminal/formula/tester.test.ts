import { LIMITS, type Axis, type Report } from '@merix/analysis';
import { compile, signalsOf } from '@merix/formula';
import { sessionDate, sessionTime } from '@merix/market';
import type { ChartBarDto } from '@core/api/types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ToolsClient } from '../../tools/client';
import type { FormulaTarget, TestReply, TestRequest } from '../../tools/types';
import { clearDailyHistory, dailyHistory } from '../data/merixBars';
import { fakeUserHost, failed, ready } from '../indicators/fakeUserHost';
import { answer, check, createEngine } from './engine';
import type { Failure, TestJob, TestPart, UserInfo, Workbench } from './protocol';
import { createTester, planSweep, type TesterInput } from './tester';

const ID = 'custom:one';
const STRATEGY = `indicator("Cross")
input fast = int(5, min = 1, max = 30)
input slow = int(20, min = 1, max = 60)
input band = float(0, min = -1, max = 1)
buy(crossover(sma(close, fast), sma(close, slow) + band))
sell(crossunder(sma(close, fast), sma(close, slow)))`;
const DAY = 86_400_000;
const LAST = Date.UTC(2026, 11, 25);
const SESSIONS = 2_600;
const HISTORY: ChartBarDto[] = Array.from({ length: SESSIONS }, (_, i) => {
    const close = Math.round(40_000 + 9_000 * Math.sin(i / 17) + i * 3);
    return {
        date: new Date(LAST - (SESSIONS - 1 - i) * DAY).toISOString().slice(0, 10),
        open: close - 100,
        high: close + 500,
        low: close - 500,
        close,
        volume: 100_000,
        value: null,
        openRaw: null,
        highRaw: null,
        lowRaw: null,
        closeRaw: null,
        ohlcFilled: false,
    };
});
const FIRST_DATE = HISTORY[0]!.date;
const LAST_DATE = HISTORY.at(-1)!.date;

let unit: 'VND' | 'POINT';
let calls: URL[];
/** Mỗi trang tối đa 1.000 phiên, để cả lịch sử là ba trang. */
const marketApi = async (url: string) => {
    const at = new URL(url, 'http://page.test');
    calls.push(at);
    const before = at.searchParams.get('before') ?? '9999';
    const older = HISTORY.filter(({ date }) => date < before);
    const bars = older.slice(-Math.min(1_000, Number(at.searchParams.get('limit'))));
    const nextBefore = bars.length < older.length ? bars[0]!.date : null;
    return Response.json({ symbol: 'FPT', unit, priceBasis: 'b1', bars, nextBefore });
};

const report = (trades: number, totalReturn = 0): Report => ({
    trades,
    openProfit: null,
    totalReturn,
    holdReturn: null,
    winRate: null,
    profitFactor: null,
    maxDrawdown: 0,
    cagr: null,
    sharpe: null,
    missed: { locked: 0, noTrading: 0, tooSmall: 0 },
    filledOpens: 0,
});

const infoOf = (source: string, over: Parameters<typeof ready>[0] = {}): UserInfo => ({
    ...ready({ inputs: check(source).inputs, ...over }),
    signals: signalsOf(compile(source).program!.lowered),
});

/** Engine thật chạy thẳng trong test. */
function setup(source = STRATEGY, over: Parameters<typeof ready>[0] = {}) {
    const fake = fakeUserHost({ [ID]: infoOf(source, over) });
    const engine = createEngine();
    const jobs: TestJob[] = [];
    /** Thay câu trả lời của một lần chạy; `undefined` thì engine trả lời. */
    let instead: (job: TestJob) => Failure | undefined = () => undefined;
    const host = {
        ...fake.host,
        serverTarget: async () => ({
            target: { source } satisfies FormulaTarget,
            hidden: over.server === true,
        }),
        testRun: async (_id, job) => {
            jobs.push(job);
            const bundle = { key: 'p', source, imports: [], library: [] };
            const reply = instead(job) ?? answer(engine, { ...job, kind: 'test', bundle });
            return reply as Failure | readonly TestPart[];
        },
    } as Partial<Workbench> as Workbench;
    const runTest = vi.fn<ToolsClient['runTest']>();
    const tester = createTester({ host, tools: { runTest } as unknown as ToolsClient });
    return {
        ...fake,
        tester,
        jobs,
        runTest,
        host,
        answerWith: (next: typeof instead) => void (instead = next),
    };
}

const INPUT: TesterInput = {
    defId: ID,
    params: {},
    symbol: 'FPT',
    timeframe: '1D',
    years: 3,
    rules: { capital: 100_000_000, size: 1, fee: 0.0015, tax: 0.001, slippage: 0.001 },
};
const FAST: Axis = { name: 'fast', from: 2, to: 11, step: 1 };
const none = () => {};
const never = new AbortController().signal;

beforeEach(() => {
    unit = 'VND';
    calls = [];
    clearDailyHistory();
    vi.stubGlobal('fetch', vi.fn(marketApi));
});
afterEach(() => vi.unstubAllGlobals());

describe('one test', () => {
    it('the whole history is loaded once', async () => {
        const { tester, jobs } = setup();
        const result = await tester.test(INPUT);
        if (!result.ok) throw new Error(result.reason);
        expect(calls).toHaveLength(3);
        expect(jobs[0]!.bars.rows).toHaveLength(SESSIONS);
        expect(result).toMatchObject({ from: '2023-12-25', to: LAST_DATE, unit: 'VND' });
        expect(result.report.trades).toBeGreaterThan(5);
        expect(result.trades[0]!.entryTime).toBeGreaterThan(sessionTime('2023-12-25'));

        await tester.sweep(INPUT, [FAST], none, never);
        expect(calls).toHaveLength(3);
        // Cả lượt dò dùng chung một khoá nến, và khác khoá của lần kiểm thử trước nó.
        const keys = new Set(jobs.map((job) => job.bars.key));
        expect(jobs).toHaveLength(11);
        expect(keys.size).toBe(2);
    });

    it('the same settings give the same report whatever the chart has loaded', async () => {
        const alone = await setup().tester.test(INPUT);
        clearDailyHistory();
        await dailyHistory('FPT').ensure(Infinity, 500);
        expect(dailyHistory('FPT').bars()).toHaveLength(500);
        expect(await setup().tester.test(INPUT)).toEqual(alone);
        expect(alone.ok).toBe(true);
    });

    it('starts at the last bar on or before the chosen day, or at the first bar there is', async () => {
        const { tester, jobs } = setup();
        const weekly = await tester.test({ ...INPUT, timeframe: '1W', years: 1 });
        const rows = jobs[0]!.bars.rows;
        const [start, end] = jobs[0]!.ranges[0]!;
        expect(end).toBe(rows.length - 1);
        // Tuần cuối bắt đầu ngày 21/12/2026.
        expect(rows[start]!.time).toBeLessThanOrEqual(sessionTime('2025-12-21'));
        expect(rows[start + 1]!.time).toBeGreaterThan(sessionTime('2025-12-21'));
        expect(weekly).toMatchObject({ ok: true, from: sessionDate(rows[start]!.time) });
        for (const years of [10, null] as const)
            expect(await tester.test({ ...INPUT, years })).toMatchObject({ from: FIRST_DATE });
    });

    it('one year is always long enough for yearly numbers', async () => {
        // Bỏ cuối tuần, rồi để dữ liệu kết thúc ở từng ngày của tuần: cùng ngày năm trước hay rơi vào ngày nghỉ.
        const open = HISTORY.filter(({ date }) => ![0, 6].includes(new Date(date).getUTCDay()));
        for (let cut = 0; cut < 5; cut += 1) {
            clearDailyHistory();
            const bars = open.slice(0, open.length - cut);
            const page = { unit, priceBasis: null, bars, nextBefore: null };
            vi.stubGlobal('fetch', async () => Response.json(page));
            for (const timeframe of ['1D', '1W', '1M'] as const) {
                const { tester, jobs } = setup();
                const result = await tester.test({ ...INPUT, timeframe, years: 1 });
                if (!result.ok) throw new Error(result.reason);
                const { rows } = jobs[0]!.bars;
                const [start, end] = jobs[0]!.ranges[0]!;
                const days = (at: number) => (rows[end]!.time - rows[at]!.time) / DAY;
                expect(days(start), `${timeframe} ${cut}`).toBeGreaterThanOrEqual(365);
                expect(days(start + 1), `${timeframe} ${cut}`).toBeLessThan(366);
                // Máy chủ tìm nến đầu bằng `from`: phải ra đúng nến ấy.
                expect(rows.findIndex(({ time }) => time >= sessionTime(result.from))).toBe(start);
            }
        }
    });

    it('counts money in the unit of the chart, and an index can still be tested', async () => {
        const { tester, jobs } = setup();
        await tester.test(INPUT);
        expect(jobs[0]!.rules.capital).toBe(100_000);
        clearDailyHistory();
        unit = 'POINT';
        const index = await tester.test(INPUT);
        if (!index.ok) throw new Error(index.reason);
        expect(index.unit).toBe('POINT');
        expect(index.report.trades).toBeGreaterThan(5);
        expect(index.report.missed.tooSmall).toBe(0);
    });

    it('a formula without buy says so', async () => {
        const { tester, jobs } = setup('indicator("P")\nplot(close)\nsell(close > 1)');
        expect(await tester.test(INPUT)).toMatchObject({ ok: false, reason: 'noBuy' });
        const swept = await tester.sweep(INPUT, [FAST], none, never);
        expect(swept).toMatchObject({ ok: false, reason: 'noBuy' });
        expect([calls, jobs]).toEqual([[], []]);
    });

    it('a formula reading the last bar is refused', async () => {
        const { tester, jobs } = setup(
            'indicator("L")\ninput fast = int(5)\nbuy(close > lastValue(sma(close, fast)))',
        );
        expect(await tester.test(INPUT)).toMatchObject({ ok: false, reason: 'notCausal' });
        jobs.length = 0;
        const swept = await tester.sweep(INPUT, [FAST], none, never);
        expect(swept).toMatchObject({ ok: false, reason: 'notCausal' });
        expect(jobs).toHaveLength(1);
    });

    it('a custom day timeframe is refused', async () => {
        const { tester } = setup();
        const input = { ...INPUT, timeframe: '3D' } as unknown as TesterInput;
        expect(await tester.test(input)).toMatchObject({ ok: false, reason: 'timeframe' });
        expect(calls).toEqual([]);
    });

    it('costs that make no sense are refused, not pulled back', async () => {
        const { tester } = setup();
        for (const rules of [{ fee: 0.06 }, { capital: 0 }, { size: Number.NaN }])
            expect(
                await tester.test({ ...INPUT, rules: { ...INPUT.rules, ...rules } }),
            ).toMatchObject({ ok: false, reason: 'rules' });
        expect(calls).toEqual([]);
    });

    it('says what is wrong with the formula or the prices', async () => {
        const { tester, host, answerWith } = setup();
        answerWith(() => failed('budget'));
        expect(await tester.test(INPUT)).toMatchObject({ ok: false, reason: 'budget' });
        vi.spyOn(host, 'serverTarget').mockResolvedValueOnce(failed('removed'));
        expect(await tester.test(INPUT)).toMatchObject({ ok: false, reason: 'removed' });

        const prices = async (code: string, status: number) => {
            clearDailyHistory();
            vi.stubGlobal('fetch', async () => Response.json({ code }, { status }));
            const out = await tester.test(INPUT);
            return out.ok || out.reason;
        };
        expect(await prices('NOT_FOUND', 404)).toBe('noBars');
        expect(await prices('TIMEOUT', 504)).toBe('offline');
        clearDailyHistory();
        const nothing = { unit, priceBasis: null, bars: [], nextBefore: null };
        vi.stubGlobal('fetch', async () => Response.json(nothing));
        expect(await tester.test(INPUT)).toMatchObject({ ok: false, reason: 'noBars' });
    });
});

describe('a formula edited while it is tested', () => {
    const edited = { ...infoOf('indicator("P")\nplot(close)'), rev: 2 };

    it('a single test says so, whichever wait the edit falls into', async () => {
        const loading = setup();
        vi.stubGlobal('fetch', async (url: string) => {
            loading.change(ID, edited);
            return marketApi(url);
        });
        expect(await loading.tester.test(INPUT)).toMatchObject({ ok: false, reason: 'changed' });
        expect(loading.jobs).toEqual([]);

        vi.stubGlobal('fetch', marketApi);
        const running = setup();
        running.answerWith(() => void running.change(ID, edited));
        expect(await running.tester.test(INPUT)).toMatchObject({ ok: false, reason: 'changed' });
        expect(running.listeners.size).toBe(0);

        const served = setup(STRATEGY, { server: true, hidden: true });
        served.runTest.mockImplementation(async () => {
            served.change(ID, edited);
            return { ok: true, data: { kind: 'test', report: report(3), trades: [] } };
        });
        expect(await served.tester.test(INPUT)).toMatchObject({ ok: false, reason: 'changed' });
    });

    it('a sweep on the server keeps its cells and says so', async () => {
        const { tester, runTest, change } = setup(STRATEGY, { server: true, hidden: true });
        const cell = { params: { fast: 4 }, train: report(20), check: report(9), failure: null };
        runTest.mockImplementationOnce(async () => {
            change(ID, edited);
            return { ok: true, data: { kind: 'sweep', split: '2026-01-05', cells: [cell] } };
        });
        expect(await tester.sweep(INPUT, [FAST], none, never)).toMatchObject({
            ok: true,
            ended: 'changed',
            cells: [cell],
        });
    });
});

describe('a sweep', () => {
    it('ranks by the first part and shows the second beside it', async () => {
        const { tester, jobs } = setup();
        const seen: number[][] = [];
        const result = await tester.sweep(
            INPUT,
            [FAST],
            (done, total) => void seen.push([done, total]),
            never,
        );
        if (!result.ok) throw new Error(result.reason);
        expect(seen[0]).toEqual([0, 10]);
        expect(seen.at(-1)).toEqual([10, 10]);
        expect(seen).toHaveLength(11);
        expect(result).toMatchObject({ total: 10, skipped: 0, ended: null });
        const returns = result.cells.map((cell) => cell.train!.totalReturn);
        const enough = result.cells.filter((cell) => cell.train!.trades >= LIMITS.fewTrades);
        expect(returns.slice(0, enough.length)).toEqual(
            enough.map((cell) => cell.train!.totalReturn).sort((a, b) => b - a),
        );
        const { ranges, bars, trades } = jobs[0]!;
        const [[from, end], [split, last]] = ranges as [[number, number], [number, number]];
        expect([split, last, trades]).toEqual([end + 1, SESSIONS - 1, false]);
        expect((split - from) / (last - from + 1)).toBeCloseTo(0.7, 2);
        expect(result.split).toBe(sessionDate(bars.rows[split]!.time));
    });

    it('a sweep can be stopped and keeps finished cells', async () => {
        const { tester, jobs } = setup();
        const stop = new AbortController();
        const result = await tester.sweep(
            INPUT,
            [FAST],
            (done) => void (done === 3 && stop.abort()),
            stop.signal,
        );
        expect(result).toMatchObject({ ok: true, ended: 'stopped', total: 10 });
        expect(result.ok && result.cells).toHaveLength(3);
        expect(jobs).toHaveLength(3);
    });

    it('stops at once, without waiting for a slow cell or for prices', async () => {
        const { tester, host } = setup();
        const hang = () => new Promise<never>(() => {});
        const sweep = (abortWhen: (stop: () => void) => void) => {
            const stop = new AbortController();
            abortWhen(() => stop.abort());
            return tester.sweep(INPUT, [FAST], none, stop.signal);
        };
        vi.spyOn(host, 'testRun').mockImplementation(hang);
        const slow = await sweep((stop) => setTimeout(stop, 50));
        expect(slow).toMatchObject({ ok: true, ended: 'stopped', cells: [] });
        clearDailyHistory();
        vi.stubGlobal('fetch', hang);
        const early = await sweep((stop) => setTimeout(stop, 5));
        expect(early).toMatchObject({ ok: false, reason: 'superseded' });
        vi.spyOn(host, 'serverTarget').mockImplementation(hang);
        const first = await sweep((stop) => setTimeout(stop, 5));
        expect(first).toMatchObject({ ok: false, reason: 'superseded' });
    });

    it('three broken cells in a row end the sweep', async () => {
        const { tester, jobs, answerWith } = setup();
        const broken = [2, 3, 5, 6, 7];
        answerWith(({ params }) =>
            broken.includes(params.fast as number) ? failed('timeout') : undefined,
        );
        const result = await tester.sweep(INPUT, [FAST], none, never);
        expect(result).toMatchObject({ ok: true, ended: 'broken', total: 10 });
        expect(jobs.map((job) => job.params.fast)).toEqual([2, 3, 4, 5, 6, 7]);
        if (!result.ok) throw new Error();
        expect(result.cells[0]).toMatchObject({ params: { fast: 4 }, failure: null });
        expect(result.cells.slice(1)).toEqual(
            broken.map((fast) => ({
                params: { fast },
                train: null,
                check: null,
                failure: 'timeout',
            })),
        );
    });

    it('a formula changed on the way ends the sweep instead of mixing two formulas', async () => {
        const { tester, change } = setup();
        const result = await tester.sweep(
            INPUT,
            [FAST],
            (done) => {
                if (done === 2) change(ID, { ...infoOf(STRATEGY), rev: 2 });
            },
            never,
        );
        expect(result).toMatchObject({ ok: true, ended: 'changed' });
        expect(result.ok && result.cells).toHaveLength(2);
    });

    it('keeps the other settings, and lets go of the formula when done', async () => {
        const { tester, jobs, listeners } = setup();
        await tester.sweep({ ...INPUT, params: { slow: 40, fast: 9 } }, [FAST], none, never);
        expect(jobs[1]!.params).toEqual({ slow: 40, fast: 3 });
        expect(listeners.size).toBe(0);
    });
});

describe('planSweep', () => {
    const { inputs } = check(STRATEGY);
    const plan = (...axes: Partial<Axis>[]) =>
        planSweep(
            inputs,
            axes.map((axis) => ({ ...FAST, ...axis })),
            LIMITS.browserCells,
        );
    const values = (...axes: Partial<Axis>[]) => {
        const out = plan(...axes);
        if (!out.ok) throw new Error(out.reason);
        return { ...out, fast: out.cells.map((cell) => cell.fast) };
    };

    it('whole-number inputs get whole steps', () => {
        expect(plan({ step: 0.5 })).toMatchObject({ reason: 'wholeSteps', name: 'fast' });
        expect(plan({ from: 2.5 })).toMatchObject({ reason: 'wholeSteps', name: 'fast' });
        expect(values({ from: 2, to: 9, step: 3 }).fast).toEqual([2, 5, 8]);
        expect(plan({ name: 'band', from: -1, to: 1, step: 0.5 })).toMatchObject({ total: 5 });
    });

    it('values outside the declared limits are dropped and counted', () => {
        expect(values({ from: -3, to: 40, step: 4 })).toMatchObject({
            fast: [1, 5, 9, 13, 17, 21, 25, 29],
            skipped: 3,
            total: 8,
        });
        expect(values({ from: 34, to: -4, step: 4 })).toMatchObject({
            fast: [30, 26, 22, 18, 14, 10, 6, 2],
            skipped: 2,
        });
        // Gõ dư một số không thì không thành "quá nhiều tổ hợp".
        expect(values({ from: 1, to: 1_000_000_000 })).toMatchObject({ total: 30 });
        const fine = plan({ name: 'band', from: -1.2, to: 1.2, step: 0.1 });
        expect(fine).toMatchObject({ ok: true, total: 21, skipped: 4 });
        expect(fine.ok && fine.cells.map((cell) => cell.band)).toContain(0.3);
        expect(plan({ from: 31, to: 40 })).toMatchObject({ reason: 'outOfRange', name: 'fast' });
        // Một giá trị thì bước không có nghĩa gì, kể cả ở hai đầu giới hạn.
        for (const at of [1, 5, 30])
            for (const step of [0, Number.NaN])
                expect(values({ from: at, to: at, step })).toMatchObject({
                    fast: [at],
                    skipped: 0,
                    axes: [{ step: 1 }],
                });
        for (const at of [0, 31])
            expect(plan({ from: at, to: at, step: 0 })).toMatchObject({ reason: 'outOfRange' });
    });

    it('names every other problem', () => {
        const axes = ['fast', 'slow', 'band', 'more'].map((name) => ({ name }));
        expect(plan(...axes)).toMatchObject({ reason: 'tooManyAxes' });
        expect(plan()).toMatchObject({ reason: 'noAxes' });
        expect(plan({}, {})).toMatchObject({ reason: 'axisRepeated' });
        expect(plan({ name: 'gone' })).toMatchObject({ reason: 'axisUnknown', name: 'gone' });
        expect(plan({ step: 0 })).toMatchObject({ reason: 'stepInvalid' });
        expect(plan({ to: Number.NaN })).toMatchObject({ reason: 'stepInvalid' });
        const many = plan({ from: 1, to: 30 }, { name: 'slow', from: 1, to: 60 });
        expect(many).toMatchObject({ reason: 'tooManyCombinations', total: 1_800 });
    });
});

describe('hidden parts', () => {
    const HIDDEN = { server: true, hidden: true };
    const swept: TestReply = {
        kind: 'sweep',
        split: '2026-01-05',
        cells: [
            { params: { fast: 4 }, train: report(20, 0.4), check: report(9), failure: null },
            { params: { fast: 2 }, train: null, check: null, failure: 'HEAVY' },
            { params: { fast: 3 }, train: null, check: null, failure: 'FAILED' },
        ],
    };

    it('hidden parts go to the server in one request', async () => {
        const { tester, runTest, jobs } = setup(STRATEGY, HIDDEN);
        runTest.mockResolvedValue({ ok: true, data: swept });
        const progress = vi.fn();
        const axes = [{ ...FAST, from: -1, to: 5 }];
        const result = await tester.sweep(INPUT, axes, progress, never);
        expect(jobs).toEqual([]);
        expect(runTest).toHaveBeenCalledTimes(1);
        expect(runTest).toHaveBeenCalledWith({ source: STRATEGY }, {
            window: {
                symbol: 'FPT',
                timeframe: '1D',
                from: FIRST_DATE,
                to: LAST_DATE,
                priceBasis: 'b1',
            },
            params: {},
            rules: INPUT.rules,
            from: '2023-12-25',
            grid: [{ name: 'fast', from: 1, to: 5, step: 1 }],
        } satisfies TestRequest);
        expect(result).toMatchObject({ ok: true, split: '2026-01-05', skipped: 2, ended: null });
        expect(result.ok && result.cells.map((cell) => cell.failure)).toEqual([
            null,
            'budget',
            'crashed',
        ]);
        expect(progress.mock.calls).toEqual([
            [0, 5],
            [5, 5],
        ]);
        const many = await tester.sweep(INPUT, [{ ...FAST, name: 'slow', to: 38 }], none, never);
        expect(many).toMatchObject({ reason: 'tooManyCombinations', total: 37 });
        expect(runTest).toHaveBeenCalledTimes(1);
    });

    it('one test is one request too, in the unit the server expects', async () => {
        const { tester, runTest } = setup(STRATEGY, HIDDEN);
        runTest.mockResolvedValue({
            ok: true,
            data: { kind: 'test', report: report(3), trades: [] },
        });
        const result = await tester.test({ ...INPUT, params: { fast: 3 } });
        expect(result).toEqual({
            ok: true,
            report: report(3),
            trades: [],
            from: '2023-12-25',
            to: LAST_DATE,
            unit: 'VND',
        });
        const sent = runTest.mock.calls[0]![1];
        expect(sent).toMatchObject({ grid: null, params: { fast: 3 } });
        expect(sent.rules.capital).toBe(100_000_000);
        // Máy chủ luôn chia 1.000, mà chỉ số thì không tính bằng nghìn đồng.
        clearDailyHistory();
        unit = 'POINT';
        await tester.test(INPUT);
        expect(runTest.mock.calls[1]![1].rules.capital).toBe(100_000_000_000);
    });

    it('every refusal of the server has a name', async () => {
        const { tester, runTest } = setup(STRATEGY, HIDDEN);
        const reasons = {
            'signIn 401': 'signIn',
            'SIGN_IN_REQUIRED 401': 'signIn',
            'ACCOUNT_MISMATCH 401': 'accountChanged',
            'PARAMS_LIMIT 403': 'paramsLimit',
            'PROTECTED_ARGUMENT 400': 'argument',
            'PROTECTED_CALLS 400': 'argument',
            'NOTHING_TO_TEST 400': 'noBuy',
            'NOT_CAUSAL 400': 'notCausal',
            'TOO_MANY_COMBINATIONS 400': 'tooManyCombinations',
            'RUNS_IN_BROWSER 400': 'nowOpen',
            'PARAMS_INVALID 400': 'params',
            'RUN_TOO_HEAVY 400': 'budget',
            'RUN_FAILED 400': 'crashed',
            'INDICATOR_REMOVED 404': 'removed',
            'IMPORT_REMOVED 400': 'removed',
            'IMPORT_NOT_FOUND 400': 'missing',
            'BARS_CHANGED 409': 'barsChanged',
            'RUNNER_UNAVAILABLE 503': 'busy',
            'NETWORK 0': 'offline',
        };
        for (const [refusal, reason] of Object.entries(reasons)) {
            const [code, status] = refusal.split(' ') as [string, string];
            runTest.mockResolvedValueOnce({ ok: false, status: Number(status), code });
            expect(await tester.test(INPUT), code).toMatchObject({ ok: false, reason });
        }
        const limited = { ok: false, status: 429, code: 'RATE_LIMITED', retryAfter: 40 } as const;
        runTest.mockResolvedValueOnce(limited);
        expect(await tester.test(INPUT)).toMatchObject({ reason: 'limited', retryAfter: 40 });
        // Một câu trả lời khác loại đã hỏi không phải một kết quả.
        runTest.mockResolvedValueOnce({ ok: true, data: swept });
        expect(await tester.test(INPUT)).toMatchObject({ reason: 'crashed' });
    });

    it('a combination stopped by a fault in the code says so', async () => {
        const { tester, runTest } = setup(STRATEGY, HIDDEN);
        const cell = { params: { fast: 2 }, train: null, check: null, failure: 'SOURCE' };
        runTest.mockResolvedValue({ ok: true, data: { ...swept, cells: [cell] } });
        const result = await tester.sweep(INPUT, [FAST], vi.fn(), never);
        expect(result).toMatchObject({ cells: [{ failure: 'compile' }] });
    });

    it('prices that changed on the server are loaded again for the next try', async () => {
        const { tester, runTest } = setup(STRATEGY, HIDDEN);
        runTest.mockResolvedValue({ ok: false, status: 409, code: 'BARS_CHANGED' });
        await tester.test(INPUT);
        await tester.test(INPUT);
        expect(calls).toHaveLength(6);
    });

    it('stopping does not wait for the server', async () => {
        const { tester, runTest } = setup(STRATEGY, HIDDEN);
        const stop = new AbortController();
        runTest.mockImplementation(() => {
            stop.abort();
            return new Promise(() => {});
        });
        const result = await tester.sweep(INPUT, [FAST], none, stop.signal);
        expect(result).toMatchObject({ ok: false, reason: 'superseded' });
    });
});
