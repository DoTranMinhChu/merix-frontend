import { Worker } from 'node:worker_threads';
import { TOO_COMPLEX, type CompileReply } from './compile';

export const MAX_QUEUE = 8;
/** Nạp xong một worker mất dưới một giây; quá đây là hỏng, không phải chậm. */
const BOOT_MS = 10_000;
const RETRY_BOOT_MS = 1_000;

/** Lỗi của dịch vụ, không phải của công thức: người gọi nên thử lại. */
export class BusyError extends Error {
    override name = 'BusyError';
    constructor() {
        super('BUSY');
    }
}

interface Job {
    readonly source: string;
    resolve(reply: CompileReply): void;
    reject(error: Error): void;
}

export interface Pool {
    run(source: string): Promise<CompileReply>;
    /** Dừng mọi worker; việc đang chờ bị từ chối. */
    close(): Promise<void>;
}

/**
 * `size` worker, mỗi worker một việc. Worker quá `timeoutMs`, sập, hết bộ nhớ hay trả
 * `TOO_COMPLEX` thì bị bỏ, và worker mới làm tiếp hàng đợi.
 *
 * `entry` gửi `'ready'` khi nạp xong, rồi trả đúng một `CompileReply` cho mỗi mã nguồn nhận được.
 */
export function createPool(size: number, timeoutMs: number, entry: URL): Pool {
    const queue: Job[] = [];
    const workers = new Set<Worker>();
    const idle = new Set<(job: Job) => void>();
    let closed = false;
    let retry: NodeJS.Timeout | undefined;

    const refuseQueue = () => {
        for (const job of queue.splice(0)) job.reject(new BusyError());
    };

    const assign = () => {
        for (const take of idle) {
            const job = queue.shift();
            if (job === undefined) return;
            idle.delete(take);
            take(job);
        }
    };

    const spawn = () => {
        const worker = new Worker(entry, {
            // Khoá nội bộ nằm trong biến môi trường; mã chạy đầu vào của người lạ không cần thấy.
            env: {},
            resourceLimits: { maxOldGenerationSizeMb: 128 },
        });
        workers.add(worker);
        let job: Job | null = null;
        let ready = false;

        const stop = (kind: string) => {
            console.log(JSON.stringify({ worker: kind }));
            settle(TOO_COMPLEX);
            void worker.terminate();
        };
        let timer = setTimeout(stop, BOOT_MS, 'BOOT_TIMEOUT');
        const settle = (reply: CompileReply) => {
            clearTimeout(timer);
            job?.resolve(reply);
            job = null;
        };
        const take = (next: Job) => {
            job = next;
            timer = setTimeout(stop, timeoutMs, 'TIMEOUT');
            worker.postMessage(next.source);
        };

        worker.on('message', (message: 'ready' | CompileReply) => {
            if (message === 'ready') {
                ready = true;
                clearTimeout(timer);
            } else {
                // Trả lời tới sau khi đã hết giờ: worker này đang bị dừng.
                if (job === null) return;
                settle(message);
                if (!message.ok && message.reason === 'TOO_COMPLEX') return void worker.terminate();
            }
            idle.add(take);
            assign();
        });
        // Chỉ ghi loại lỗi: thông báo có thể nhắc lại mã nguồn. `exit` luôn tới sau.
        worker.on('error', (error: Error & { code?: string }) =>
            console.log(JSON.stringify({ worker: error.code ?? error.name })),
        );
        worker.on('exit', () => {
            workers.delete(worker);
            idle.delete(take);
            settle(TOO_COMPLEX);
            if (closed) return;
            if (ready) return spawn();
            // Chưa nạp xong đã chết: lỗi của dịch vụ. Trả lời người đang chờ, đừng quay vòng nóng.
            refuseQueue();
            retry = setTimeout(spawn, RETRY_BOOT_MS);
        });
    };
    for (let count = 0; count < size; count += 1) spawn();

    return {
        run: (source) =>
            new Promise((resolve, reject) => {
                if (closed || queue.length >= MAX_QUEUE) return reject(new BusyError());
                queue.push({ source, resolve, reject });
                assign();
            }),
        async close() {
            closed = true;
            clearTimeout(retry);
            refuseQueue();
            await Promise.all([...workers].map((worker) => worker.terminate()));
        },
    };
}
