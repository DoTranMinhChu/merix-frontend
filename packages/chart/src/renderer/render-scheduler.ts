export type RequestFrame = (callback: FrameRequestCallback) => number;
export type CancelFrame = (handle: number) => void;

/**
 * Nhiều yêu cầu trước khung hình kế tiếp thì vẽ một lần, theo hàm gọi sau cùng. Hàm khung hình
 * truyền vào được, để test tự điều khiển.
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

    /** Thay lần vẽ đang chờ. */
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

    /** Vẽ ngay, không chờ khung hình. */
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

    /** Gọi nhiều lần cũng được; sau đó mọi yêu cầu bị bỏ qua. */
    destroy(): void {
        if (this.#handle !== null) {
            this.#cancelFrame(this.#handle);
            this.#handle = null;
        }
        this.#pendingDraw = null;
        this.#destroyed = true;
    }
}
