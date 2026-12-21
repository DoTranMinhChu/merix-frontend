/** One reversible action. `do` must be safe to run again after `undo`. */
export interface Command {
    readonly label: string;
    do(): void;
    undo(): void;
}

const DEFAULT_LIMIT = 200;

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

    constructor(limit: number = DEFAULT_LIMIT) {
        this.#limit = Math.max(1, limit);
    }

    onChange(listener: () => void): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    execute(command: Command): void {
        command.do();
        this.#done.push(command);
        if (this.#done.length > this.#limit) this.#done.shift();

        // A new action after an undo abandons the branch that was undone, which is
        // what every editor does and what users expect.
        this.#undone = [];
        this.#emit();
    }

    undo(): boolean {
        const command = this.#done.pop();
        if (command === undefined) return false;

        command.undo();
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
