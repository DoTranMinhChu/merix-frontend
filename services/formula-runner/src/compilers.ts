import { createChildren } from './children';
import { TOO_COMPLEX, type CompileReply } from './compile';
import { LostError, type Pool } from './pool';

export const MAX_QUEUE = 8;

/** Quá giờ, sập hay hết bộ nhớ thì tiến trình bị thay và câu trả lời là `TOO_COMPLEX`. */
export function createCompilers(
    size: number,
    timeoutMs: number,
    waitMs: number,
    entry: URL,
): Pool<string, CompileReply> {
    const pool = createChildren({
        entry,
        size,
        timeoutMs,
        waitMs,
        queue: MAX_QUEUE,
        heapMb: 128,
        rssMb: 320,
    });
    return {
        run: (source, signal) =>
            pool.run('compile', source, signal).then(
                (reply) => reply as CompileReply,
                (error: unknown) => {
                    if (error instanceof LostError) return TOO_COMPLEX;
                    throw error;
                },
            ),
        close: () => pool.close(),
    };
}
