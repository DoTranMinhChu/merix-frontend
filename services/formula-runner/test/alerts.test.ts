import type { DailyBarsPayload } from '@merix/market';
import { sessionTime } from '@merix/market';
import { describe, expect, it, vi } from 'vitest';
import { alertsBytes, type AlertCheck, type AlertsReply } from '../src/alerts';
import { frame, longHistory, stored } from './fixtures/programs';

/** Phiên thứ `i` của mã bịa: mỗi ngày một phiên, kể cả cuối tuần. */
const day = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
const closes = (values: readonly number[]): DailyBarsPayload => ({
    unit: 'VND',
    bars: values.map((value, i) => ({
        date: day(i),
        open: value * 1_000,
        high: value * 1_000 + 100,
        low: value * 1_000 - 100,
        close: value * 1_000,
        volume: 5_000,
        ohlcFilled: false,
    })),
});
/** Phiên 5 (đã xét) đóng ở 20; phiên 6 vượt 21, phiên 7 về lại, phiên 8 vượt nữa. */
const PRICES = closes([20, 20, 20, 20, 20, 20, 22, 20, 23]);

const alert = (id: number, over: Partial<AlertCheck>): AlertCheck => ({
    id,
    symbol: 0,
    condition: 'CROSS_UP',
    level: null,
    geometry: null,
    root: null,
    params: {},
    plotId: null,
    after: day(5),
    armed: day(5),
    ...over,
});
const fire = (i: number, close: number, level: number | null) => ({
    session: day(i),
    close,
    level,
});
const draft = (source: string) => ({ root: { source, imports: [] } });

const reply = (
    alerts: readonly object[],
    symbols: Record<string, DailyBarsPayload> = { FPT: PRICES },
    head: object = {},
) => alertsBytes(frame({ timeframe: '1D', alerts, ...head }, symbols));
function check(...args: Parameters<typeof reply>): AlertsReply['results'] {
    const bytes = reply(...args)!;
    const parsed = JSON.parse(bytes.toString()) as AlertsReply;
    expect(Object.keys(parsed)).toEqual(['results']);
    return parsed.results;
}
const firesOf = (over: Partial<AlertCheck>, symbols?: Record<string, DailyBarsPayload>) => {
    const [result] = check([alert(1, over)], symbols);
    expect(result!.problem).toBeNull();
    return result!.fires;
};

const LINE = 'indicator("L")\ninput n = int(1, min = 0, max = 9)\nplot(20 + n, title = "Line")';

describe('alerts', () => {
    it('price, line, plot and condition alerts in one batch', () => {
        const rising = {
            anchors: [
                { time: sessionTime(day(0)), price: 14.5 },
                { time: sessionTime(day(1)), price: 15.5 },
            ],
            flat: false,
            log: false,
        };
        const results = check(
            [
                alert(11, { level: 21 }),
                alert(12, { geometry: rising, condition: 'BELOW' }),
                alert(13, { ...draft(LINE), plotId: 'line', params: { n: 2 } }),
                alert(14, {
                    ...draft('indicator("R")\nplot(close * 2, title = "Double")'),
                    plotId: 'double',
                    level: 45,
                }),
                alert(15, { ...draft('indicator("F")\nfilter(close > 21)'), condition: null }),
                alert(16, { symbol: 1, level: 5, condition: 'CROSS_DOWN' }),
            ],
            { FPT: PRICES, SSI: closes([6, 6, 6, 6, 6, 6, 6, 4]) },
        );
        expect(results).toEqual([
            { id: 11, fires: [fire(6, 22, 21), fire(8, 23, 21)], problem: null },
            // Đường tăng 1 mỗi phiên: phiên 6 ở 20,5, phiên 7 ở 21,5, phiên 8 ở 22,5.
            { id: 12, fires: [fire(7, 20, 21.5)], problem: null },
            // Chạm đúng 22 cũng là cắt; phiên 8 đi từ dưới lên.
            { id: 13, fires: [fire(6, 22, 22), fire(8, 23, 22)], problem: null },
            { id: 14, fires: [fire(8, 23, 46)], problem: null },
            { id: 15, fires: [fire(6, 22, null), fire(8, 23, null)], problem: null },
            { id: 16, fires: [fire(7, 4, 5)], problem: null },
        ]);
    });

    it('a horizontal ray arrives as a line whose two anchors are a millisecond apart', () => {
        const at = (i: number) => {
            const from = { time: sessionTime(day(i)), price: 21 };
            return { anchors: [from, { ...from, time: from.time + 1 }], flat: false, log: false };
        };
        expect(firesOf({ geometry: at(2) })).toEqual([fire(6, 22, 21), fire(8, 23, 21)]);
        expect(firesOf({ geometry: at(7) })).toEqual([fire(8, 23, 21)]);
    });

    it('a condition that already holds fires on the first session after it is set', () => {
        const holds = { ...draft('indicator("F")\nfilter(close > 1)'), condition: null };
        expect(firesOf(holds)).toEqual([fire(6, 22, null)]);
        expect(firesOf({ level: 1, condition: 'ABOVE' })).toEqual([fire(6, 22, 1)]);
        // Đã báo ở phiên 6 rồi: xét tiếp từ phiên 6 thì im.
        expect(firesOf({ ...holds, after: day(6) })).toEqual([]);
    });

    it('a session without a bar means the last one before it', () => {
        const gap = { ...PRICES, bars: PRICES.bars.filter((_, i) => i !== 5) };
        expect(firesOf({ level: 21 }, { FPT: gap })).toEqual([fire(6, 22, 21), fire(8, 23, 21)]);
        // Đặt trước mọi nến được gửi.
        const early = { level: 1, condition: 'ABOVE' as const, armed: '2020-01-01', after: day(5) };
        expect(firesOf(early)).toEqual([]);
        expect(firesOf({ ...early, after: '2020-01-01' }, { FPT: closes([2, 2]) })).toEqual([
            fire(0, 2, 1),
        ]);
    });

    it('no more than the last five sessions are looked at', () => {
        const zigzag = closes(Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? 20 : 22)));
        const fires = firesOf({ level: 21, after: day(1), armed: day(1) }, { FPT: zigzag });
        expect(fires.map((each) => each.session)).toEqual([day(15), day(17), day(19)]);
    });

    it('a line drawn ahead of price is read where the chart shows it, one drawn behind is refused', () => {
        const shifted = (offset: number) => ({
            ...draft(`indicator("S")\nplot(close, title = "Line", offset = ${offset})`),
            plotId: 'line',
        });
        // Đường ở phiên 6 là giá phiên 5, ở phiên 8 là giá phiên 7.
        expect(firesOf(shifted(1))).toEqual([fire(6, 22, 20), fire(8, 23, 20)]);
        // Ở các phiên mới nhất đường này chưa có giá trị: cảnh báo sẽ nằm đó mà không bao giờ báo.
        expect(check([alert(1, shifted(-2))])).toEqual([{ id: 1, fires: [], problem: 'FAILED' }]);
    });
});

describe('hidden formulas', () => {
    const SOURCE = `indicator("H")
input n = int(1, min = 0, max = 9)
bimat_a3f1 = 20.7391 + n
plot(bimat_a3f1, title = "Line")
filter(close > bimat_a3f1)`;
    const programs = [stored(7, SOURCE, { sealed: true })];
    const root = { programId: 7 };

    it('a hidden plot gives its value only at a fire', () => {
        const quiet = alert(2, { root, plotId: 'line', params: { n: 9 } });
        const bytes = reply(
            [alert(1, { root, plotId: 'line' }), quiet, alert(3, { root, condition: null })],
            undefined,
            { programs },
        )!.toString();
        expect(JSON.parse(bytes)).toEqual({
            results: [
                { id: 1, fires: [fire(6, 22, 21.7391), fire(8, 23, 21.7391)], problem: null },
                { id: 2, fires: [], problem: null },
                { id: 3, fires: [fire(6, 22, null), fire(8, 23, null)], problem: null },
            ],
        });
        expect(bytes).not.toMatch(/bimat|29\.7391|sealed|stats|elapsed/);
    });

    it('is held to the argument rule', () => {
        const source = 'indicator("M")\nimport h@1.0.0 as h\nplot(h(close), title = "Line")';
        const probe = { root: { source, imports: [{ alias: 'h', id: 7 }] }, plotId: 'line' };
        const [result] = check([alert(1, probe)], undefined, { programs });
        expect(result).toEqual({ id: 1, fires: [], problem: 'FAILED' });
    });
});

describe('a running total', () => {
    const TOTAL = 'indicator("O")\nplot(cum(close), title = "Line")\nfilter(cum(close) > 1)';
    const programs = [stored(8, TOTAL, { sealed: true })];
    const calling = {
        source: 'indicator("M")\nimport o@1.0.0 as o\nplot(o(), title = "Line")',
        imports: [{ alias: 'o', id: 8 }],
    };

    it('is refused against a fixed level, also in a formula it calls or a hidden one', () => {
        const roots = [draft(TOTAL).root, calling, { programId: 8 }];
        const alerts = roots.map((root, i) => alert(i, { root, plotId: 'line', level: 100 }));
        expect(check(alerts, undefined, { programs })).toEqual(
            roots.map((_, id) => ({ id, fires: [], problem: 'CUMULATIVE' })),
        );
    });

    it('is still compared with the close, and still decides a filter', () => {
        const root = { programId: 8 };
        const alerts = [alert(1, { root, plotId: 'line' }), alert(2, { root, condition: null })];
        const results = check(alerts, undefined, { programs });
        expect(results.map((each) => each.problem)).toEqual([null, null]);
    });
});

describe('a failing alert', () => {
    it('a missing plot is a failure, and leaves the others alone', () => {
        const heavy = Array.from({ length: 600 }, (_, i) => `plot(close + ${i})`).join('\n');
        const bad: Partial<AlertCheck>[] = [
            { ...draft(LINE), plotId: 'nope' },
            { ...draft(LINE), plotId: null },
            { ...draft(LINE), plotId: 'line', params: { n: 99 } },
            { ...draft('indicator("X")\nplot(nope)'), plotId: 'plot' },
            { ...draft('indicator("N")\nplot(close)'), condition: null },
            { ...draft('indicator("A")\nfilter(close < lastValue(close))'), condition: null },
            { root: { programId: 404 }, plotId: 'line' },
            {},
            { level: 21, condition: null },
            { level: 21, symbol: 9 },
            { level: 21, armed: 'someday' },
            { geometry: { flat: true, log: false } as never },
        ];
        const alerts = [alert(1, { level: 21 }), ...bad.map((over, i) => alert(i + 2, over))];
        const results = check([
            ...alerts,
            alert(90, { ...draft(`indicator("H")\n${heavy}`), plotId: 'plot' }),
            alert(91, { level: 21 }),
        ]);
        expect(results.at(0)).toMatchObject({ id: 1, problem: null, fires: [{}, {}] });
        expect(results.slice(1, -2)).toEqual(
            bad.map((_, i) => ({ id: i + 2, fires: [], problem: 'FAILED' })),
        );
        expect(results.at(-2)).toEqual({ id: 90, fires: [], problem: 'HEAVY' });
        expect(results.at(-1)).toMatchObject({ id: 91, problem: null, fires: [{}, {}] });
    });

    it('a symbol whose bars make no sense fails its own alerts only', () => {
        const broken = { ...PRICES, bars: PRICES.bars.map((bar) => ({ ...bar, date: 'x' })) };
        const results = check([alert(1, { level: 21 }), alert(2, { level: 21, symbol: 1 })], {
            BAD: broken,
            FPT: PRICES,
        });
        expect(results.map((each) => each.problem)).toEqual(['FAILED', null]);
        expect(check([alert(1, { level: 21 })], { NEW: closes([]) })).toEqual([
            { id: 1, fires: [], problem: null },
        ]);
        const last = PRICES.bars.length - 1;
        const blank = PRICES.bars.map((bar, i) => (i === last ? { ...bar, close: NaN } : bar));
        const holds = { ...draft('indicator("F")\nfilter(barIndex > 0)'), condition: null };
        expect(check([alert(1, holds)], { FPT: { ...PRICES, bars: blank } })).toEqual([
            { id: 1, fires: [], problem: 'FAILED' },
        ]);
    });

    it('a pause of the process does not make an alert HEAVY, real work does', () => {
        const long = longHistory(2_000);
        const at = long.bars.at(-2)!.date;
        const holds = {
            ...draft('indicator("F")\nfilter(sma(close, 5) > 0)'),
            condition: null,
            after: at,
            armed: at,
        };
        const problem = () => check([alert(1, holds)], { FPT: long })[0]!.problem;
        let now = 1_000_000;
        // Mỗi lần xem đồng hồ là đã trôi 0,3 giây, nhiều hơn hạn của một cảnh báo.
        const wall = vi.spyOn(Date, 'now').mockImplementation(() => (now += 300));
        const paused = problem();
        wall.mockRestore();
        expect(paused).toBeNull();

        let user = 0;
        const thread = vi
            .spyOn(process, 'threadCpuUsage')
            .mockImplementation(() => ({ user: (user += 300_000), system: 0 }));
        const worked = problem();
        thread.mockRestore();
        expect(worked).toBe('HEAVY');
    });

    it('alerts not reached in time are HEAVY, the ones before keep their results', () => {
        let now = 1_000_000;
        const clock = vi.spyOn(Date, 'now').mockImplementation(() => (now += 1_000));
        const results = check(Array.from({ length: 30 }, (_, i) => alert(i, { level: 21 })));
        clock.mockRestore();
        expect(results.map((each) => each.id)).toEqual(Array.from({ length: 30 }, (_, i) => i));
        const reached = results.findIndex((each) => each.problem !== null);
        expect(reached).toBeGreaterThan(5);
        for (const each of results.slice(0, reached)) expect(each.fires).toHaveLength(2);
        for (const { fires, problem } of results.slice(reached))
            expect({ fires, problem }).toEqual({ fires: [], problem: 'HEAVY' });
    });
});

describe('a body', () => {
    it('of the wrong shape is refused', () => {
        expect(reply([])!.toString()).toBe('{"results":[]}');
        for (const head of [{ alerts: {} }, { alerts: [null] }, { alerts: [{ id: 'x' }] }])
            expect(reply([], undefined, head), JSON.stringify(head)).toBeNull();
        // Cảnh báo chỉ xét theo nến ngày.
        expect(reply([], undefined, { timeframe: '1W' })).toBeNull();
        expect(alertsBytes(frame({ timeframe: '1D' }, { A: longHistory(3) }))).toBeNull();
        expect(alertsBytes(Buffer.from('{}'))).toBeNull();
    });
});
