// Phía trang của hộp cát: xếp hàng việc cho một worker và giết nó khi công thức chạy quá lâu.
// Chỉ import kiểu từ `engine.ts`: bộ biên dịch công thức nằm trong gói của worker, không ở trang.
import type { EngineReply, EngineRequest } from './engine';
import type { Failure } from './protocol';

/** Tính từ lúc gửi việc cho worker đã nạp xong; ngân sách trong worker (2 giây) thường dừng trước. */
const RUN_MS = 2_500;
const BOOT_MS = 10_000;
/** Đủ cho mọi chương trình đang mở; bản nháp thì mỗi lần gõ là một khoá mới, nên phải có trần. */
const MAX_TURNS = 100;

export interface ToWorker {
    readonly id: number;
    readonly request: EngineRequest;
}
/**
 * `'ready'` một lần khi nạp xong, rồi đúng một câu trả lời cho mỗi việc, kèm khoá những gói worker
 * còn giữ: chỉ worker biết nó đã bỏ gói nào cho vừa bộ nhớ.
 */
export type FromWorker =
    | 'ready'
    | { readonly id: number; readonly reply: EngineReply; readonly held: readonly string[] };

export interface FormulaHost {
    /**
     * Không bao giờ bị từ chối: mọi trục trặc là một `Failure`.
     *
     * Việc mới thay việc đang chờ cùng `slot`; việc bị thay trả `superseded` ngay.
     */
    call(request: EngineRequest, slot?: string): Promise<EngineReply>;
    /** Thử lại từ đầu một chương trình đã hỏng, dù nó làm chết worker hay không liên kết được. */
    forget(key: string): void;
    dispose(): void;
}

interface Job {
    readonly id: number;
    readonly request: EngineRequest;
    readonly slot: string | undefined;
    /** `id` của việc đầu tiên đứng ở chỗ này trong hàng; việc thay vào thừa hưởng. */
    readonly since: number;
    resolve(reply: EngineReply): void;
}

/** Vite chỉ gói worker khi thấy nguyên biểu thức này, nên nó phải nằm ở một chỗ. */
export const spawnFormulaWorker = () =>
    new Worker(new URL('./formula.worker.ts', import.meta.url), { type: 'module' });

export function createFormulaHost(spawn: () => Worker): FormulaHost {
    const queue: Job[] = [];
    /**
     * Chương trình đã làm chết worker, và lý do. Cố ý từ chối nó với mọi tham số tới khi người đọc bấm
     * thử lại: nếu tính theo từng bộ tham số thì kéo một tham số sẽ làm treo worker hết lần này tới lần
     * khác, và các công thức khác phải chờ.
     */
    const bad = new Map<string, Failure>();
    /** Các gói worker hiện tại đang giữ, theo câu trả lời gần nhất của nó. */
    let held: ReadonlySet<string> = new Set();
    /** Các gói phải gửi lại đủ dù worker nói còn giữ: bản nó giữ là bản hỏng. */
    const forgotten = new Set<string>();
    /** Lượt chạy gần nhất của mỗi chương trình, đếm bằng `ids`; cũ nhất trước. */
    const turns = new Map<string, number>();
    let worker: Worker | null = null;
    let ready = false;
    let job: Job | null = null;
    let debugKey: string | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    let ids = 0;

    const failure = (reason: Failure['reason']): Failure => ({
        ok: false,
        reason,
        diagnostics: [],
    });
    const keyOf = (request: EngineRequest) =>
        'bundle' in request ? request.bundle.key : request.kind === 'debugStep' ? debugKey : null;
    const blamed = (request: EngineRequest) => {
        const key = keyOf(request);
        return key === null ? undefined : bad.get(key);
    };
    // Các việc gỡ lỗi chung một lượt để giữ nguyên thứ tự của chúng.
    const groupOf = (request: EngineRequest) =>
        request.kind === 'run' || request.kind === 'describe' || request.kind === 'test'
            ? `program ${request.bundle.key}`
            : request.kind === 'check'
              ? 'check'
              : 'debug';
    /**
     * Lấy khỏi hàng việc của chương trình đã lâu chưa tới lượt nhất, để một công thức luôn chạy hết
     * giờ không chiếm phần của các công thức khác. Chưa chạy bao giờ thì tính từ lúc vào hàng: nếu
     * được ưu tiên hơn thì một bản nháp đang gõ, mỗi phím một khoá mới, sẽ luôn chen lên trước.
     */
    const take = (): Job => {
        const waited = ({ request, since }: Job) => turns.get(groupOf(request)) ?? since;
        const at = queue.reduce(
            (best, each, i) => (waited(each) < waited(queue[best]!) ? i : best),
            0,
        );
        return queue.splice(at, 1)[0]!;
    };
    /** Tính lượt lúc xong chứ không lúc bắt đầu: ai vào hàng trong lúc nó chạy thì được trước nó. */
    const finish = (): Job | null => {
        const done = job;
        job = null;
        if (done !== null) {
            const group = groupOf(done.request);
            turns.delete(group);
            turns.set(group, ++ids);
            if (turns.size > MAX_TURNS) turns.delete(turns.keys().next().value!);
        }
        return done;
    };

    const drop = () => {
        clearTimeout(timer);
        worker?.terminate();
        worker = null;
        ready = false;
        held = new Set();
        forgotten.clear();
        debugKey = null;
    };

    /** Worker chết khi đang chạy: việc đang chạy chịu trách nhiệm, hàng đợi sang worker mới. */
    const kill = (reason: Failure['reason']) => {
        const failed = finish();
        const reply = failure(reason);
        if (failed !== null) {
            const key = keyOf(failed.request);
            if (key !== null) bad.set(key, reply);
        }
        drop();
        failed?.resolve(reply);
        next();
    };

    /** Worker không nạp được: không phải lỗi của công thức nào, và thử lại ngay thì cũng vậy. */
    const refuse = () => {
        drop();
        for (const waiting of queue.splice(0)) waiting.resolve(failure('crashed'));
    };

    const start = () => {
        let mine: Worker;
        try {
            mine = spawn();
        } catch {
            return refuse();
        }
        worker = mine;
        timer = setTimeout(refuse, BOOT_MS);
        const died = () => {
            if (worker !== mine) return;
            if (ready) kill('crashed');
            else refuse();
        };
        mine.onerror = died;
        mine.onmessageerror = died;
        mine.onmessage = ({ data }: MessageEvent<FromWorker>) => {
            if (worker !== mine) return;
            if (data === 'ready') {
                clearTimeout(timer);
                ready = true;
                return next();
            }
            if (job === null || data.id !== job.id) return;
            // Engine đỡ được lỗi (thường là hết bộ nhớ) nhưng worker đã tới giới hạn: bỏ nó luôn.
            if ('reason' in data.reply && data.reply.reason === 'crashed') return kill('crashed');
            clearTimeout(timer);
            held = new Set(data.held);
            finish()?.resolve(data.reply);
            next();
        };
    };

    const post = (target: Worker, { id, request }: Job) => {
        if (request.kind === 'debugStop') debugKey = null;
        if (!('bundle' in request)) return target.postMessage({ id, request } satisfies ToWorker);
        const { bundle } = request;
        const known = held.has(bundle.key) && !forgotten.has(bundle.key);
        const slim = known ? { ...bundle, source: '', imports: [], library: [] } : bundle;
        const sent = { ...request, bundle: slim };
        const light =
            sent.kind === 'test' && held.has(sent.bars.key)
                ? { ...sent, bars: { ...sent.bars, rows: [] } }
                : sent;
        target.postMessage({ id, request: light } satisfies ToWorker);
        // Sau khi gửi: tham số không sao chép được thì gói cũng chưa tới worker.
        forgotten.delete(bundle.key);
        if (request.kind === 'debugStart') debugKey = bundle.key;
    };

    const next = () => {
        while (job === null && queue.length > 0) {
            const known = queue.findIndex(({ request }) => blamed(request) !== undefined);
            if (known >= 0) {
                const [failed] = queue.splice(known, 1);
                failed!.resolve(blamed(failed!.request)!);
                continue;
            }
            if (worker === null) return start();
            if (!ready) return;
            job = take();
            timer = setTimeout(kill, RUN_MS, 'timeout');
            try {
                post(worker, job);
            } catch {
                clearTimeout(timer);
                job.resolve(failure('crashed'));
                job = null;
            }
        }
    };

    return {
        call: (request, slot) =>
            new Promise((resolve) => {
                const at = queue.findIndex((each) => slot !== undefined && each.slot === slot);
                const old = queue[at];
                old?.resolve(failure('superseded'));
                const reply = disposed ? failure('crashed') : blamed(request);
                if (reply !== undefined) {
                    if (old) queue.splice(at, 1);
                    return resolve(reply);
                }
                const id = ++ids;
                const job = { id, request, slot, since: old?.since ?? id, resolve };
                if (old) queue[at] = job;
                else queue.push(job);
                next();
            }),
        forget(key) {
            bad.delete(key);
            if (worker !== null) forgotten.add(key);
        },
        dispose() {
            disposed = true;
            const running = job;
            job = null;
            running?.resolve(failure('crashed'));
            refuse();
        },
    };
}
