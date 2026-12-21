/**
 * The pieces a finger gesture is recognised from: which pointers are down,
 * what two of them pinching means, a press held long enough, the speed a
 * finger lifted at and the glide that follows, and the mouse events a
 * browser makes up after a touch.
 *
 * Each is small, has no DOM, and takes its clock from outside, so the
 * thresholds below can be tested with fake timers and frames rather than by
 * hand on a phone. The pointer controller decides what a gesture does to the
 * chart; nothing here knows there is a chart.
 *
 * The model is TradingView's on a phone: one finger pans with momentum, two
 * pinch, a still hold shows the crosshair, a tap selects. Every threshold is
 * a constant here, so a wrong guess costs one edit.
 */

export interface GesturePoint {
    readonly x: number;
    readonly y: number;
}

/** What kind of pointer an event came from. An empty or unknown type is a mouse. */
export type PointerKind = 'mouse' | 'touch' | 'pen';

export interface PointerInfo {
    readonly id: number;
    readonly type: PointerKind;
    /**
     * The first finger on the screen (`PointerEvent.isPrimary`). A primary
     * touch arriving while others are still tracked means their ends were lost.
     */
    readonly primary?: boolean;
    /**
     * When the event happened (`Event.timeStamp`, the `performance.now` clock).
     * Speeds are measured from this rather than from when a busy main thread
     * got round to the handler.
     */
    readonly time?: number;
}

export function pointerKind(type: string): PointerKind {
    return type === 'touch' || type === 'pen' ? type : 'mouse';
}

/** How long a finger must stay down, still, before it is a long-press. */
export const LONG_PRESS_MS = 450;

/**
 * How far a finger may wander and still be holding still, in CSS pixels.
 *
 * Also the line between a tap and a drag on touch: a fingertip is never as
 * still as a mouse, and a 3px slop would turn half of all taps into pans.
 */
export const LONG_PRESS_SLOP = 6;

/** How much of the end of a drag its release speed is measured over. */
export const MOMENTUM_WINDOW_MS = 100;

/** What is left of the speed after each frame of a glide. */
export const MOMENTUM_FRICTION = 0.95;

/** The frame length the friction is stated for. */
export const MOMENTUM_FRAME_MS = 16;

/** A glide stops below this speed, in px/ms: slower is a crawl nobody reads as motion. */
export const MOMENTUM_MIN_SPEED = 0.02;

/**
 * A glide starts no faster than this, in px/ms. A hard flick glides about
 * 1300px; faster than that sends the reader years into history on a stray
 * swipe, and the last few touch samples are noisy enough to fake it.
 */
export const MOMENTUM_MAX_SPEED = 4;

/**
 * How long after a finger lifts that mouse events are taken to be the
 * browser's own imitation of the touch, not a mouse.
 */
export const SYNTHETIC_MOUSE_MS = 500;

/** Two taps closer than this in time are one double-tap. */
export const DOUBLE_TAP_MS = 300;

/** ...and closer than this on screen, in CSS pixels. */
export const DOUBLE_TAP_SLOP = 24;

/** A frame longer than this is clamped: a glide must not leap after a stalled tab. */
const MAX_FRAME_MS = 64;

function distance(a: GesturePoint, b: GesturePoint): number {
    return Math.hypot(a.x - b.x, a.y - b.y);
}

function midpointOf(a: GesturePoint, b: GesturePoint): GesturePoint {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** One step of a two-finger gesture, in the terms the time scale takes. */
export interface PinchStep {
    /** Where to zoom about: the midpoint before this step. */
    readonly anchorX: number;
    /**
     * Previous distance over current: below 1 when the fingers spread, which
     * shrinks the visible span, which is zooming in.
     */
    readonly ratio: number;
    /** How far the midpoint moved, so the bars under the fingers follow them. */
    readonly dx: number;
}

/**
 * What moving two fingers from one pair of points to another means.
 *
 * Zooming about the previous midpoint and then panning by the midpoint's
 * travel keeps the bar under the fingers under the fingers, however they
 * move. Null when either pair has no distance to divide by.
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

/**
 * The fingers on the chart, and whether two of them are pinching.
 *
 * The first two fingers down are the pair. A third is tracked but takes no
 * part: a palm brushing the screen must not turn a pinch into nonsense.
 */
export class PinchTracker {
    readonly #points = new Map<number, GesturePoint>();
    #pair: readonly [number, number] | null = null;

    /** Track a finger. True when it is the one that makes a pinch. */
    add(id: number, point: GesturePoint): boolean {
        this.#points.set(id, point);
        if (this.#pair !== null || this.#points.size !== 2) return false;
        const [first, second] = [...this.#points.keys()];
        this.#pair = [first!, second!];
        return true;
    }

    /** A finger moved. The pinch step it makes, or null when it is not one of the pair. */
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

    /** A finger lifted. Losing either of the pair ends the pinch. */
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

    /** The fingers still down, oldest first. */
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

/** Timers, injectable so a test can drive a long-press with fake ones. */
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
 * A finger held still.
 *
 * Fires once, `LONG_PRESS_MS` after `start`, unless the finger travels
 * `LONG_PRESS_SLOP` or more first. Travel kills it for good: a finger that
 * dragged and came back was dragging.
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

/**
 * The speed a drag ended at.
 *
 * Measured over the last `MOMENTUM_WINDOW_MS` only: the start of a slow,
 * careful drag that ends in a flick is not what the flick means, and a
 * finger that stopped before lifting meant to stop.
 */
export class VelocityTracker {
    #samples: Sample[] = [];

    add(point: GesturePoint, time: number): void {
        this.#samples.push({ point, time });
        // Only what the window can still need is kept, so a long drag costs
        // nothing more than a short one.
        const horizon = time - MOMENTUM_WINDOW_MS;
        while (this.#samples.length > 2 && this.#samples[0]!.time < horizon) this.#samples.shift();
    }

    /** In px/ms. Zero without two samples inside the window that ends at `now`. */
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

/**
 * A pan that keeps going after the finger lifts, slowing by friction.
 *
 * Driven by injected frames, the same seam the renderer uses, so a test steps
 * it frame by frame. The speed decays by `MOMENTUM_FRICTION` per 16ms of
 * real frame time, so a slow device glides as far as a fast one.
 */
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
     * Glide from `speed` px/ms, calling `onStep` with each frame's distance.
     * False, and nothing happens, when the speed is too slow to glide at all.
     * `onStep` returning false ends the glide there: it ran into something
     * (the end of the data) and has nowhere further to go.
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
 * Tells a real mouse from the one a browser imitates after a touch.
 *
 * After a tap the browser fires mouse events of its own (and `dblclick`
 * after two taps, `contextmenu` after a hold) for pages that only listen
 * for a mouse. The chart handles touch itself, so those would act twice.
 */
export class SyntheticMouseFilter {
    #down = 0;
    #lastUp = Number.NEGATIVE_INFINITY;

    touchDown(): void {
        this.#down += 1;
    }

    /** A finger lifted or was cancelled. */
    touchUp(now: number): void {
        this.#down = Math.max(0, this.#down - 1);
        this.#lastUp = now;
    }

    isSynthetic(now: number): boolean {
        return this.#down > 0 || now - this.#lastUp < SYNTHETIC_MOUSE_MS;
    }

    /** Forget fingers whose release never arrived. */
    reset(): void {
        this.#down = 0;
    }
}

/**
 * Two taps on the same thing, quickly, close together.
 *
 * Only a press that ended as a tap counts as the first of the two, recorded
 * when it lifts: a drag on the price axis followed by a quick press there is
 * a drag and a press, not a double-tap that throws the drag away.
 */
export class DoubleTap {
    #last: { readonly point: GesturePoint; readonly zone: string; readonly time: number } | null =
        null;

    /** A tap ended here: it may be the first of a pair. */
    record(point: GesturePoint, zone: string, now: number): void {
        this.#last = { point, zone, time: now };
    }

    /** Whether a press here completes a double-tap. One that does starts the count over. */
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
