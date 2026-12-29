// Phía trang của hộp cát: xếp hàng việc cho một worker và giết nó khi công thức chạy quá lâu.
// Chỉ import kiểu từ `engine.ts`: bộ biên dịch công thức nằm trong gói của worker, không ở trang.
import type { EngineReply, EngineRequest } from './engine';
import type { Failure } from './protocol';
import { remember } from './recent';

/** Tính từ lúc gửi việc cho worker đã nạp xong; ngân sách trong worker (2 giây) thường dừng trước. */
const RUN_MS = 2_500;
const BOOT_MS = 10_000;

export interface ToWorker {
    readonly id: number;
    readonly request: EngineRequest;
}
/** `'ready'` một lần khi nạp xong, rồi đúng một câu trả lời cho mỗi việc. */
export type FromWorker = 'ready' | { readonly id: number; readonly reply: EngineReply };

export interface FormulaHost {
    /** Không bao giờ bị từ chối: mọi trục trặc là một `Failure`. */
    call(request: EngineRequest): Promise<EngineReply>;
    /** Cho chương trình đã làm chết worker được chạy lại. */
    forget(key: string): void;
    dispose(): void;
}

interface Job {
    readonly id: number;
    readonly request: EngineRequest;
    resolve(reply: EngineReply): void;
}

/** Vite chỉ gói worker khi thấy nguyên biểu thức này, nên nó phải nằm ở một chỗ. */
export const spawnFormulaWorker = () =>
    new Worker(new URL('./formula.worker.ts', import.meta.url), { type: 'module' });

export function createFormulaHost(spawn: () => Worker): FormulaHost {
    const queue: Job[] = [];
    /** Chương trình đã làm chết worker, và lý do. */
    const bad = new Map<string, Failure>();
    /** Các gói worker hiện tại đang giữ. */
    const sent = new Map<string, true>();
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

    const drop = () => {
        clearTimeout(timer);
        worker?.terminate();
        worker = null;
        ready = false;
        sent.clear();
        debugKey = null;
    };

    /** Worker chết khi đang chạy: việc đang chạy chịu trách nhiệm, hàng đợi sang worker mới. */
    const kill = (reason: Failure['reason']) => {
        const failed = job;
        const reply = failure(reason);
        if (failed !== null) {
            const key = keyOf(failed.request);
            if (key !== null) bad.set(key, reply);
        }
        job = null;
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
            const { resolve } = job;
            job = null;
            resolve(data.reply);
            next();
        };
    };

    const post = (target: Worker, { id, request }: Job) => {
        if (!('bundle' in request)) return target.postMessage({ id, request } satisfies ToWorker);
        const { bundle } = request;
        const known = sent.has(bundle.key);
        const slim = known ? { ...bundle, source: '', imports: [], library: [] } : bundle;
        target.postMessage({ id, request: { ...request, bundle: slim } } satisfies ToWorker);
        // Sau khi gửi: tham số không sao chép được thì gói cũng chưa tới worker.
        remember(sent, bundle.key, true);
        if (request.kind === 'debugStart') debugKey = bundle.key;
    };

    const next = () => {
        while (job === null && queue.length > 0) {
            const reply = blamed(queue[0]!.request);
            if (reply !== undefined) {
                queue.shift()!.resolve(reply);
                continue;
            }
            if (worker === null) return start();
            if (!ready) return;
            job = queue.shift()!;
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
        call: (request) =>
            new Promise((resolve) => {
                const reply = disposed ? failure('crashed') : blamed(request);
                if (reply !== undefined) return resolve(reply);
                queue.push({ id: ++ids, request, resolve });
                next();
            }),
        forget: (key) => void bad.delete(key),
        dispose() {
            disposed = true;
            const running = job;
            job = null;
            running?.resolve(failure('crashed'));
            refuse();
        },
    };
}
