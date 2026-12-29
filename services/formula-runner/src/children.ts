import { fork } from 'node:child_process';
import { createPool, type PoolOptions } from './pool';

export interface ChildOptions extends Pick<
    PoolOptions<unknown, unknown>,
    'size' | 'timeoutMs' | 'queue' | 'waitMs'
> {
    /** File gọi `serve` của `serve.ts`. */
    readonly entry: URL;
    /** Trần heap của V8. */
    readonly heapMb: number;
    /** Trần bộ nhớ của cả tiến trình: dãy số của công thức nằm ngoài heap của V8. */
    readonly rssMb: number;
}

export interface ChildPool {
    /**
     * Gửi `payload` cho việc `name` của `entry`; cả hai chiều chép bằng structured clone, nên
     * `Buffer` và mảng số đi thẳng. `signal` huỷ thì việc đang chạy cũng bị dừng, chỗ của nó trống.
     * Lỗi: `BusyError` khi chưa chạy, `LostError` khi tiến trình chết giữa chừng.
     */
    run(name: string, payload: unknown, signal?: AbortSignal): Promise<unknown>;
    close(): Promise<void>;
}

/**
 * Nhóm tiến trình con cho việc có thể phá cả tiến trình: một mảng hay một `Map` đủ lớn làm V8 thoát
 * mã 134, và không trần nào của worker thread chặn được.
 *
 * Một tiến trình làm nhiều việc. Nó bị thay khi còn chiếm quá nửa `rssMb` sau một việc: để lại thì
 * việc sau bị giết oan vì rác của việc trước.
 */
export function createChildren(opts: ChildOptions): ChildPool {
    const maxRss = opts.rssMb * 1_000_000;
    const pool = createPool<[string, unknown], unknown>({
        ...opts,
        label: 'child',
        cancelRunning: true,
        start(events) {
            const child = fork(opts.entry, [String(maxRss)], {
                // Khoá nội bộ nằm trong biến môi trường. Windows tự thêm vài biến hệ thống.
                env: {},
                execArgv: [
                    `--max-old-space-size=${opts.heapMb}`,
                    '--disallow-code-generation-from-strings',
                ],
                serialization: 'advanced',
                // Lỗi không ai bắt được in nguyên thông báo ra stderr, mà nó có thể chép công thức.
                stdio: ['ignore', 'pipe', 'ignore', 'ipc'],
            });
            const gone = new Promise<void>((resolve) => {
                const exit = () => {
                    resolve();
                    events.exit();
                };
                child.once('exit', (code, signal) => {
                    events.failed(signal ?? code ?? 'unknown');
                    exit();
                });
                child.on('error', (error: NodeJS.ErrnoException) => {
                    events.failed(error.code ?? error.name);
                    // Không tạo được tiến trình thì không có `exit` nào tới sau.
                    if (child.pid === undefined) exit();
                });
            });
            child.on('message', (message: 'ready' | [unknown, number]) => {
                if (message === 'ready') return events.ready();
                const [reply, rss] = message;
                events.reply(reply, rss > maxRss / 2);
            });
            // Tiến trình con chỉ viết ra stdout khi quá trần bộ nhớ.
            child.stdout?.once('data', () => events.kill('MEMORY'));
            return {
                post: (job) => void child.send(job),
                stop() {
                    child.kill('SIGKILL');
                    return gone;
                },
            };
        },
    });
    return {
        run: (name, payload, signal) => pool.run([name, payload], signal),
        close: () => pool.close(),
    };
}
