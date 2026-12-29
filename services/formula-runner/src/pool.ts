/** Nạp xong một thành viên mất dưới một giây; quá đây là hỏng, không phải chậm. */
const BOOT_MS = 10_000;
const RETRY_BOOT_MS = 1_000;

/** Lỗi của dịch vụ, không phải của công thức: người gọi nên thử lại. */
export class BusyError extends Error {
    override name = 'BusyError';
    constructor() {
        super('BUSY');
    }
}

/** Việc đã bắt đầu chạy nhưng nơi chạy nó bị dừng (quá giờ, quá bộ nhớ) hay sập. */
export class LostError extends Error {
    override name = 'LostError';
    constructor() {
        super('LOST');
    }
}

export interface Pool<Job, Reply> {
    /** Chưa tới lượt mà hết chỗ, hết hạn chờ hay `signal` huỷ thì là `BusyError`. */
    run(job: Job, signal?: AbortSignal): Promise<Reply>;
    /** Dừng mọi thành viên; việc đang chờ bị từ chối. */
    close(): Promise<void>;
}

/** Một worker thread hay một tiến trình con, mỗi lúc một việc. */
export interface Member<Job> {
    post(job: Job): void;
    /** Xong khi nó đã thoát hẳn. */
    stop(): Promise<unknown>;
}

/** Thành viên gọi `ready` một lần, rồi đúng một `reply` cho mỗi việc; `exit` luôn là cuối cùng. */
export interface MemberEvents<Reply> {
    ready(): void;
    /** `spent`: sau câu trả lời này thì thay thành viên khác. */
    reply(reply: Reply, spent: boolean): void;
    /** Ghi lại lý do nó tự chết. Chỉ được là loại lỗi: thông báo có thể nhắc lại công thức. */
    failed(kind: string | number): void;
    /** Bỏ nó ngay, kể cả khi đang chạy. */
    kill(kind: string): void;
    exit(): void;
}

export interface PoolOptions<Job, Reply> {
    /** Tên trong log. */
    readonly label: string;
    readonly size: number;
    readonly timeoutMs: number;
    /** Số việc được chờ. */
    readonly queue: number;
    readonly waitMs: number;
    /** `signal` huỷ thì dừng cả việc đang chạy; không có thì nó chạy nốt. */
    readonly cancelRunning?: boolean;
    start(events: MemberEvents<Reply>): Member<Job>;
}

interface Task<Job, Reply> {
    readonly job: Job;
    /** Đồng hồ chờ; phải tắt khi rời hàng, vì nó giữ cả `job` trong bộ nhớ. */
    waiting?: ReturnType<typeof setTimeout>;
    /** Có khi đang chạy. */
    cancel?: (() => void) | undefined;
    resolve(reply: Reply): void;
    reject(error: Error): void;
}

/**
 * `size` thành viên, mỗi thành viên một việc. Thành viên quá `timeoutMs`, sập hay đã dùng xong thì
 * bị bỏ, và cái mới làm tiếp hàng đợi. Chờ quá `waitMs` là `BusyError`.
 */
export function createPool<Job, Reply>(opts: PoolOptions<Job, Reply>): Pool<Job, Reply> {
    const queue: Task<Job, Reply>[] = [];
    const members = new Set<Member<Job>>();
    const idle = new Set<(task: Task<Job, Reply>) => void>();
    let closed = false;

    const log = (kind: string | number) => console.log(JSON.stringify({ [opts.label]: kind }));

    const refuseQueue = () => {
        for (const task of queue.splice(0)) {
            clearTimeout(task.waiting);
            task.reject(new BusyError());
        }
    };

    const assign = () => {
        for (const take of idle) {
            const task = queue.shift();
            if (task === undefined) return;
            clearTimeout(task.waiting);
            idle.delete(take);
            take(task);
        }
    };

    /**
     * Chưa nạp xong đã hỏng: lỗi của dịch vụ, đừng quay vòng nóng. Hàng đợi chỉ bị từ chối khi không
     * còn thành viên nào đang chạy hay đang nạp.
     */
    const retry = () => {
        if (members.size === 0) refuseQueue();
        setTimeout(spawn, RETRY_BOOT_MS);
    };

    const spawn = () => {
        // Đóng trong lúc chờ nạp lại.
        if (closed) return;
        let member: Member<Job>;
        let task: Task<Job, Reply> | null = null;
        let ready = false;
        let leaving = false;
        let timer: ReturnType<typeof setTimeout> | undefined;

        const finish = () => {
            clearTimeout(timer);
            const done = task;
            task = null;
            if (done !== null) done.cancel = undefined;
            return done;
        };
        const leave = () => {
            leaving = true;
            idle.delete(take);
            void member.stop();
        };
        const kill = (kind: string) => {
            if (leaving) return;
            log(kind);
            finish()?.reject(new LostError());
            leave();
        };
        const take = (next: Task<Job, Reply>) => {
            task = next;
            timer = setTimeout(kill, opts.timeoutMs, 'TIMEOUT');
            if (opts.cancelRunning) next.cancel = () => kill('CANCELLED');
            member.post(next.job);
        };
        const free = () => {
            idle.add(take);
            assign();
        };

        try {
            member = opts.start({
                ready() {
                    if (leaving) return;
                    ready = true;
                    clearTimeout(timer);
                    free();
                },
                reply(reply, spent) {
                    // Trả lời tới sau khi đã hết giờ: thành viên này đang bị dừng.
                    if (task === null) return;
                    finish()?.resolve(reply);
                    if (spent) leave();
                    else free();
                },
                failed(kind) {
                    if (!leaving && !closed) log(kind);
                },
                kill,
                exit() {
                    members.delete(member);
                    idle.delete(take);
                    finish()?.reject(new LostError());
                    if (closed) return;
                    if (ready) spawn();
                    else retry();
                },
            });
        } catch (error) {
            // Hệ điều hành không cho thêm tiến trình, thường vì hết bộ nhớ.
            log((error as NodeJS.ErrnoException).code ?? 'unknown');
            return retry();
        }
        members.add(member);
        timer = setTimeout(kill, BOOT_MS, 'BOOT_TIMEOUT');
    };
    for (let count = 0; count < opts.size; count += 1) spawn();

    return {
        run: (job, signal) =>
            new Promise((resolve, reject) => {
                if (closed || signal?.aborted || queue.length >= opts.queue)
                    return reject(new BusyError());
                const task: Task<Job, Reply> = { job, resolve, reject };
                const leave = () => {
                    const at = queue.indexOf(task);
                    if (at < 0) return;
                    queue.splice(at, 1);
                    clearTimeout(task.waiting);
                    reject(new BusyError());
                };
                queue.push(task);
                task.waiting = setTimeout(leave, opts.waitMs).unref();
                const abandon = () => {
                    leave();
                    task.cancel?.();
                };
                signal?.addEventListener('abort', abandon, { once: true });
                assign();
            }),
        async close() {
            closed = true;
            refuseQueue();
            await Promise.all([...members].map((member) => member.stop()));
        },
    };
}
