/** `do` phải chạy lại được sau `undo`. */
export interface Command {
    readonly label: string;
    do(): void;
    undo(): void;
    readonly creates?: () => string | null;
}

const DEFAULT_LIMIT = 200;

const COALESCE_MS = 1_000;

/** Lịch sử có giới hạn, đầy thì bỏ bước cũ nhất. */
export class CommandStack {
    readonly #limit: number;
    #done: Command[] = [];
    #undone: Command[] = [];
    readonly #listeners = new Set<() => void>();
    readonly #now: () => number;
    /** Của lệnh trên cùng; null khi nó không gộp thêm được. */
    #lastKey: string | null = null;
    #lastAt = 0;

    constructor(limit: number = DEFAULT_LIMIT, now: () => number = () => Date.now()) {
        this.#limit = Math.max(1, limit);
        this.#now = now;
    }

    onChange(listener: () => void): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    /**
     * Cùng `coalesceKey` với lệnh trên cùng, chưa bị hoàn tác và trong `COALESCE_MS` thì gộp vào
     * nó.
     */
    execute(command: Command, coalesceKey?: string): void {
        command.do();
        const now = this.#now();
        const top = this.#done.at(-1);
        if (
            top !== undefined &&
            coalesceKey !== undefined &&
            coalesceKey === this.#lastKey &&
            now - this.#lastAt <= COALESCE_MS
        ) {
            // `do` của lệnh mới, `undo` của lệnh cũ. Giữ chính hàm `undo` cũ: bọc lại thì mỗi lần
            // gộp thêm một tầng gọi.
            this.#done[this.#done.length - 1] = {
                label: command.label,
                do: () => command.do(),
                undo: top.undo,
            };
        } else {
            this.#done.push(command);
            if (this.#done.length > this.#limit) this.#done.shift();
        }
        this.#lastKey = coalesceKey ?? null;
        this.#lastAt = now;

        // Lệnh mới sau khi hoàn tác thì bỏ nhánh làm lại.
        this.#undone = [];
        this.#emit();
    }

    undo(): boolean {
        const command = this.#done.pop();
        if (command === undefined) return false;

        command.undo();
        this.#lastKey = null;
        this.#undone.push(command);
        this.#emit();
        return true;
    }

    redo(): boolean {
        const command = this.#undone.pop();
        if (command === undefined) return false;

        command.do();
        this.#done.push(command);
        this.#emit();
        return true;
    }

    /** Hoàn tác lệnh trên cùng và quên nó, nếu `match` nhận. */
    takeBack(match: (command: Command) => boolean): boolean {
        const top = this.#done.at(-1);
        // Còn bước làm lại thì từ chối: làm lại sẽ dựng lại hình mà không còn bước nào hoàn tác nó.
        if (top === undefined || this.#undone.length > 0 || !match(top)) return false;
        this.#done.pop();
        top.undo();
        this.#lastKey = null;
        this.#emit();
        return true;
    }

    canUndo(): boolean {
        return this.#done.length > 0;
    }

    canRedo(): boolean {
        return this.#undone.length > 0;
    }

    clear(): void {
        this.#done = [];
        this.#undone = [];
        this.#emit();
    }

    #emit(): void {
        for (const listener of this.#listeners) listener();
    }
}
