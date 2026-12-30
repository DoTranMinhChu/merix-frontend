import { scanHit } from '@merix/analysis';
import { compile } from '@merix/formula';
import { aggregateBars, sessionDate, toDailyBars, type DailyBarsPayload } from '@merix/market';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { toColumns } from '../../../src/terminal/formula/columns';
import * as engine from '../../../src/terminal/formula/engine';
import { MAX_REPLY_BYTES } from '../src/run';
import { scanBytes, threadMs, type ScanReply } from '../src/scan';
import { CHART_BARS, frame, longHistory, stored } from './fixtures/programs';

vi.mock('../../../src/terminal/formula/engine', async (load) => {
    const real = await load<typeof engine>();
    return { ...real, runProgram: vi.fn(real.runProgram) };
});
afterEach(() => vi.clearAllMocks());

const draft = (source: string, imports: object[] = []) => ({ root: { source, imports } });
const HEAD = { params: {}, timeframe: '1D', within: 1 };
const scan = (head: object, symbols: Record<string, DailyBarsPayload> = { FPT: CHART_BARS }) =>
    JSON.parse(scanBytes(frame({ ...HEAD, ...head }, symbols))!.toString()) as ScanReply;

function accepted(reply: ScanReply) {
    if (!reply.ok) throw new Error(JSON.stringify(reply));
    return reply;
}
/** `count` phiên cuối của mã mẫu, có thể sửa. */
const last = (
    count: number,
    change: (bar: DailyBarsPayload['bars'][number]) => object = () => ({}),
) =>
    ({
        unit: 'VND',
        bars: CHART_BARS.bars.slice(-count).map((bar) => ({ ...bar, ...change(bar) })),
    }) as DailyBarsPayload;

const TREND = `indicator("Trend")
input n = int(5, min = 1, max = 50)
filter(close > sma(close, n))
column("EMA", ema(close, n), format = "price", decimals = 2, align = "left")
column("Volume", volume)
plot(close)`;

describe('a scan', () => {
    it.each(['1D', '1W', '1M'])("row equals the chart's last bar on %s", (timeframe) => {
        const source =
            'indicator("C")\ncolumn("RSI", rsi(close, 14))\ncolumn("Low", low - open)\ncolumn("Bar", interval())';
        const reply = accepted(scan({ ...draft(source), timeframe }));

        const bars = aggregateBars(toDailyBars(CHART_BARS), timeframe);
        const { output } = engine.runProgram(
            compile(source).program!,
            new Map(),
            {},
            toColumns(bars),
            timeframe,
        );
        const bar = bars.at(-1)!;
        expect(reply.rows).toEqual([
            {
                symbol: 'FPT',
                date: sessionDate(bar.time),
                close: bar.close,
                volume: bar.volume,
                values: output.columns.map((column) => column.values.at(-1)),
            },
        ]);
        expect(reply.rows[0]!.values).not.toContain(null);
    });

    it('lists the latest match inside the window, with what the contract names and no more', () => {
        const head = { ...draft(TREND), params: { n: 20 }, within: 20 };
        const bars = toDailyBars(CHART_BARS);
        const { output } = engine.runProgram(
            compile(TREND).program!,
            new Map(),
            { n: 20 },
            toColumns(bars),
            '1D',
        );
        const hit = scanHit(output, bars.length, 20)!;
        const bar = bars[hit.index]!;
        expect(scan(head)).toEqual({
            ok: true,
            columns: [
                { name: 'EMA', format: 'price', decimals: 2, align: 'left' },
                { name: 'Volume', format: 'number', decimals: null, align: 'right' },
            ],
            rows: [
                {
                    symbol: 'FPT',
                    date: sessionDate(bar.time),
                    close: bar.close,
                    volume: bar.volume,
                    values: hit.values,
                },
            ],
            heavy: 0,
            failed: 0,
            sealedCalls: [],
        });
    });

    it('a symbol that does not match has no row, nor has one without bars', () => {
        const never = 'indicator("N")\nfilter(close < 0)\ncolumn("C", close)';
        const symbols = { FPT: CHART_BARS, NEW: { unit: 'VND', bars: [] } as DailyBarsPayload };
        const none = accepted(scan(draft(never), symbols));
        expect(none).toMatchObject({ rows: [], heavy: 0, failed: 0, columns: [{ name: 'C' }] });
        expect(accepted(scan(draft('indicator("N")\ncolumn("C", close)'), symbols)).rows).toEqual([
            expect.objectContaining({ symbol: 'FPT' }),
        ]);
    });

    it('a missing volume stays missing', () => {
        const symbols = { A: last(30, (bar) => ({ volume: null, date: bar.date })) };
        const source = 'indicator("V")\nfilter(na(volume))\ncolumn("V", volume)';
        expect(accepted(scan(draft(source), symbols)).rows).toEqual([
            expect.objectContaining({ symbol: 'A', volume: null, values: [null] }),
        ]);
    });

    it('a missing open, high or low is the close, as on the chart', () => {
        const symbols = { A: last(3, (bar) => ({ open: bar.close, ohlcFilled: true })) };
        const source = 'indicator("O")\ncolumn("O", open)\ncolumn("H", high)';
        const { close, high } = CHART_BARS.bars.at(-1)!;
        expect(accepted(scan(draft(source), symbols)).rows[0]!.values).toEqual([
            close / 1_000,
            high / 1_000,
        ]);
    });

    it('one failing symbol does not fail the batch', () => {
        const broken = last(5, () => ({ date: 'not a day' }));
        const symbols = { A: CHART_BARS, B: broken, C: CHART_BARS };
        const reply = accepted(scan(draft('indicator("F")\ncolumn("C", close)'), symbols));
        expect(reply.rows.map((row) => row.symbol)).toEqual(['A', 'C']);
        expect(reply).toMatchObject({ failed: 1, heavy: 0 });
    });

    it('a close that is not a number fails its symbol, instead of leaving as null', () => {
        const source = draft('indicator("F")\ncolumn("One", 1 + 0 * barIndex)');
        for (const close of [Number.NaN, Infinity]) {
            const symbols = { A: CHART_BARS, B: last(5, () => ({ close })), C: CHART_BARS };
            const reply = accepted(scan(source, symbols));
            expect(reply.rows.map((row) => row.symbol)).toEqual(['A', 'C']);
            expect(reply).toMatchObject({ failed: 1, heavy: 0 });
        }
    });

    it('slow symbols are counted, and too many of them stop the batch', () => {
        // 50 đường trên 12.000 phiên quá trần điểm vẽ, trên 2 phiên thì không: chắc hơn là đua với
        // đồng hồ của một máy bận. Phần giờ thì xem hạn đã gửi đi.
        const lines = Array.from({ length: 50 }, (_, i) => `plot(close + ${i})`);
        const source = `indicator("S")\n${lines.join('\n')}\ncolumn("C", close)`;
        const slow = longHistory(12_000);
        const reply = accepted(scan(draft(source), { A: last(2), B: slow, C: last(2) }));
        expect(reply.rows.map((row) => row.symbol)).toEqual(['A', 'C']);
        expect(reply).toMatchObject({ failed: 0, heavy: 1 });
        for (const call of vi.mocked(engine.runProgram).mock.calls) expect(call[6]).toBe(200);

        const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
        vi.mocked(engine.runProgram).mockClear();
        const all = scan(draft(source), Object.fromEntries(names.map((name) => [name, slow])));
        expect(all).toEqual({ ok: false, reason: 'HEAVY', sealedCalls: [] });
        expect(engine.runProgram).toHaveBeenCalledTimes(6);
    });

    describe('the time of a symbol', () => {
        const real = vi.mocked(engine.runProgram).getMockImplementation()!;
        afterEach(() => void vi.mocked(engine.runProgram).mockImplementation(real));
        /** Làm `work` giữa mỗi lần chạy, ngay trước lời gọi chỉ báo ẩn. */
        const during = (work: () => void) =>
            vi.mocked(engine.runProgram).mockImplementation((...args) => {
                const call = args[5]!;
                args[5] = (program, given) => {
                    work();
                    call(program, given);
                };
                return real(...args);
            });
        const programs = [stored(7, 'indicator("H")\nplot(sma(close, 5))', { sealed: true })];
        const body = {
            ...draft('indicator("M")\nimport h@1.0.0 as h\ncolumn("C", h())', [
                { alias: 'h', id: 7 },
            ]),
            programs,
        };
        const named = (count: number) =>
            Object.fromEntries(Array.from({ length: count }, (_, i) => [`S${i}`, CHART_BARS]));

        it('does not count a pause of the process', () => {
            during(() => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 260));
            const reply = accepted(scan(body, named(2)));
            expect(reply.rows.map((row) => row.symbol)).toEqual(['S0', 'S1']);
            expect(reply).toMatchObject({ heavy: 0, failed: 0 });
        });

        it('counts real work, and six such symbols still stop the batch', () => {
            during(() => {
                const until = threadMs() + 260;
                while (threadMs() < until);
            });
            const { sealedCalls: _calls, ...reply } = scan(body, named(8));
            expect(reply).toEqual({ ok: false, reason: 'HEAVY' });
            expect(engine.runProgram).toHaveBeenCalledTimes(6);
        });
    });

    it('a symbol whose columns differ from the others is not put under their names', () => {
        const source = `indicator("B")
if lastValue(close) > 100 {
  column("High", close)
} else {
  column("Low", close)
}`;
        const cheap = last(5);
        const dear = last(5, (bar) => ({ close: bar.close * 10, high: bar.high * 10 }));
        const reply = accepted(scan(draft(source), { A: cheap, B: dear, C: cheap }));
        expect(reply.columns).toMatchObject([{ name: 'Low' }]);
        expect(reply.rows.map((row) => row.symbol)).toEqual(['A', 'C']);
        expect(reply.failed).toBe(1);
    });

    it('a symbol without columns leaves the names to the next one, and has blanks under them', () => {
        const source = `indicator("B")
filter(close > 0)
if lastValue(close) > 100 {
  column("High", close)
}`;
        const cheap = last(5);
        const dear = last(5, (bar) => ({ close: bar.close * 10, high: bar.high * 10 }));
        const reply = accepted(scan(draft(source), { A: cheap, B: dear, C: dear, D: cheap }));
        expect(reply.columns).toMatchObject([{ name: 'High' }]);
        expect(reply.rows.map(({ symbol, values }) => [symbol, values])).toEqual([
            ['A', [null]],
            ['B', [618]],
            ['C', [618]],
            ['D', [null]],
        ]);
        expect(reply.failed).toBe(0);
    });

    it('more than 16 columns stop the scan at the first symbol that shows them', () => {
        const columns = (count: number) =>
            Array.from({ length: count }, (_, i) => `column("C${i}", close)`).join('\n');
        const symbols = { A: last(3), B: last(3), C: last(3) };
        const full = accepted(scan(draft(`indicator("C")\n${columns(16)}`), symbols));
        expect(full.columns).toHaveLength(16);
        expect(full.rows).toHaveLength(3);

        const tooMany = { ok: false, reason: 'TOO_MANY_COLUMNS', sealedCalls: [] };
        vi.mocked(engine.runProgram).mockClear();
        expect(scan(draft(`indicator("C")\n${columns(17)}`), symbols)).toEqual(tooMany);
        expect(engine.runProgram).toHaveBeenCalledTimes(1);

        // Mã đầu ít cột, mã sau nhiều cột: vẫn dừng, không phải bỏ riêng mã sau.
        const some = `indicator("C")\nif lastValue(close) > 100 {\n${columns(17)}\n} else {\n${columns(1)}\n}`;
        const dear = last(3, (bar) => ({ close: bar.close * 10, high: bar.high * 10 }));
        vi.mocked(engine.runProgram).mockClear();
        expect(scan(draft(some), { A: last(3), B: dear, C: last(3) })).toEqual(tooMany);
        expect(engine.runProgram).toHaveBeenCalledTimes(2);
    });

    it('a reply over the limit is refused, and still reports the tries', () => {
        const programs = [stored(7, 'indicator("H")\ncolumn("C", close)', { sealed: true })];
        const body = { root: { programId: 7 }, programs };
        const sealedCalls = [{ id: 7, args: '[]' }];
        // Tên mã dài là cách rẻ nhất để có một câu trả lời lớn.
        const named = (length: number) => ({ ['A'.repeat(length)]: last(2) });
        expect(accepted(scan(body, named(MAX_REPLY_BYTES - 1_000))).rows).toHaveLength(1);
        expect(scan(body, named(MAX_REPLY_BYTES))).toEqual({
            ok: false,
            reason: 'HEAVY',
            sealedCalls,
        });
    });
});

describe('refused before any bar is read', () => {
    const refused = (head: object) => {
        const reply = scan(head, { A: last(3, () => ({ date: 'not a day' })) });
        expect(engine.runProgram).not.toHaveBeenCalled();
        return reply;
    };

    it('nothing to scan', () => {
        const nothing = { ok: false, reason: 'NOTHING', sealedCalls: [] };
        expect(refused(draft('indicator("P")\nplot(close)\nbuy(close > open)'))).toEqual(nothing);
        // Lời gọi trong một import không phải của công thức này.
        const inner = stored(2, 'indicator("I")\nplot(close)\nfilter(close > 0)');
        const outer = 'indicator("O")\nimport i@1.0.0 as i\nplot(i())';
        expect(refused({ ...draft(outer, [{ alias: 'i', id: 2 }]), programs: [inner] })).toEqual(
            nothing,
        );
    });

    it('params the formula does not take, a draft with an error, a broken program', () => {
        expect(refused({ ...draft(TREND), params: { n: 51 } })).toMatchObject({ reason: 'PARAMS' });
        expect(refused(draft('indicator("X")\nfilter(nope)'))).toMatchObject({ reason: 'SOURCE' });
        expect(refused({ root: { programId: 9 } })).toMatchObject({ reason: 'FAILED' });
    });

    it('a formula reading the last bar cannot look back', () => {
        const ahead = draft('indicator("L")\nfilter(close == lastValue(close))');
        expect(refused({ ...ahead, within: 2 })).toMatchObject({ reason: 'NOT_CAUSAL' });
        expect(accepted(scan({ ...ahead, within: 1 })).rows).toHaveLength(1);
    });
});

describe('hidden parts', () => {
    const HIDDEN = `indicator("Hidden")
input src = source(close)
input n = int(5, min = 1, max = 50)
bimat_71c0 = sma(src, n) * 0.7391
plot(bimat_71c0, title = "Line")
filter(close > bimat_71c0)
column("Gap", close - bimat_71c0)`;
    const CALLER = 'indicator("Mine")\nimport hidden@1.0.0 as h\n';
    const BIND = [{ alias: 'h', id: 7 }];
    const programs = [stored(7, HIDDEN, { sealed: true })];

    it('answer only what the contract lists', () => {
        const symbols = { FPT: CHART_BARS, SSI: last(300) };
        const reply = accepted(scan({ root: { programId: 7 }, programs, within: 20 }, symbols));
        expect(Object.keys(reply).sort()).toEqual(
            ['columns', 'failed', 'heavy', 'ok', 'rows', 'sealedCalls'].sort(),
        );
        expect(reply.rows).toHaveLength(2);
        for (const row of reply.rows)
            expect(Object.keys(row).sort()).toEqual([
                'close',
                'date',
                'symbol',
                'values',
                'volume',
            ]);
        // Cùng bộ tham số ở mọi mã là một lần thử, không phải một lần mỗi mã.
        expect(reply.sealedCalls).toEqual([{ id: 7, args: '[["n",5],["src","close"]]' }]);
        expect(JSON.stringify(reply)).not.toMatch(/bimat|0\.7391|stats|elapsed|filter|plots/);
    });

    it('an argument refused on the prices of one symbol costs that symbol only', () => {
        // Mã mới niêm yết chưa có trung bình 200 phiên: đối số thứ hai trống. Lượt đầu của nó đã chạy.
        const source = `${CALLER}count = lastValue(barIndex % 50) + 1
filter(h(close, count) + h(close, lastValue(floor(sma(close, 200) / 10))) > 0)`;
        const symbols = { OLD: last(300), NEW: last(20), ALSO: last(310) };
        const body = { ...draft(source, BIND), programs };
        const reply = accepted(scan(body, symbols));
        expect(reply.rows.map((row) => row.symbol)).toEqual(['OLD', 'ALSO']);
        expect(reply).toMatchObject({ failed: 1, heavy: 0 });
        expect(reply.sealedCalls).toContainEqual({ id: 7, args: '[["n",20],["src","close"]]' });

        // Không mã nào chạy được thì mới là lỗi của công thức; mã chưa có nến không tính.
        const empty: DailyBarsPayload = { unit: 'VND', bars: [] };
        expect(scan(body, { NIL: empty, NEW: last(20), NEWER: last(10) })).toMatchObject({
            ok: false,
            reason: 'ARGUMENT',
            sealedCalls: [
                { id: 7, args: '[["n",20],["src","close"]]' },
                { id: 7, args: '[["n",10],["src","close"]]' },
            ],
        });
    });

    it('a fault only the run can see costs its symbols, never the whole scan', () => {
        // Backend coi `SOURCE` của một lô là hỏng cả lượt lọc.
        const source =
            'indicator("X")\nfn g(x) {\nif x > 0 {\nfilter(true)\n}\nx\n}\nplot(g(close))';
        expect(scan(draft(source))).toMatchObject({ ok: true, rows: [], failed: 1, heavy: 0 });
    });

    it('every try is reported, whatever stopped the scan', () => {
        const called = (n: number) => ({ id: 7, args: `[["n",${n}],["src","close"]]` });
        const body = (line: string) => ({ ...draft(CALLER + line, BIND), programs });
        const twice = 'filter(h(close, 3) > h(close, 4))';
        expect(scan(body(twice), { A: CHART_BARS, B: CHART_BARS }).sealedCalls).toEqual([
            called(3),
            called(4),
        ]);
        expect(scan(body('filter(h(close, 3) > h(close + 1, 4))'))).toEqual({
            ok: false,
            reason: 'ARGUMENT',
            sealedCalls: [called(3)],
        });
        const nine = Array.from({ length: 9 }, (_, i) => `h(close, ${i + 1})`).join(' + ');
        expect(scan(body(`filter(${nine} > 0)`))).toMatchObject({
            reason: 'CALLS',
            sealedCalls: Array.from({ length: 8 }, (_, i) => called(i + 1)),
        });
    });
});

describe('a body', () => {
    const good = () => frame({ ...HEAD, ...draft(TREND) }, { A: last(3), B: last(4) });
    const headed = (over: object) => frame({ ...HEAD, ...draft(TREND), ...over }, { A: last(3) });

    it('cut short, too long or lying about its length is refused', () => {
        expect(scanBytes(good())).not.toBeNull();
        const whole = good();
        for (const length of [0, 3, 4, 40, whole.length - 8, whole.length - 1])
            expect(scanBytes(whole.subarray(0, length)), String(length)).toBeNull();
        expect(scanBytes(Buffer.concat([whole, Buffer.alloc(8)]))).toBeNull();
        whole.writeUInt32LE(0xffffffff);
        expect(scanBytes(whole)).toBeNull();
    });

    it('with a count that lies is refused, without allocating it', () => {
        for (const count of [2, 5, -3, 3.5, 1e300, null, '"3"']) {
            const bytes = good();
            const text = bytes.toString('latin1').replace('"count":3', `"count":${count}`);
            const lying = Buffer.from(text, 'latin1');
            lying.writeUInt32LE(bytes.readUInt32LE() + lying.length - bytes.length);
            expect(scanBytes(lying), String(count)).toBeNull();
        }
    });

    it('of the wrong shape is refused', () => {
        const wrong = [
            { within: 0 },
            { within: 21 },
            { within: 1.5 },
            { within: undefined },
            { timeframe: '1H' },
            { timeframe: '3D' },
            { root: null },
            { root: {} },
            { params: [] },
            { programs: {} },
            { programs: [null] },
        ];
        expect(scanBytes(headed({}))).not.toBeNull();
        for (const over of wrong) expect(scanBytes(headed(over)), JSON.stringify(over)).toBeNull();
    });
});
