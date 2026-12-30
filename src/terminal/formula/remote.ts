/**
 * Nhờ máy chủ tính những công thức mà trình duyệt không được giữ mã: bản ẩn, và công thức có gọi bản
 * ẩn. Chỉ gửi đi khoảng nến đang vẽ; máy chủ tự đọc nến và trả các đường.
 * Nằm trong gói nạp chậm của `userHost.ts`.
 */
import type { Bar } from '@merix/chart';
import { DIAGNOSTIC_CODES, positionAt, type Diagnostic } from '@merix/formula';
import { sessionDate } from '@merix/market';
import type * as library from '../../library/client';
import type { LibResult } from '../../library/client';
import type { RunInput, RunResult } from '../../library/types';
import type { BarsRef, Failure, FailureReason, Params, Ran, SafeOutput } from './protocol';

export type RemoteTarget = { readonly versionId: number } | { readonly source: string };

export interface Remote {
    /** Có những đường nào, không có số nào. `slot` như ở `run`. */
    outline(
        target: RemoteTarget,
        slot?: string,
    ): Promise<{ readonly ok: true; readonly sample: SafeOutput } | Failure>;
    /** Lần gọi mới thay lần đang chờ cùng `slot`; lần đã gửi đi thì vẫn có kết quả. */
    run(
        target: RemoteTarget,
        params: Params,
        bars: readonly Bar[],
        ref: BarsRef | null,
        slot?: string,
    ): Promise<Ran | Failure>;
    dispose(): void;
}

/** Bằng mức backend cho mỗi người (`RUNS_AT_ONCE` trong `limits.rs`); quá thì nó từ chối. */
const AT_ONCE = 2;
const KEPT_RESULTS = 32;
const MAX_RETRIES = 2;
const RETRY_MS = 1_000;
/** Bị từ chối sau từng này là đã chạy tới hạn giờ: chạy lại cũng thế mà tốn thêm số lần chạy. */
const SLOW_MS = 2_000;
/** Giữ phím mũi tên trong ô số là một giá trị mới mỗi 33 ms: chờ giá trị sau rồi mới gửi. */
const SETTLE_MS = 300;
/** Từ chối vì đang có hai lần chạy thì `Retry-After` là 1; dài hơn là đã quá số lần trong phút. */
const SHORT_WAIT_SECONDS = 2;
/** Proxy bỏ cuộc sau 6 giây, và một request có thể gửi lại một lần khi phiên vừa hết hạn. */
const STALLED_MS = 15_000;

const REASONS: Readonly<Record<string, FailureReason>> = {
    NETWORK: 'offline',
    RATE_LIMITED: 'limited',
    PARAMS_LIMIT: 'paramsLimit',
    ACCOUNT_MISMATCH: 'accountChanged',
    INDICATOR_REMOVED: 'removed',
    INDICATOR_NOT_FOUND: 'missing',
    RUN_TOO_HEAVY: 'budget',
    BARS_CHANGED: 'barsChanged',
    SOURCE_INVALID: 'compile',
    PROTECTED_ARGUMENT: 'argument',
    PROTECTED_CALLS: 'argument',
    EXTEND_PROTECTED: 'argument',
};

type Refusal = Extract<LibResult<never>, { ok: false }>;
type Reply = { readonly ok: true; readonly data: RunResult } | Failure;
interface Waiter {
    readonly slot: string | undefined;
    resolve(reply: Reply): void;
}
interface Job {
    readonly key: string;
    readonly target: RemoteTarget;
    readonly input: RunInput;
    readonly waiters: Set<Waiter>;
    readonly stop: AbortController;
    /** Đang chờ xem cùng chỗ ấy có giá trị mới hơn không. */
    held: boolean;
}

const failure = (reason: FailureReason, diagnostics: readonly Diagnostic[] = []): Failure => ({
    ok: false,
    reason,
    diagnostics,
});

/** Máy chủ bận trong chốc lát: thử lại sau một giây là có thể được. */
const busy = ({ status, retryAfter }: Refusal) =>
    status >= 500 || (status === 429 && (retryAfter ?? Infinity) <= SHORT_WAIT_SECONDS);

/** Chỗ gọi sai trong mã của chính người gọi, để trình soạn gạch chân đúng từ đó. */
function argumentError(source: string, { code, position }: Refusal): Diagnostic[] {
    if (!position) return [];
    const lineStart = source
        .split('\n', position.line - 1)
        .reduce((sum, line) => sum + line.length + 1, 0);
    const start = lineStart + position.column - 1;
    const word = /^[\w.]+/.exec(source.slice(start))?.[0].length ?? 1;
    const { protectedCalls, protectedArgument } = DIAGNOSTIC_CODES;
    return [
        {
            code: code === 'PROTECTED_CALLS' ? protectedCalls : protectedArgument,
            severity: 'error',
            message: 'A hidden indicator is called in a way that is not allowed.',
            start: positionAt(source, start),
            end: positionAt(source, start + word),
        },
    ];
}

export function failureOf(refusal: Refusal, target: RemoteTarget): Failure {
    if (busy(refusal)) return failure('busy');
    const reason =
        REASONS[refusal.code] ?? (refusal.status === 401 ? ('signIn' as const) : 'crashed');
    if (reason !== 'argument') return failure(reason);
    return {
        ...failure(reason, 'source' in target ? argumentError(target.source, refusal) : []),
        code: refusal.code as NonNullable<Failure['code']>,
    };
}

/**
 * Kết quả của `count` nến đầu: mọi thứ dài theo nến bị cắt.
 * shortcut: máy chủ chỉ trả 2.000 dấu mới nhất của mỗi hình, nên công thức nhiều dấu hơn thì phát lại
 * ở đoạn đầu thiếu dấu; cần thì hỏi máy chủ riêng khoảng ấy.
 */
function firstBars(output: SafeOutput, count: number): SafeOutput {
    const cut = <T>(list: readonly T[]) => list.slice(0, count);
    return {
        ...output,
        plots: output.plots.map((plot) => ({
            ...plot,
            values: cut(plot.values),
            colors: plot.colors && cut(plot.colors),
        })),
        fills: output.fills.map((fill) => ({
            ...fill,
            lower: cut(fill.lower),
            upper: cut(fill.upper),
        })),
        shapes: output.shapes.map((shape) => ({
            ...shape,
            points: shape.points.filter(({ index }) => index < count),
        })),
        columns: output.columns.map((column) => ({ ...column, values: cut(column.values) })),
        filter: output.filter && cut(output.filter),
        buy: output.buy && cut(output.buy),
        sell: output.sell && cut(output.sell),
    };
}

export function createRemote(api: Pick<typeof library, 'runVersion' | 'runDraft'>): Remote {
    const queue: Job[] = [];
    const running = new Map<string, Job>();
    /** Kết quả gần nhất theo yêu cầu; cũ nhất trước. */
    const kept = new Map<string, RunResult>();
    /** Tham số của lần gọi gần nhất ở mỗi `slot`. */
    const latest = new Map<string, string>();
    let disposed = false;

    const keyOf = (target: RemoteTarget, input: RunInput) => JSON.stringify([target, input]);
    const keep = (key: string, result: RunResult) => {
        kept.delete(key);
        kept.set(key, result);
        if (kept.size > KEPT_RESULTS) kept.delete(kept.keys().next().value!);
    };

    async function send({ target, input, stop }: Job): Promise<LibResult<RunResult>> {
        const { signal } = stop;
        for (let retries = 0; ; retries += 1) {
            const began = Date.now();
            const timer = setTimeout(() => stop.abort(), STALLED_MS);
            const res = await (
                'source' in target
                    ? api.runDraft({ ...input, source: target.source }, signal)
                    : api.runVersion(target.versionId, input, signal)
            ).finally(() => clearTimeout(timer));
            const slow = Date.now() - began > SLOW_MS;
            if (res.ok || !busy(res) || slow || retries === MAX_RETRIES) return res;
            await new Promise((done) => setTimeout(done, RETRY_MS));
            if (signal.aborted) return res;
        }
    }

    async function work(job: Job): Promise<void> {
        const reply = await send(job).then(
            (res): Reply => (res.ok ? res : failureOf(res, job.target)),
            () => failure('crashed'),
        );
        running.delete(job.key);
        if (reply.ok) keep(job.key, reply.data);
        for (const { resolve } of job.waiters) resolve(reply);
        next();
    }

    function next(): void {
        while (running.size < AT_ONCE) {
            const at = queue.findIndex((each) => !each.held);
            if (at < 0) return;
            const job = queue.splice(at, 1)[0]!;
            running.set(job.key, job);
            void work(job);
        }
    }

    /** Kéo một tham số là hàng chục bộ tham số: chỉ bộ cuối được gửi, kẻo hết hạn mức trong ngày. */
    function replaceWaiting(slot: string): void {
        for (const job of [...queue]) {
            for (const waiter of job.waiters) {
                if (waiter.slot !== slot) continue;
                job.waiters.delete(waiter);
                waiter.resolve(failure('superseded'));
            }
            if (job.waiters.size === 0) queue.splice(queue.indexOf(job), 1);
        }
    }

    const ask = (target: RemoteTarget, input: RunInput, slot: string | undefined) =>
        new Promise<Reply>((resolve) => {
            if (disposed) return resolve(failure('crashed'));
            let held = false;
            if (slot !== undefined) {
                replaceWaiting(slot);
                const params = JSON.stringify(input.params);
                held = (latest.get(slot) ?? params) !== params;
                latest.set(slot, params);
            }
            const key = keyOf(target, input);
            const known = kept.get(key);
            if (known !== undefined) {
                keep(key, known);
                return resolve({ ok: true, data: known });
            }
            let job = running.get(key) ?? queue.find((each) => each.key === key);
            if (job === undefined) {
                const stop = new AbortController();
                const fresh: Job = { key, target, input, waiters: new Set(), stop, held };
                if (held)
                    setTimeout(() => {
                        fresh.held = false;
                        next();
                    }, SETTLE_MS);
                queue.push(fresh);
                job = fresh;
            }
            if (!held) job.held = false;
            job.waiters.add({ slot, resolve });
            next();
        });

    async function run(
        target: RemoteTarget,
        params: Params,
        bars: readonly Bar[],
        ref: BarsRef | null,
        slot?: string,
    ): Promise<Ran | Failure> {
        const [first, last] = [bars[0], bars.at(-1)];
        if (ref === null || first === undefined) return failure('unsupported');
        const { symbol, timeframe, lastSession, priceBasis, plain } = ref;
        if (!plain) return failure('chartType');
        const window = {
            symbol,
            timeframe,
            from: sessionDate(first.time),
            to: lastSession,
            priceBasis,
        };
        const input = { window, params };
        const reply = await ask(target, input, slot);
        if (!reply.ok) return reply;
        const { times, causal, output } = reply.data;
        const count = bars.length;
        if (times[0] !== first.time || times[count - 1] !== last!.time) {
            // Bỏ đi, kẻo tải lại nến xong vẫn gặp đúng câu trả lời lệch này.
            kept.delete(keyOf(target, input));
            return failure('barsChanged');
        }
        // Phát lại: nến đang vẽ là phần đầu của khoảng đã hỏi, nên phần đầu của kết quả là đủ.
        if (count < times.length && !causal) return failure('replay');
        const shown = count < times.length ? firstBars(output, count) : output;
        return { ok: true, output: shown, elapsedMs: 0 };
    }

    return {
        async outline(target, slot) {
            const reply = await ask(target, { window: null, params: {} }, slot);
            return reply.ok ? { ok: true, sample: reply.data.output } : reply;
        },
        // Câu trả lời sai dạng thì không để chỉ báo "đang tải" mãi.
        run: (...args) => run(...args).catch(() => failure('crashed')),
        dispose() {
            disposed = true;
            for (const { stop, waiters } of [...running.values(), ...queue]) {
                stop.abort();
                for (const { resolve } of waiters) resolve(failure('crashed'));
            }
            queue.length = 0;
            kept.clear();
        },
    };
}
