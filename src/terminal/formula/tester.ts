/**
 * Kiểm thử một chiến lược và dò tham số của nó. Công thức mở chạy trong worker của trình duyệt, công
 * thức có phần ẩn thì gửi máy chủ một yêu cầu. Nạp chậm: chỉ `import()` file này.
 *
 * Luôn dùng nến thường và cả lịch sử của mã, dù biểu đồ mới tải một phần, đang phát lại hay đang vẽ
 * kiểu nến biến đổi: cùng cài đặt thì cùng con số.
 */
import {
    gridOf,
    LIMITS,
    rankCells,
    rulesFor,
    splitIndex,
    type Axis,
    type Cell,
    type Report,
    type Rules,
    type TestBar,
    type Trade,
} from '@merix/analysis';
import { controlBounds, type Diagnostic, type InputDeclaration } from '@merix/formula';
import {
    aggregateBars,
    isDailyTimeframe,
    sessionDate,
    sessionTime,
    type DailyTimeframe,
} from '@merix/market';
import type { ToolsClient } from '../../tools/client';
import type { FormulaTarget, TestReply, TestRequest, TestRules } from '../../tools/types';
import { BASIS_CHANGED, dailyHistory, forgetDailyHistory } from '../data/merixBars';
import type { Failure, FailureReason, Params, TestJob, UserDefId, Workbench } from './protocol';
import { failureOf } from './remote';

export interface TesterInput {
    readonly defId: UserDefId;
    readonly params: Params;
    readonly symbol: string;
    readonly timeframe: DailyTimeframe;
    /** Mua bán trong ngần này năm cuối; `null` là cả lịch sử. Chỉ báo luôn tính trên cả lịch sử. */
    readonly years: 1 | 3 | 5 | 10 | null;
    readonly rules: TestRules;
}

export type TesterReason =
    | Exclude<FailureReason, 'replay' | 'chartType'>
    /** Không có `buy()`. */
    | 'noBuy'
    /** Đọc nến cuối (`lastValue`, `isLastBarOfSession`), tức là biết trước tương lai. */
    | 'notCausal'
    /** Chỉ `1D`, `1W`, `1M`. */
    | 'timeframe'
    /** Vốn, tỉ lệ vốn hay chi phí ngoài giới hạn. */
    | 'rules'
    /** Mã không có hay chưa có phiên nào. */
    | 'noBars'
    /** Máy chủ từ chối một tham số: sai tên, sai kiểu hay ngoài giới hạn. */
    | 'params'
    /** Công thức vừa đổi giữa chừng: chạy lại. */
    | 'changed'
    /** Phần ẩn đã thành mở từ lúc nạp công thức: tải lại trang là chạy được trong trình duyệt. */
    | 'nowOpen'
    | 'noAxes'
    | 'tooManyAxes'
    | 'axisRepeated'
    /** Công thức không có tham số số nào tên ấy. */
    | 'axisUnknown'
    | 'stepInvalid'
    /** Tham số nguyên mà giá trị đầu hay bước không nguyên. */
    | 'wholeSteps'
    /** Không giá trị nào của trục nằm trong giới hạn đã khai. */
    | 'outOfRange'
    | 'tooManyCombinations';

export interface TesterFailure {
    readonly ok: false;
    readonly reason: TesterReason;
    readonly diagnostics: readonly Diagnostic[];
    /** Tham số có lỗi. */
    readonly name?: string;
    /** Số tổ hợp, khi quá nhiều. */
    readonly total?: number;
    /** Số giây phải chờ. */
    readonly retryAfter?: number;
}

export interface TestResult {
    readonly ok: true;
    readonly report: Report;
    readonly trades: readonly Trade[];
    /** Nến đầu và phiên cuối của khoảng mua bán. */
    readonly from: string;
    readonly to: string;
    /** `POINT`: chỉ số, không mua bán được; mọi số tiền chỉ để tham khảo. */
    readonly unit: 'VND' | 'POINT';
}

export interface SweepResult {
    readonly ok: true;
    /** Đã xếp theo phần dò. `failure` của một ô là một `TesterReason`. */
    readonly cells: readonly Cell[];
    /** Nến đầu của phần kiểm lại. */
    readonly split: string;
    readonly from: string;
    readonly to: string;
    readonly unit: 'VND' | 'POINT';
    /** Số tổ hợp của lượt dò; nhiều hơn `cells` khi dừng sớm. */
    readonly total: number;
    /** Số giá trị bị bỏ vì nằm ngoài giới hạn đã khai của tham số. */
    readonly skipped: number;
    /**
     * Vì sao dừng sớm: người dùng bấm dừng, ba tổ hợp liền không chạy được, hay công thức vừa đổi.
     * `null` là chạy hết.
     */
    readonly ended: 'stopped' | 'broken' | 'changed' | null;
}

export interface SweepPlan {
    readonly ok: true;
    /** Các trục sau khi bỏ giá trị ngoài giới hạn. */
    readonly axes: readonly Axis[];
    readonly cells: readonly Readonly<Record<string, number>>[];
    readonly total: number;
    readonly skipped: number;
}

/** Ngần này tổ hợp liền không chạy được thì các tổ hợp sau gần như chắc chắn cũng vậy. */
const BROKEN_IN_A_ROW = 3;
/** Tổ hợp làm sập worker hay chạy quá giờ; lỗi khác là của cả công thức. */
const BROKEN: readonly FailureReason[] = ['timeout', 'budget', 'crashed'];

const GRID_PROBLEMS = {
    NO_AXES: 'noAxes',
    AXIS_REPEATED: 'axisRepeated',
    STEP_INVALID: 'stepInvalid',
    TOO_MANY_COMBINATIONS: 'tooManyCombinations',
} as const;
/** Mã lỗi riêng của kiểm thử ở máy chủ; mã khác thì `remote.ts` đã biết. */
const REFUSALS: Readonly<Record<string, TesterReason>> = {
    NOTHING_TO_TEST: 'noBuy',
    NOT_CAUSAL: 'notCausal',
    TOO_MANY_COMBINATIONS: 'tooManyCombinations',
    RUNS_IN_BROWSER: 'nowOpen',
    PARAMS_INVALID: 'params',
    IMPORT_REMOVED: 'removed',
    IMPORT_NOT_FOUND: 'missing',
};
/** Lý do một tổ hợp hỏng ở máy chủ, nói như ở trình duyệt. */
const CELL_FAILURES: Readonly<Record<string, TesterReason>> = {
    HEAVY: 'budget',
    SOURCE: 'compile',
    PARAMS: 'params',
    ARGUMENT: 'argument',
    CALLS: 'argument',
};

const refuse = (reason: TesterReason, more?: Partial<TesterFailure>): TesterFailure => ({
    ok: false,
    reason,
    diagnostics: [],
    ...more,
});
/** Hỏi `replay` ở đây nghĩa là đọc nến cuối; `chartType` không xảy ra vì luôn dùng nến thường. */
const named = ({ reason, diagnostics }: Failure): TesterFailure =>
    refuse(reason === 'replay' ? 'notCausal' : (reason as TesterReason), { diagnostics });

/** Bỏ các giá trị ngoài giới hạn mà không dựng chúng: người dùng có thể gõ một tỉ giá trị. */
function trimmed(axis: Axis, { min = -Infinity, max = Infinity }: { min?: number; max?: number }) {
    const { from, to } = axis;
    // Một giá trị thì bước không có nghĩa, ô bước có thể đang trống.
    const step = from === to ? 1 : axis.step;
    // Như `gridOf`: phần bù nhỏ giữ lại giá trị rơi đúng vào đầu mút.
    const slack = 1e-6;
    const all = Math.floor(Math.abs(to - from) / step + slack) + 1;
    const [near, far] = to >= from ? [min - from, max - from] : [from - max, from - min];
    const first = Math.max(0, Math.ceil(near / step - slack));
    const last = Math.min(all - 1, Math.floor(far / step + slack));
    const at = (index: number) => (to >= from ? from + index * step : from - index * step);
    const kept = Math.max(0, last - first + 1);
    return {
        kept,
        skipped: all - kept,
        axis: { ...axis, step, from: at(first), to: at(last) },
    };
}

/** Các tổ hợp của một lượt dò. Màn hình cũng gọi hàm này để đếm ngay khi người dùng gõ. */
export function planSweep(
    inputs: readonly InputDeclaration[],
    axes: readonly Axis[],
    limit: number,
): SweepPlan | TesterFailure {
    if (axes.length > LIMITS.axes) return refuse('tooManyAxes');
    // Trần 0: trục nào cũng dùng được thì chỉ còn lỗi "quá nhiều".
    const checked = gridOf(axes, 0);
    if ('problem' in checked && checked.problem !== 'TOO_MANY_COMBINATIONS')
        return refuse(GRID_PROBLEMS[checked.problem]);

    const kept: Axis[] = [];
    let total = 1;
    let skipped = 0;
    for (const axis of axes) {
        const { name, from, to, step } = axis;
        const input = inputs.find((each) => each.name === name);
        const kind = input?.type.kind;
        if (input === undefined || (kind !== 'int' && kind !== 'number'))
            return refuse('axisUnknown', { name });
        if (kind === 'int' && !(Number.isInteger(from) && (from === to || Number.isInteger(step))))
            return refuse('wholeSteps', { name });
        const part = trimmed(axis, controlBounds(input));
        if (part.kept === 0) return refuse('outOfRange', { name });
        kept.push(part.axis);
        total *= part.kept;
        skipped += part.skipped;
    }
    const grid = gridOf(kept, limit);
    if ('problem' in grid) return refuse(GRID_PROBLEMS[grid.problem], { total });
    return { ok: true, axes: kept, cells: grid.cells, total, skipped };
}

/** Nến cuối lùi `years` năm. Tính từ dữ liệu, không từ hôm nay: cùng dữ liệu thì cùng khoảng. */
function startOf(last: number, years: number): number {
    const [year, month, day] = sessionDate(last).split('-').map(Number) as [number, number, number];
    // 29/02 của năm không nhuận thành 01/03.
    const date = new Date(Date.UTC(year - years, month - 1, day));
    return sessionTime(date.toISOString().slice(0, 10));
}

const ABORTED = Symbol('aborted');
/** Như `work`, nhưng bấm dừng thì thôi chờ ngay. */
function orAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T | typeof ABORTED> {
    if (signal.aborted) return Promise.resolve(ABORTED);
    return new Promise((resolve, reject) => {
        const stop = () => resolve(ABORTED);
        signal.addEventListener('abort', stop, { once: true });
        void work.then(resolve, reject).finally(() => signal.removeEventListener('abort', stop));
    });
}

interface Formula {
    readonly ok: true;
    readonly target: FormulaTarget;
    readonly hidden: boolean;
    readonly inputs: readonly InputDeclaration[];
    /** Đổi khi công thức đổi. */
    readonly rev: number;
    readonly rules: Rules;
}

interface Prices {
    readonly ok: true;
    readonly rows: readonly TestBar[];
    readonly start: number;
    readonly unit: 'VND' | 'POINT';
    readonly from: string;
    readonly to: string;
    readonly window: TestRequest['window'];
    /** Bỏ nến đã nạp, để lần sau nạp lại. */
    forget(): void;
}

/** Chung cho mọi tester: hai bảng cùng một worker không được trùng khoá nến. */
let barKeys = 0;

export function createTester({ host, tools }: { host: Workbench; tools: ToolsClient }) {
    /** Mọi thứ từ chối được mà chưa cần nến. */
    async function open({
        defId,
        timeframe,
        rules,
    }: TesterInput): Promise<Formula | TesterFailure> {
        if (!isDailyTimeframe(timeframe)) return refuse('timeframe');
        let local: Rules;
        try {
            local = rulesFor(timeframe, { ...rules, capital: rules.capital / 1_000 });
        } catch {
            return refuse('rules');
        }
        const where = await host.serverTarget(defId);
        if ('ok' in where) return named(where);
        const info = host.info(defId);
        if (info.state !== 'ready') return refuse('missing');
        if (!info.signals.includes('BUY')) return refuse('noBuy');
        return { ok: true, ...where, inputs: info.inputs, rev: info.rev, rules: local };
    }

    async function load(
        { symbol, timeframe, years }: TesterInput,
        signal?: AbortSignal,
    ): Promise<Prices | TesterFailure> {
        const history = dailyHistory(symbol);
        try {
            await history.ensure(Infinity, Infinity, signal);
        } catch (error) {
            if (signal?.aborted) return refuse('superseded');
            const { code } = error as { code?: string };
            if (code === BASIS_CHANGED) return refuse('barsChanged');
            return refuse(code === 'NOT_FOUND' ? 'noBars' : 'offline');
        }
        const daily = history.bars();
        const [first, last] = [daily[0], daily.at(-1)];
        if (first === undefined || last === undefined) return refuse('noBars');
        const rows: readonly TestBar[] = aggregateBars(daily, timeframe);
        const since = years === null ? -Infinity : startOf(rows.at(-1)!.time, years);
        // Không muộn hơn mốc: thiếu một ngày là `report` không quy ra năm được. Lịch sử ngắn hơn thì
        // từ nến đầu.
        const start = Math.max(
            0,
            rows.findLastIndex((bar) => bar.time <= since),
        );
        const to = sessionDate(last.time);
        return {
            ok: true,
            rows,
            start,
            unit: history.unit ?? 'VND',
            from: sessionDate(rows[start]!.time),
            to,
            window: {
                symbol,
                timeframe,
                from: sessionDate(first.time),
                to,
                priceBasis: history.priceBasis,
            },
            forget: () => forgetDailyHistory(history),
        };
    }

    /** Điểm của chỉ số không tính bằng nghìn đồng: chia 1.000 thì vốn không đủ một lô nào. */
    const inUnit = <R extends { readonly capital: number }>(rules: R, { unit }: Prices): R =>
        unit === 'POINT' ? { ...rules, capital: rules.capital * 1_000 } : rules;

    async function askServer<K extends TestReply['kind']>(
        kind: K,
        input: TesterInput,
        { target }: Formula,
        prices: Prices,
        grid: readonly Axis[] | null,
    ): Promise<
        { readonly ok: true; readonly data: Extract<TestReply, { kind: K }> } | TesterFailure
    > {
        const { window, from } = prices;
        const { params } = input;
        const rules = inUnit(input.rules, prices);
        const res = await tools.runTest(target, { window, params, rules, from, grid });
        if (res.ok)
            return res.data.kind === kind
                ? { ok: true, data: res.data as Extract<TestReply, { kind: K }> }
                : refuse('crashed');
        const { code, retryAfter } = res;
        const out = code in REFUSALS ? refuse(REFUSALS[code]!) : named(failureOf(res, target));
        if (out.reason === 'barsChanged') prices.forget();
        return retryAfter === undefined ? out : { ...out, retryAfter };
    }

    const jobOf = (
        { params, timeframe }: TesterInput,
        { rules }: Formula,
        prices: Prices,
        ranges: TestJob['ranges'],
        trades: boolean,
    ): TestJob => ({
        params,
        bars: { key: String(++barKeys), rows: prices.rows },
        rules: inUnit(rules, prices),
        timeframe,
        ranges,
        trades,
    });

    /** Mở công thức rồi làm `work`. `changed`: từ lúc mở tới giờ nó đã bị sửa. */
    async function withFormula<T>(
        input: TesterInput,
        work: (formula: Formula, changed: () => boolean) => Promise<T>,
        signal?: AbortSignal,
    ): Promise<T | TesterFailure> {
        const opening = open(input);
        const formula = await (signal ? orAborted(opening, signal) : opening);
        if (formula === ABORTED) return refuse('superseded');
        if (!formula.ok) return formula;
        const { defId } = input;
        // Đọc lại `info` ngay khi được báo thì công thức không bị thả khi nó không nằm trên biểu đồ nào.
        const off = host.onChange((id) => void (id === defId && host.info(id)));
        try {
            return await work(formula, () => host.info(defId).rev !== formula.rev);
        } finally {
            off();
        }
    }

    const test = (input: TesterInput): Promise<TestResult | TesterFailure> =>
        withFormula(input, (formula, changed) => testOnce(input, formula, changed));

    async function testOnce(
        input: TesterInput,
        formula: Formula,
        changed: () => boolean,
    ): Promise<TestResult | TesterFailure> {
        const prices = await load(input);
        if (!prices.ok) return prices;
        if (changed()) return refuse('changed');
        const { from, to, unit, rows, start } = prices;
        const about = { ok: true, from, to, unit } as const;
        if (formula.hidden) {
            const reply = await askServer('test', input, formula, prices, null);
            if (changed()) return refuse('changed');
            if (!reply.ok) return reply;
            const { report, trades } = reply.data;
            return { ...about, report, trades };
        }
        const job = jobOf(input, formula, prices, [[start, rows.length - 1]], true);
        const parts = await host.testRun(input.defId, job);
        if (changed()) return refuse('changed');
        return 'reason' in parts ? named(parts) : { ...about, ...parts[0]! };
    }

    const sweep = (
        input: TesterInput,
        axes: readonly Axis[],
        onProgress: (done: number, total: number) => void,
        signal: AbortSignal,
    ): Promise<SweepResult | TesterFailure> =>
        withFormula(
            input,
            async (formula, changed) => {
                const limit = formula.hidden ? LIMITS.serverCells : LIMITS.browserCells;
                const plan = planSweep(formula.inputs, axes, limit);
                return plan.ok ? run(input, formula, plan, onProgress, signal, changed) : plan;
            },
            signal,
        );

    async function run(
        input: TesterInput,
        formula: Formula,
        { axes, cells, total, skipped }: SweepPlan,
        onProgress: (done: number, total: number) => void,
        signal: AbortSignal,
        changed: () => boolean,
    ): Promise<SweepResult | TesterFailure> {
        const prices = await load(input, signal);
        if (!prices.ok) return prices;
        if (changed()) return refuse('changed');
        const { from, to, unit, rows, start } = prices;
        const about = { ok: true, from, to, unit, total, skipped } as const;
        onProgress(0, total);

        if (formula.hidden) {
            const asked = askServer('sweep', input, formula, prices, axes);
            const reply = await orAborted(asked, signal);
            if (reply === ABORTED) return refuse('superseded');
            if (!reply.ok) return changed() ? refuse('changed') : reply;
            onProgress(total, total);
            const done = reply.data.cells.map((cell) =>
                cell.failure === null
                    ? cell
                    : { ...cell, failure: CELL_FAILURES[cell.failure] ?? 'crashed' },
            );
            return {
                ...about,
                split: reply.data.split,
                cells: done,
                ended: changed() ? 'changed' : null,
            };
        }

        const last = rows.length - 1;
        const split = splitIndex(start, last);
        const parts = [
            [start, split - 1],
            [split, last],
        ] as const;
        const job = jobOf(input, formula, prices, parts, false);
        const done: Cell[] = [];
        let broken = 0;
        let ended: SweepResult['ended'] = null;
        for (const cell of cells) {
            const params = { ...input.params, ...cell };
            const reply = await orAborted(host.testRun(input.defId, { ...job, params }), signal);
            if (reply === ABORTED) {
                ended = 'stopped';
                break;
            }
            if (changed()) {
                ended = 'changed';
                break;
            }
            if ('reason' in reply) {
                if (!BROKEN.includes(reply.reason)) return named(reply);
                done.push({ params: cell, train: null, check: null, failure: reply.reason });
                broken += 1;
            } else {
                const [train, check] = reply.map((part) => part.report);
                done.push({ params: cell, train: train!, check: check!, failure: null });
                broken = 0;
            }
            onProgress(done.length, total);
            if (done.length === total) break;
            if (broken === BROKEN_IN_A_ROW) ended = 'broken';
            else if (signal.aborted) ended = 'stopped';
            if (ended !== null) break;
        }
        return {
            ...about,
            split: sessionDate(rows[Math.min(split, last)]!.time),
            cells: rankCells(done),
            ended,
        };
    }

    return { test, sweep };
}
