/**
 * Phần nhận cử chỉ ngón tay. Không chạm DOM và nhận đồng hồ từ ngoài, để test chạy bằng đồng hồ
 * giả.
 */

export interface GesturePoint {
    readonly x: number;
    readonly y: number;
}

/** Kiểu rỗng hay lạ thì coi là chuột. */
export type PointerKind = 'mouse' | 'touch' | 'pen';

export interface PointerInfo {
    readonly id: number;
    readonly type: PointerKind;
    /**
     * `PointerEvent.isPrimary`. Ngón chính chạm mà vẫn còn ngón khác được theo dõi nghĩa là đã lỡ
     * sự kiện nhấc của chúng.
     */
    readonly primary?: boolean;
    /** `Event.timeStamp`: đo tốc độ theo lúc xảy ra, không theo lúc luồng chính rảnh để xử lý. */
    readonly time?: number;
}

export function pointerKind(type: string): PointerKind {
    return type === 'touch' || type === 'pen' ? type : 'mouse';
}

export const LONG_PRESS_MS = 450;

/** Px. Cũng là ranh giới giữa chạm và kéo của ngón tay. */
export const LONG_PRESS_SLOP = 6;

/** Tốc độ lúc nhấc chỉ tính trên khoảng cuối này của lần kéo. */
export const MOMENTUM_WINDOW_MS = 100;

export const MOMENTUM_FRICTION = 0.95;

/** Độ dài khung hình mà `MOMENTUM_FRICTION` áp cho. */
export const MOMENTUM_FRAME_MS = 16;

/** Px/ms; chậm hơn thì dừng. */
export const MOMENTUM_MIN_SPEED = 0.02;

/** Px/ms. Chặn trên vì vài mẫu cảm ứng cuối nhiễu có thể cho tốc độ rất lớn. */
export const MOMENTUM_MAX_SPEED = 4;

/** Trong khoảng này sau khi nhấc ngón, sự kiện chuột là do trình duyệt giả lập từ cú chạm. */
export const SYNTHETIC_MOUSE_MS = 500;

/** Hai lần chạm gần hơn mức này là chạm đúp. */
export const DOUBLE_TAP_MS = 300;

/** Và gần hơn mức này trên màn hình, px. */
export const DOUBLE_TAP_SLOP = 24;

/** Khung hình dài hơn bị cắt về đây, kẻo thẻ bị đứng rồi nhảy xa. */
const MAX_FRAME_MS = 64;

function distance(a: GesturePoint, b: GesturePoint): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
}

function midpointOf(a: GesturePoint, b: GesturePoint): GesturePoint {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

export interface PinchStep {
    readonly anchorX: number;
    /** Khoảng cách trước chia sau: nhỏ hơn 1 khi hai ngón xoè ra, tức phóng to. */
    readonly ratio: number;
    /** Quãng trung điểm đã dời. */
    readonly dx: number;
}

/**
 * Phóng quanh trung điểm cũ rồi dời theo trung điểm: nến dưới ngón tay ở nguyên dưới ngón tay. Null
 * khi hai ngón trùng nhau.
 */
export function pinchStep(
    previous: readonly [GesturePoint, GesturePoint],
    next: readonly [GesturePoint, GesturePoint],
): PinchStep | null {
    const before = distance(previous[0], previous[1]);
    const after = distance(next[0], next[1]);
    if (before === 0 || after === 0) return null;

    const from = midpointOf(previous[0], previous[1]);
    const to = midpointOf(next[0], next[1]);
    return { anchorX: from.x, ratio: before / after, dx: to.x - from.x };
}

/** Chỉ hai ngón đầu là một cặp; ngón thứ ba được theo dõi nhưng không tham gia. */
export class PinchTracker {
    readonly #points = new Map<number, GesturePoint>();
    #pair: readonly [number, number] | null = null;

    /** True khi ngón này làm thành cặp. */
    add(id: number, point: GesturePoint): boolean {
        this.#points.set(id, point);
        if (this.#pair !== null || this.#points.size !== 2) return false;
        const [first, second] = [...this.#points.keys()];
        this.#pair = [first!, second!];
        return true;
    }

    /** Null khi không thuộc cặp. */
    move(id: number, point: GesturePoint): PinchStep | null {
        if (!this.#points.has(id)) return null;
        const pair = this.#pair;
        if (pair === null || !pair.includes(id)) {
            this.#points.set(id, point);
            return null;
        }

        const previous = this.#pairPoints(pair);
        this.#points.set(id, point);
        const next = this.#pairPoints(pair);
        return pinchStep(previous, next);
    }

    remove(id: number): void {
        this.#points.delete(id);
        if (this.#pair?.includes(id) === true) this.#pair = null;
    }

    active(): boolean {
        return this.#pair !== null;
    }

    midpoint(): GesturePoint | null {
        const pair = this.#pair;
        if (pair === null) return null;
        const [a, b] = this.#pairPoints(pair);
        return midpointOf(a, b);
    }

    /** Cũ nhất trước. */
    remaining(): readonly { readonly id: number; readonly point: GesturePoint }[] {
        return [...this.#points].map(([id, point]) => ({ id, point }));
    }

    has(id: number): boolean {
        return this.#points.has(id);
    }

    size(): number {
        return this.#points.size;
    }

    reset(): void {
        this.#points.clear();
        this.#pair = null;
    }

    #pairPoints(pair: readonly [number, number]): [GesturePoint, GesturePoint] {
        return [this.#points.get(pair[0])!, this.#points.get(pair[1])!];
    }
}

/** Truyền vào được, để test dùng đồng hồ giả. */
export interface GestureTimers {
    readonly setTimeout: (callback: () => void, ms: number) => unknown;
    readonly clearTimeout: (handle: unknown) => void;
}

const globalTimers: GestureTimers = {
    setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
    clearTimeout: (handle) => {
        globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>);
    },
};

/**
 * Gọi một lần sau `LONG_PRESS_MS`, trừ khi ngón đã đi `LONG_PRESS_SLOP`; đi rồi quay lại cũng không
 * tính.
 */
export class LongPress {
    readonly #timers: GestureTimers;
    #handle: unknown = null;
    #origin: GesturePoint | null = null;

    constructor(timers: GestureTimers = globalTimers) {
        this.#timers = timers;
    }

    start(point: GesturePoint, onFire: () => void): void {
        this.cancel();
        this.#origin = point;
        this.#handle = this.#timers.setTimeout(() => {
            this.#handle = null;
            this.#origin = null;
            onFire();
        }, LONG_PRESS_MS);
    }

    move(point: GesturePoint): void {
        if (this.#origin !== null && distance(point, this.#origin) >= LONG_PRESS_SLOP)
            this.cancel();
    }

    cancel(): void {
        if (this.#handle !== null) this.#timers.clearTimeout(this.#handle);
        this.#handle = null;
        this.#origin = null;
    }

    pending(): boolean {
        return this.#handle !== null;
    }
}

interface Sample {
    readonly point: GesturePoint;
    readonly time: number;
}

/** Chỉ đo trên `MOMENTUM_WINDOW_MS` cuối: dừng tay trước khi nhấc thì tốc độ là 0. */
export class VelocityTracker {
    #samples: Sample[] = [];

    add(point: GesturePoint, time: number): void {
        this.#samples.push({ point, time });
        // Chỉ giữ các mẫu mà cửa sổ còn cần.
        const horizon = time - MOMENTUM_WINDOW_MS;
        while (this.#samples.length > 2 && this.#samples[0]!.time < horizon) this.#samples.shift();
    }

    /** Px/ms; 0 khi cửa sổ có ít hơn hai mẫu. */
    velocity(now: number): GesturePoint {
        const recent = this.#samples.filter((sample) => sample.time >= now - MOMENTUM_WINDOW_MS);
        if (recent.length < 2) return { x: 0, y: 0 };
        const first = recent[0]!;
        const last = recent.at(-1)!;
        const elapsed = last.time - first.time;
        if (elapsed <= 0) return { x: 0, y: 0 };
        return {
            x: (last.point.x - first.point.x) / elapsed,
            y: (last.point.y - first.point.y) / elapsed,
        };
    }

    reset(): void {
        this.#samples = [];
    }
}

/** Ma sát tính theo thời gian thật của khung hình, nên máy chậm trượt xa bằng máy nhanh. */
export class Momentum {
    readonly #requestFrame: (callback: FrameRequestCallback) => number;
    readonly #cancelFrame: (handle: number) => void;
    #handle: number | null = null;

    constructor(
        requestFrame: (callback: FrameRequestCallback) => number,
        cancelFrame: (handle: number) => void,
    ) {
        this.#requestFrame = requestFrame;
        this.#cancelFrame = cancelFrame;
    }

    /**
     * `speed` theo px/ms, `onStep` nhận quãng của mỗi khung hình. Trả false khi quá chậm để trượt.
     * `onStep` trả false thì dừng.
     */
    start(speed: number, onStep: (dx: number) => unknown): boolean {
        this.stop();
        if (!Number.isFinite(speed) || Math.abs(speed) < MOMENTUM_MIN_SPEED) return false;

        let velocity = Math.max(-MOMENTUM_MAX_SPEED, Math.min(MOMENTUM_MAX_SPEED, speed));
        let last: number | null = null;
        const frame = (time: number): void => {
            this.#handle = null;
            const elapsed =
                last === null
                    ? MOMENTUM_FRAME_MS
                    : Math.min(MAX_FRAME_MS, Math.max(1, time - last));
            last = time;

            if (onStep(velocity * elapsed) === false) return;
            velocity *= MOMENTUM_FRICTION ** (elapsed / MOMENTUM_FRAME_MS);
            if (Math.abs(velocity) >= MOMENTUM_MIN_SPEED) this.#handle = this.#requestFrame(frame);
        };
        this.#handle = this.#requestFrame(frame);
        return true;
    }

    stop(): void {
        if (this.#handle !== null) this.#cancelFrame(this.#handle);
        this.#handle = null;
    }

    running(): boolean {
        return this.#handle !== null;
    }
}

/**
 * Sau cú chạm, trình duyệt tự sinh sự kiện chuột (`dblclick` sau hai lần chạm, `contextmenu` sau
 * khi giữ); không lọc thì mỗi cú chạm chạy hai lần.
 */
export class SyntheticMouseFilter {
    #down = 0;
    #lastUp = Number.NEGATIVE_INFINITY;

    touchDown(): void {
        this.#down += 1;
    }

    touchUp(now: number): void {
        this.#down = Math.max(0, this.#down - 1);
        this.#lastUp = now;
    }

    isSynthetic(now: number): boolean {
        return this.#down > 0 || now - this.#lastUp < SYNTHETIC_MOUSE_MS;
    }

    /** Quên các ngón không bao giờ báo nhấc. */
    reset(): void {
        this.#down = 0;
    }
}

/** Chỉ lần ấn kết thúc là chạm mới tính là lần đầu: kéo rồi ấn nhanh không phải chạm đúp. */
export class DoubleTap {
    #last: { readonly point: GesturePoint; readonly zone: string; readonly time: number } | null =
        null;

    record(point: GesturePoint, zone: string, now: number): void {
        this.#last = { point, zone, time: now };
    }

    /** Đúng thì đếm lại từ đầu. */
    completes(point: GesturePoint, zone: string, now: number): boolean {
        const last = this.#last;
        const pair =
            last !== null &&
            last.zone === zone &&
            now - last.time < DOUBLE_TAP_MS &&
            distance(point, last.point) < DOUBLE_TAP_SLOP;
        if (pair) this.#last = null;
        return pair;
    }
}
