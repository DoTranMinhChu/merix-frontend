import {
    gridOf,
    LIMITS,
    rankCells,
    report,
    rulesFor,
    simulate,
    splitIndex,
    type Axis,
    type Cell,
    type Report,
    type Rules,
    type TestBar,
    type Trade,
} from '@merix/analysis';
import {
    aggregateBars,
    sessionDate,
    sessionTime,
    toDailyBars,
    type DailyBarsPayload,
    type DailyTimeframe,
} from '@merix/market';
import { toColumns } from '../../../src/terminal/formula/columns';
import { USER_LIMITS } from '../../../src/terminal/formula/engine';
import { counted, isObject, linker, open, refuse, type Counted, type Refusal } from './programs';
import type { RunBody } from './run';

export interface TestInput {
    /** `capital` bằng nghìn đồng, cùng đơn vị với giá trên biểu đồ. */
    readonly rules: Omit<Rules, 'lot' | 'settle' | 'grouped'>;
    /** `YYYY-MM-DD`: mua bán từ nến đầu tiên không sớm hơn ngày này; chỉ báo tính trên cả lịch sử. */
    readonly from: string;
    /** `null`: một lần kiểm thử với `params`. Có thì mỗi tổ hợp đè lên `params`. */
    readonly grid: readonly Axis[] | null;
}

export interface TestBody extends RunBody {
    readonly timeframe: DailyTimeframe;
    readonly bars: DailyBarsPayload;
    readonly test: TestInput;
}

export type TestResult =
    | { readonly kind: 'test'; readonly report: Report; readonly trades: readonly Trade[] }
    /** `split`: phiên đầu của phần kiểm lại. */
    | { readonly kind: 'sweep'; readonly split: string; readonly cells: readonly Cell[] };

export type TestRunReply = ({ readonly ok: true; readonly result: TestResult } | Refusal) & Counted;

/** Chỉ soi hình dạng; con số sai thì `testJob` từ chối. */
export const isTest = (test: unknown): test is TestInput =>
    isObject(test) &&
    isObject(test.rules) &&
    typeof test.from === 'string' &&
    Number.isFinite(sessionTime(test.from)) &&
    (test.grid === null || (Array.isArray(test.grid) && test.grid.every(isObject)));

/** Mua bán thử một chiến lược. Dãy tín hiệu không bao giờ rời hàm này. */
export const testJob = ({
    root,
    programs,
    params,
    timeframe,
    bars,
    test,
}: TestBody): TestRunReply =>
    counted((sealedCalls) => {
        const opened = open(root, linker(programs));
        if (!opened.ok) return opened;
        if (!opened.accepts(params)) return refuse('PARAMS');
        if (!opened.signals.includes('BUY')) return refuse('NOTHING');
        if (!opened.causal) return refuse('NOT_CAUSAL');

        let rules: Rules;
        try {
            rules = rulesFor(timeframe, test.rules);
        } catch {
            return refuse('PARAMS');
        }
        let cells: readonly Readonly<Record<string, number>>[] = [];
        if (test.grid !== null) {
            if (test.grid.length > LIMITS.axes) return refuse('PARAMS');
            const grid = gridOf(test.grid, LIMITS.serverCells);
            if ('problem' in grid)
                return refuse(
                    grid.problem === 'TOO_MANY_COMBINATIONS' ? 'TOO_MANY_COMBINATIONS' : 'PARAMS',
                );
            cells = grid.cells;
        }

        // `ohlcFilled`, `first` và `sessions` ở lại đây cho phần khớp lệnh; công thức chỉ thấy giá.
        const grouped: readonly TestBar[] = aggregateBars(toDailyBars(bars), timeframe);
        const columns = toColumns(grouped);
        const since = sessionTime(test.from);
        const found = grouped.findIndex((bar) => bar.time >= since);
        const from = found === -1 ? grouped.length : found;
        const last = grouped.length - 1;

        // Mọi tổ hợp chung một đồng hồ: tiến trình bị giết giữa chừng thì mất cả bảng lẫn số lượt gọi.
        const deadline = Date.now() + USER_LIMITS.milliseconds!;
        const trade = (
            given: RunBody['params'],
            ranges: readonly (readonly [number, number])[],
        ) => {
            const left = deadline - Date.now();
            if (left <= 0) return refuse('HEAVY');
            const ran = opened.run(given, columns, timeframe, sealedCalls, left);
            if (!ran.ok) return ran;
            const none = grouped.map(() => false);
            const { buy, sell } = ran.output;
            return ranges.map(([start, end]) => {
                const sim = simulate(grouped, buy ?? none, sell ?? none, rules, start, end);
                return {
                    report: report(sim, grouped, rules, timeframe, start, end),
                    trades: sim.trades,
                };
            });
        };

        if (test.grid === null) {
            const ran = trade(params, [[from, last]]);
            if ('ok' in ran) return ran;
            return { ok: true, result: { kind: 'test', ...ran[0]! } };
        }

        const split = splitIndex(from, last);
        const results = cells.map((cell): Cell => {
            const ran = trade({ ...params, ...cell }, [
                [from, split - 1],
                [split, last],
            ]);
            if ('ok' in ran) return { params: cell, train: null, check: null, failure: ran.reason };
            const [train, check] = ran;
            return { params: cell, train: train!.report, check: check!.report, failure: null };
        });
        const boundary = grouped[split];
        return {
            ok: true,
            result: {
                kind: 'sweep',
                split: boundary === undefined ? test.from : sessionDate(boundary.time),
                cells: rankCells(results),
            },
        };
    });
