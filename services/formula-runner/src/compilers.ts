import { Worker } from 'node:worker_threads';
import { TOO_COMPLEX, type CompileReply } from './compile';
import { createPool, LostError, type Pool } from './pool';

export const MAX_QUEUE = 8;

/**
 * Nhóm worker biên dịch. Quá giờ, sập, hết bộ nhớ hay `TOO_COMPLEX` thì worker bị thay và câu trả
 * lời là `TOO_COMPLEX`.
 *
 * `entry` gửi `'ready'` khi nạp xong, rồi trả đúng một `CompileReply` cho mỗi mã nguồn nhận được.
 */
export function createCompilers(
    size: number,
    timeoutMs: number,
    waitMs: number,
    entry: URL,
): Pool<string, CompileReply> {
    const pool = createPool<string, CompileReply>({
        label: 'worker',
        size,
        timeoutMs,
        waitMs,
        queue: MAX_QUEUE,
        start(events) {
            const worker = new Worker(entry, {
                // Khoá nội bộ nằm trong biến môi trường; mã chạy đầu vào của người lạ không cần thấy.
                env: {},
                // Chỉ chặn được nhiều đối tượng nhỏ. Một mảng hay một `Map` phình to làm chết cả
                // tiến trình (mã 134), còn `ArrayBuffer` không được tính. Bộ biên dịch không tới
                // được mức đó; công thức chạy trên nến thật thì có, nên nó chạy ở `children.ts`.
                resourceLimits: { maxOldGenerationSizeMb: 128 },
            });
            worker.on('message', (message: 'ready' | CompileReply) => {
                if (message === 'ready') return events.ready();
                events.reply(message, !message.ok && message.reason === 'TOO_COMPLEX');
            });
            // `throw null` là hợp lệ, nên `error` có thể không phải đối tượng. `exit` luôn tới sau.
            worker.on('error', (error: (Error & { code?: string }) | null) =>
                events.failed(error?.code ?? error?.name ?? 'unknown'),
            );
            worker.on('exit', () => events.exit());
            return {
                post: (source) => worker.postMessage(source),
                stop: () => worker.terminate(),
            };
        },
    });
    return {
        run: (source, signal) =>
            pool.run(source, signal).catch((error: unknown) => {
                if (error instanceof LostError) return TOO_COMPLEX;
                throw error;
            }),
        close: () => pool.close(),
    };
}
