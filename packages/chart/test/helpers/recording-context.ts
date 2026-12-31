export interface RecordedCall {
    readonly method: string;
    readonly args: readonly unknown[];
}

export interface RecordingContext {
    readonly ctx: CanvasRenderingContext2D;
    readonly calls: RecordedCall[];
    callsTo(method: string): RecordedCall[];
    /** Theo thứ tự gán. */
    assignmentsTo(property: string): unknown[];
    reset(): void;
}

/** Thuộc tính mà hàm vẽ có thể đọc lại; còn lại được ghi như lời gọi. */
const READABLE_DEFAULTS: Record<string, unknown> = {
    fillStyle: '#000000',
    strokeStyle: '#000000',
    lineWidth: 1,
    globalAlpha: 1,
    font: '10px sans-serif',
    textAlign: 'start',
    textBaseline: 'alphabetic',
    lineCap: 'butt',
    lineJoin: 'miter',
    miterLimit: 10,
};

/** `CanvasRenderingContext2D` giả, ghi lại lời gọi thay vì vẽ. */
export function createRecordingContext(): RecordingContext {
    const calls: RecordedCall[] = [];
    const state: Record<string, unknown> = { ...READABLE_DEFAULTS };

    const handler: ProxyHandler<Record<string, unknown>> = {
        get(_target, property): unknown {
            // Không trả hàm cho `then`, kẻo `expect()` coi nó là promise.
            if (typeof property === 'symbol') return undefined;
            if (property === 'then' || property === 'nodeType' || property === 'constructor') {
                return undefined;
            }
            if (property in state) return state[property];

            if (property === 'measureText') {
                return (text: string): TextMetrics => {
                    calls.push({ method: 'measureText', args: [text] });
                    // Cố định theo số ký tự.
                    return { width: text.length * 7 } as TextMetrics;
                };
            }

            return (...args: unknown[]): void => {
                calls.push({ method: String(property), args });
            };
        },

        set(_target, property, value): boolean {
            if (typeof property === 'symbol') return true;
            state[property] = value;
            calls.push({ method: `set:${String(property)}`, args: [value] });
            return true;
        },

        has(): boolean {
            return true;
        },
    };

    const ctx = new Proxy(
        {} as Record<string, unknown>,
        handler,
    ) as unknown as CanvasRenderingContext2D;

    return {
        ctx,
        calls,
        callsTo(method: string): RecordedCall[] {
            return calls.filter((call) => call.method === method);
        },
        assignmentsTo(property: string): unknown[] {
            return calls
                .filter((call) => call.method === `set:${property}`)
                .map((call) => call.args[0]);
        },
        reset(): void {
            calls.length = 0;
        },
    };
}

export interface FakeRaf {
    request: (callback: FrameRequestCallback) => number;
    cancel: (handle: number) => void;
    tick: (timestamp?: number) => void;
    pending: () => number;
}

/** Thay cho requestAnimationFrame, để test tự chạy từng khung hình. */
export function createFakeRaf(): FakeRaf {
    let nextHandle = 1;
    let queue = new Map<number, FrameRequestCallback>();

    return {
        request(callback) {
            const handle = nextHandle;
            nextHandle += 1;
            queue.set(handle, callback);
            return handle;
        },
        cancel(handle) {
            queue.delete(handle);
        },
        tick(timestamp = 0) {
            const due = queue;
            queue = new Map();
            for (const callback of due.values()) callback(timestamp);
        },
        pending() {
            return queue.size;
        },
    };
}
