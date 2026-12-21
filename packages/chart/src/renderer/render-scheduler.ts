export type RequestFrame = (callback: FrameRequestCallback) => number;
export type CancelFrame = (handle: number) => void;

/**
 * Batches redraw requests onto animation frames.
 *
 * Several requests arriving before the next frame produce one draw, using the
 * most recent callback. The frame functions are injected rather than taken
 * from the global scope so tests can drive frames deterministically.
 */
export class RenderScheduler {
    readonly #requestFrame: RequestFrame;
    readonly #cancelFrame: CancelFrame;
    #handle: number | null = null;
    #pendingDraw: (() => void) | null = null;
    #destroyed = false;

    constructor(requestFrame: RequestFrame, cancelFrame: CancelFrame) {
        this.#requestFrame = requestFrame;
        this.#cancelFrame = cancelFrame;
    }

    /** Ask for a draw on the next frame. Supersedes any draw already queued for it. */
    request(draw: () => void): void {
        if (this.#destroyed) return;

        this.#pendingDraw = draw;
        if (this.#handle !== null) return;

        this.#handle = this.#requestFrame(() => {
            this.#handle = null;
            const pending = this.#pendingDraw;
            this.#pendingDraw = null;
            pending?.();
        });
    }

    /** Draw now instead of waiting for the frame — used when a result must be visible immediately. */
    flush(): void {
        if (this.#destroyed) return;

        if (this.#handle !== null) {
            this.#cancelFrame(this.#handle);
            this.#handle = null;
        }

        const pending = this.#pendingDraw;
        this.#pendingDraw = null;
        pending?.();
    }

    /** Cancel any queued frame and refuse further work. Safe to call more than once. */
    destroy(): void {
        if (this.#handle !== null) {
            this.#cancelFrame(this.#handle);
            this.#handle = null;
        }
        this.#pendingDraw = null;
        this.#destroyed = true;
    }
}
