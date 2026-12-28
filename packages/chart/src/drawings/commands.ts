/** One reversible action. `do` must be safe to run again after `undo`. */
export interface Command {
    readonly label: string;
    do(): void;
    undo(): void;
    /** Id của hình lệnh này đặt; chỉ lệnh vẽ hình mới có. */
    readonly creates?: () => string | null;
}

const DEFAULT_LIMIT = 200;

/** Hai lần sửa cùng khoá cách nhau không quá ngần này thì gộp thành một bước hoàn tác. */
const COALESCE_MS = 1_000;

/**
 * Undo/redo over a bounded history.
 *
 * Bounded on purpose: an unbounded stack holds every drawing a user has ever
 * deleted for as long as the chart is open, and nobody reaches back two hundred
 * actions. Dropping the oldest entries is the right trade; silently keeping
 * them is not.
 */
export class CommandStack {
    readonly #limit: number;
    #done: Command[] = [];
    #undone: Command[] = [];
    readonly #listeners = new Set<() => void>();
    readonly #now: () => number;
    /** Khoá gộp và thời điểm của lệnh trên cùng; null khi lệnh đó không gộp thêm được nữa. */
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
     * Chạy một lệnh và ghi vào lịch sử. Có `coalesceKey` trùng lệnh trên cùng,
     * lệnh đó chưa bị hoàn tác và cách nhau ≤ 1 giây thì gộp: kéo thanh chọn màu
     * hay gõ chữ không đẻ ra hàng chục bước hoàn tác.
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
            // Lấy `do` của lệnh mới, `undo` của lệnh cũ: làm lại phải ra giá trị cuối. Giữ chính hàm
            // `undo` cũ, không bọc: bọc thì mỗi lần gộp thêm một tầng gọi lồng. Lệnh là object với
            // hàm mũi tên (không dùng `this`), nên tách hàm ra khỏi lệnh vẫn đúng.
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

        // A new action after an undo abandons the branch that was undone, which is
        // what every editor does and what users expect.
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

    /**
     * Hoàn tác lệnh trên cùng và quên nó (không làm lại được), nếu `match` nhận nó. Cho thao tác
     * bỏ dở ngay sau khi bắt đầu (ghi chú đặt xong mà không gõ chữ): lịch sử như chưa từng có.
     */
    takeBack(match: (command: Command) => boolean): boolean {
        const top = this.#done.at(-1);
        // Còn bước để làm lại thì không lấy lại: làm lại bước sau sẽ dựng lại hình đã lấy lại mà
        // không còn bước nào để hoàn tác nó. Người gọi xoá như thường.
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
