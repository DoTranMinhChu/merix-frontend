import type { Bar } from '@merix/chart';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibResult } from '../../library/client';
import type { RunInput, RunResult } from '../../library/types';
import { output, plot } from '../indicators/fakeUserHost';
import type { BarsRef } from './protocol';
import { createRemote } from './remote';

const DAY = 86_400_000;
const FIRST = Date.UTC(2026, 0, 5);
const barsOf = (count: number, first = FIRST): Bar[] =>
    Array.from({ length: count }, (_, i) => ({
        time: first + i * DAY,
        open: i,
        high: i,
        low: i,
        close: i,
        isClosed: true,
    }));
const BARS = barsOf(120);
const REF: BarsRef = {
    symbol: 'FPT',
    timeframe: '1D',
    lastSession: '2026-05-04',
    priceBasis: 'b1',
    plain: true,
};
const HIDDEN = { versionId: 7 };

/** Một kết quả có đủ mọi thứ dài theo nến. */
function resultOf(bars: readonly Bar[], over: Partial<RunResult> = {}): RunResult {
    const each = bars.map((_, i) => i);
    const style = { ...plot('x', []).style };
    return {
        times: bars.map((bar) => bar.time),
        causal: true,
        output: output({
            plots: [{ ...plot('Line', each), colors: each.map(String) }],
            fills: [
                {
                    title: '',
                    pane: 'main',
                    lower: each,
                    upper: each,
                    color: null,
                    opacity: null,
                },
            ],
            levels: [{ level: 1, title: '', pane: 'main', style }],
            shapes: [
                {
                    title: '',
                    shape: 'circle',
                    location: 'top',
                    size: 'small',
                    color: null,
                    pane: 'main',
                    points: each.map((index) => ({ index, price: null, text: null })),
                },
            ],
            columns: [
                {
                    columnId: 'c',
                    name: 'c',
                    format: 'number',
                    decimals: null,
                    colorScale: 'none',
                    align: 'right',
                    values: each,
                },
            ],
            buy: each.map(() => true),
        }),
        ...over,
    };
}
const good = (bars: readonly Bar[], over?: Partial<RunResult>): LibResult<RunResult> => ({
    ok: true,
    data: resultOf(bars, over),
});
const refused = (
    code: string,
    status = 400,
    more: { retryAfter?: number; position?: { line: number; column: number } } = {},
): LibResult<never> => ({ ok: false, status, code, ...more });

const api = {
    runVersion:
        vi.fn<
            (id: number, input: RunInput, signal?: AbortSignal) => Promise<LibResult<RunResult>>
        >(),
    runDraft:
        vi.fn<
            (
                input: RunInput & { source: string },
                signal?: AbortSignal,
            ) => Promise<LibResult<RunResult>>
        >(),
};
let remote: ReturnType<typeof createRemote>;
const run = (params = {}, bars = BARS, ref: BarsRef | null = REF, slot?: string) =>
    remote.run(HIDDEN, params, bars, ref, slot);
/** Mỗi request treo tới khi test trả lời. */
function hold() {
    const open: ((reply: LibResult<RunResult>) => void)[] = [];
    api.runVersion.mockImplementation(() => new Promise((done) => open.push(done)));
    return open;
}
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
    vi.useFakeTimers();
    api.runVersion.mockReset().mockResolvedValue(good(BARS));
    api.runDraft.mockReset().mockResolvedValue(good(BARS));
    remote = createRemote(api);
});
afterEach(() => {
    remote.dispose();
    vi.useRealTimers();
});

describe('what is asked', () => {
    it('names the bars and never sends them', async () => {
        expect(await run({ n: 3 })).toMatchObject({ ok: true });
        expect(api.runVersion.mock.calls[0]!.slice(0, 2)).toEqual([
            7,
            {
                window: {
                    symbol: 'FPT',
                    timeframe: '1D',
                    from: '2026-01-05',
                    to: '2026-05-04',
                    priceBasis: 'b1',
                },
                params: { n: 3 },
            },
        ]);
    });

    it('an outline asks for no bars', async () => {
        expect(await remote.outline({ source: 'x' })).toMatchObject({ sample: { plots: [{}] } });
        expect(api.runDraft.mock.calls[0]![0]).toEqual({ source: 'x', window: null, params: {} });
    });

    it('a transformed chart never calls the server', async () => {
        expect(await run({}, BARS, { ...REF, plain: false })).toMatchObject({
            reason: 'chartType',
        });
        expect(await run({}, BARS, null)).toMatchObject({ reason: 'unsupported' });
        expect(api.runVersion).not.toHaveBeenCalled();
    });

    it('a longer history asks again from its new first session', async () => {
        await run();
        const longer = barsOf(125, FIRST - 5 * DAY);
        api.runVersion.mockResolvedValue(good(longer));
        expect(await run({}, longer)).toMatchObject({ ok: true });
        expect(api.runVersion.mock.calls.map(([, input]) => input.window?.from)).toEqual([
            '2026-01-05',
            '2025-12-31',
        ]);
    });
});

describe('replay', () => {
    it('replay makes one request', async () => {
        for (let count = 20; count <= 119; count += 1) {
            const out = await run({}, BARS.slice(0, count));
            if (!out.ok) throw new Error(out.reason);
            const { plots, fills, shapes, columns, buy, levels } = out.output;
            for (const list of [
                plots[0]!.values,
                plots[0]!.colors!,
                fills[0]!.lower,
                fills[0]!.upper,
                shapes[0]!.points,
                columns[0]!.values,
                buy!,
            ])
                expect(list).toHaveLength(count);
            expect(levels).toHaveLength(1);
        }
        expect(api.runVersion).toHaveBeenCalledTimes(1);
    });

    it('replay hides a formula that reads the last bar', async () => {
        api.runVersion.mockResolvedValue(good(BARS, { causal: false }));
        expect(await run({}, BARS.slice(0, 50))).toMatchObject({ reason: 'replay' });
        expect(await run()).toMatchObject({ ok: true });
        expect(api.runVersion).toHaveBeenCalledTimes(1);
    });
});

describe('answers that do not fit the chart', () => {
    it.each([
        ['another first bar', [{ ...BARS[0]!, time: FIRST - DAY }, ...BARS.slice(1)]],
        ['another last bar', [...BARS.slice(0, -1), { ...BARS.at(-1)!, time: FIRST + 200 * DAY }]],
        ['too few bars', BARS.slice(0, -1)],
    ])('misaligned times are not drawn: %s', async (_name, bars) => {
        api.runVersion.mockResolvedValueOnce(good(bars));
        expect(await run()).toMatchObject({ ok: false, reason: 'barsChanged' });
        // Không giữ lại câu trả lời lệch: hỏi lại thì phải hỏi thật.
        expect(await run()).toMatchObject({ ok: true });
        expect(api.runVersion).toHaveBeenCalledTimes(2);
    });

    it('a malformed answer is a failure, not an exception', async () => {
        api.runVersion.mockResolvedValue({ ok: true, data: {} } as never);
        expect(await run()).toMatchObject({ reason: 'crashed' });
    });
});

describe('the queue', () => {
    it('at most two requests at once', async () => {
        const open = hold();
        const all = [1, 2, 3].map((n) => run({ n }));
        await settle();
        expect(api.runVersion).toHaveBeenCalledTimes(2);
        open[0]!(good(BARS));
        await settle();
        expect(api.runVersion).toHaveBeenCalledTimes(3);
        for (const answer of open.slice(1)) answer(good(BARS));
        for (const each of await Promise.all(all)) expect(each.ok).toBe(true);
    });

    it('equal requests are sent once', async () => {
        const [one, two] = await Promise.all([run({}, BARS, REF, 'a'), run({}, BARS, REF, 'b')]);
        expect(one.ok && two.ok).toBe(true);
        await run();
        expect(api.runVersion).toHaveBeenCalledTimes(1);
    });

    it('dragging a parameter asks only for the last value', async () => {
        const open = hold();
        const others = [run({ n: 100 }), run({ n: 101 })];
        const drag = Array.from({ length: 30 }, (_, n) => run({ n }, BARS, REF, 'a'));
        const same = run({ n: 5 }, BARS, REF, 'b');
        for (const each of drag.slice(0, -1))
            expect(await each).toMatchObject({ reason: 'superseded' });
        for (let i = 0; i < 4; i += 1) {
            await vi.advanceTimersByTimeAsync(300);
            open[i]!(good(BARS));
        }
        for (const each of await Promise.all([...others, drag.at(-1)!, same]))
            expect(each.ok).toBe(true);
        expect(api.runVersion.mock.calls.map(([, input]) => input.params.n)).toEqual([
            100, 101, 29, 5,
        ]);
    });

    it('a held key sends the first and the last value, even when nothing else waits', async () => {
        const values = () => api.runVersion.mock.calls.map(([, input]) => input.params.n);
        const held: ReturnType<typeof run>[] = [];
        for (let n = 0; n < 30; n += 1) {
            held.push(run({ n }, BARS, REF, 'a'));
            await vi.advanceTimersByTimeAsync(33);
        }
        expect(values()).toEqual([0]);
        await vi.advanceTimersByTimeAsync(300);
        expect(values()).toEqual([0, 29]);
        expect(await held[0]).toMatchObject({ ok: true });
        expect(await held[28]).toMatchObject({ reason: 'superseded' });
        expect(await held[29]).toMatchObject({ ok: true });

        // Giá trị đã có câu trả lời thì vẽ ngay; nến dài thêm thì hỏi ngay.
        expect(await run({ n: 0 }, BARS, REF, 'a')).toMatchObject({ ok: true });
        const longer = barsOf(125, FIRST - 5 * DAY);
        api.runVersion.mockResolvedValue(good(longer));
        expect(await run({ n: 0 }, longer, REF, 'a')).toMatchObject({ ok: true });
        expect(values()).toEqual([0, 29, 0]);
    });

    it('a chart that need not wait does not wait for one that does', async () => {
        await run({ n: 0 }, BARS, REF, 'a');
        const waiting = run({ n: 1 }, BARS, REF, 'a');
        expect(await run({ n: 1 }, BARS, REF, 'b')).toMatchObject({ ok: true });
        expect(await waiting).toMatchObject({ ok: true });
        expect(api.runVersion).toHaveBeenCalledTimes(2);
    });

    it('keeps the 32 latest results', async () => {
        for (let n = 0; n < 33; n += 1) await run({ n });
        await run({ n: 32 });
        expect(api.runVersion).toHaveBeenCalledTimes(33);
        await run({ n: 0 });
        expect(api.runVersion).toHaveBeenCalledTimes(34);
    });

    it('dispose aborts what is running', async () => {
        hold();
        const all = [1, 2, 3].map((n) => run({ n }));
        await settle();
        remote.dispose();
        for (const each of await Promise.all(all)) expect(each.ok).toBe(false);
        for (const [, , signal] of api.runVersion.mock.calls) expect(signal!.aborted).toBe(true);
        expect(await run()).toMatchObject({ ok: false });
        expect(api.runVersion).toHaveBeenCalledTimes(2);
    });

    it('nothing is sent again after dispose', async () => {
        api.runVersion.mockResolvedValue(refused('RUNNER_UNAVAILABLE', 503));
        const waiting = run();
        await settle();
        remote.dispose();
        expect(await waiting).toMatchObject({ ok: false });
        await vi.advanceTimersByTimeAsync(5_000);
        expect(api.runVersion).toHaveBeenCalledTimes(1);
    });

    it('a stalled request gives its place back', async () => {
        api.runVersion.mockImplementation(
            (_id, _input, signal) =>
                new Promise((done) =>
                    signal!.addEventListener('abort', () => done(refused('NETWORK', 0))),
                ),
        );
        const stalled = run();
        await vi.advanceTimersByTimeAsync(15_000);
        expect(await stalled).toMatchObject({ reason: 'offline' });
        expect(api.runVersion).toHaveBeenCalledTimes(1);
    });
});

describe('refusals', () => {
    it('a busy server is asked again, then reported', async () => {
        const busy = [
            refused('RUNNER_UNAVAILABLE', 503),
            refused('RATE_LIMITED', 429, { retryAfter: 1 }),
        ];
        for (const each of busy) api.runVersion.mockResolvedValueOnce(each);
        const lucky = run();
        await vi.advanceTimersByTimeAsync(999);
        expect(api.runVersion).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(1_001);
        expect(await lucky).toMatchObject({ ok: true });

        for (const each of busy) {
            api.runVersion.mockReset().mockResolvedValue(each);
            const unlucky = run({ n: busy.indexOf(each) });
            await vi.advanceTimersByTimeAsync(10_000);
            expect(await unlucky).toMatchObject({ reason: 'busy' });
            expect(api.runVersion).toHaveBeenCalledTimes(3);
        }
    });

    it('a run the server gave up on after seconds is not repeated', async () => {
        api.runVersion.mockImplementation(
            () =>
                new Promise((done) =>
                    setTimeout(() => done(refused('RUNNER_UNAVAILABLE', 503)), 4_300),
                ),
        );
        const slow = run();
        await vi.advanceTimersByTimeAsync(20_000);
        expect(await slow).toMatchObject({ reason: 'busy' });
        expect(api.runVersion).toHaveBeenCalledTimes(1);
    });

    it.each([
        ['RATE_LIMITED', 429, 'limited'],
        ['PARAMS_LIMIT', 403, 'paramsLimit'],
        ['UNAUTHORIZED', 401, 'signIn'],
        ['ACCOUNT_MISMATCH', 401, 'accountChanged'],
        ['INDICATOR_REMOVED', 404, 'removed'],
        ['INDICATOR_NOT_FOUND', 404, 'missing'],
        ['RUN_TOO_HEAVY', 400, 'budget'],
        ['BARS_CHANGED', 409, 'barsChanged'],
        ['SOURCE_INVALID', 400, 'compile'],
        ['NETWORK', 0, 'offline'],
        ['RUN_FAILED', 400, 'crashed'],
        ['PROTECTED_CALLS', 400, 'argument'],
        ['EXTEND_PROTECTED', 400, 'argument'],
    ])('%s is reported once, and not remembered', async (code, status, reason) => {
        api.runVersion.mockResolvedValueOnce(refused(code, status, { retryAfter: 40 }));
        // Gọi sai chỉ báo ẩn thì mã lỗi đi kèm, để trình soạn chọn đúng câu.
        const why = reason === 'argument' ? { code } : {};
        expect(await run()).toMatchObject({ ok: false, reason, diagnostics: [], ...why });
        expect(await run()).toMatchObject({ ok: true });
        expect(api.runVersion).toHaveBeenCalledTimes(2);
    });

    it("a refused argument points at the caller's line", async () => {
        const source = 'indicator("X")\nplot(rsi(close * 2))';
        const position = { line: 2, column: 6 };
        api.runDraft.mockResolvedValue(refused('PROTECTED_ARGUMENT', 400, { position }));
        const at = source.indexOf('rsi');
        expect(await remote.outline({ source })).toMatchObject({
            reason: 'argument',
            diagnostics: [
                {
                    code: 'FL5001',
                    severity: 'error',
                    start: { ...position, offset: at },
                    end: { line: 2, column: 9, offset: at + 3 },
                },
            ],
        });
    });
});
