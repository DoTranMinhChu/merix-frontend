import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    DoubleTap,
    LONG_PRESS_MS,
    LONG_PRESS_SLOP,
    LongPress,
    Momentum,
    MOMENTUM_MAX_SPEED,
    MOMENTUM_MIN_SPEED,
    PinchTracker,
    pinchStep,
    pointerKind,
    SYNTHETIC_MOUSE_MS,
    SyntheticMouseFilter,
    VelocityTracker,
} from '../src/interaction/gestures.js';
import { createFakeRaf } from './helpers/recording-context.js';

describe('pinchStep', () => {
    it('reports the distance ratio as previous over current, so spreading zooms in', () => {
        const step = pinchStep(
            [
                { x: 100, y: 0 },
                { x: 200, y: 0 },
            ],
            [
                { x: 50, y: 0 },
                { x: 250, y: 0 },
            ],
        );
        expect(step?.ratio).toBeCloseTo(0.5, 9);
    });

    it("anchors the zoom at the previous midpoint and pans by the midpoint's travel", () => {
        const step = pinchStep(
            [
                { x: 100, y: 10 },
                { x: 200, y: 10 },
            ],
            [
                { x: 130, y: 10 },
                { x: 230, y: 10 },
            ],
        );
        expect(step).toEqual({ anchorX: 150, ratio: 1, dx: 30 });
    });

    it('measures the real distance, not only the horizontal one', () => {
        const step = pinchStep(
            [
                { x: 0, y: 0 },
                { x: 30, y: 40 },
            ],
            [
                { x: 0, y: 0 },
                { x: 60, y: 80 },
            ],
        );
        expect(step?.ratio).toBeCloseTo(0.5, 9);
    });

    it('refuses fingers on top of each other rather than dividing by zero', () => {
        const same = { x: 10, y: 10 };
        expect(pinchStep([same, same], [same, { x: 20, y: 10 }])).toBeNull();
        expect(pinchStep([same, { x: 20, y: 10 }], [same, same])).toBeNull();
    });
});

describe('PinchTracker', () => {
    let pinch: PinchTracker;

    beforeEach(() => {
        pinch = new PinchTracker();
    });

    it('is a pinch from the second finger on, not the first', () => {
        expect(pinch.add(1, { x: 100, y: 100 })).toBe(false);
        expect(pinch.active()).toBe(false);
        expect(pinch.add(2, { x: 200, y: 100 })).toBe(true);
        expect(pinch.active()).toBe(true);
    });

    it('turns each move of either finger into one step', () => {
        pinch.add(1, { x: 100, y: 100 });
        pinch.add(2, { x: 200, y: 100 });
        const step = pinch.move(2, { x: 300, y: 100 });
        expect(step?.ratio).toBeCloseTo(0.5, 9);
        expect(step?.anchorX).toBe(150);
        expect(step?.dx).toBe(50);
        // The next step starts from where the last one ended.
        expect(pinch.move(1, { x: 200, y: 100 })?.anchorX).toBe(200);
    });

    it('ignores a third finger', () => {
        pinch.add(1, { x: 100, y: 100 });
        pinch.add(2, { x: 200, y: 100 });
        expect(pinch.add(3, { x: 400, y: 100 })).toBe(false);
        expect(pinch.move(3, { x: 500, y: 100 })).toBeNull();
    });

    it('ends when either finger of the pair lifts, and says which is left', () => {
        pinch.add(1, { x: 100, y: 100 });
        pinch.add(2, { x: 200, y: 100 });
        pinch.remove(1);
        expect(pinch.active()).toBe(false);
        expect(pinch.remaining()).toEqual([{ id: 2, point: { x: 200, y: 100 } }]);
    });

    it('resets to nothing', () => {
        pinch.add(1, { x: 100, y: 100 });
        pinch.add(2, { x: 200, y: 100 });
        pinch.reset();
        expect(pinch.active()).toBe(false);
        expect(pinch.remaining()).toEqual([]);
    });

    it('knows the midpoint of the pair', () => {
        pinch.add(1, { x: 100, y: 100 });
        pinch.add(2, { x: 200, y: 300 });
        expect(pinch.midpoint()).toEqual({ x: 150, y: 200 });
    });
});

describe('LongPress', () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('fires once the finger has been held still long enough', () => {
        const fired = vi.fn();
        const press = new LongPress();
        press.start({ x: 10, y: 10 }, fired);

        vi.advanceTimersByTime(LONG_PRESS_MS - 1);
        expect(fired).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(fired).toHaveBeenCalledTimes(1);
    });

    it("tolerates a finger's tremor", () => {
        const fired = vi.fn();
        const press = new LongPress();
        press.start({ x: 10, y: 10 }, fired);
        press.move({ x: 10 + LONG_PRESS_SLOP - 1, y: 10 });
        vi.advanceTimersByTime(LONG_PRESS_MS);
        expect(fired).toHaveBeenCalledTimes(1);
    });

    it('does not fire once the finger has travelled', () => {
        const fired = vi.fn();
        const press = new LongPress();
        press.start({ x: 10, y: 10 }, fired);
        press.move({ x: 10, y: 10 + LONG_PRESS_SLOP });
        // Coming back does not revive it: the gesture was a drag.
        press.move({ x: 10, y: 10 });
        vi.advanceTimersByTime(LONG_PRESS_MS * 2);
        expect(fired).not.toHaveBeenCalled();
    });

    it('does not fire after a cancel', () => {
        const fired = vi.fn();
        const press = new LongPress();
        press.start({ x: 10, y: 10 }, fired);
        press.cancel();
        vi.advanceTimersByTime(LONG_PRESS_MS * 2);
        expect(fired).not.toHaveBeenCalled();
        expect(press.pending()).toBe(false);
    });

    it('a second start replaces the first', () => {
        const first = vi.fn();
        const second = vi.fn();
        const press = new LongPress();
        press.start({ x: 10, y: 10 }, first);
        press.start({ x: 50, y: 50 }, second);
        vi.advanceTimersByTime(LONG_PRESS_MS);
        expect(first).not.toHaveBeenCalled();
        expect(second).toHaveBeenCalledTimes(1);
    });
});

describe('VelocityTracker', () => {
    it('measures speed over the last 100ms, in pixels per millisecond', () => {
        const tracker = new VelocityTracker();
        tracker.add({ x: 0, y: 0 }, 0);
        // Old samples are outside the window and do not dilute the release speed.
        tracker.add({ x: 10, y: 0 }, 200);
        tracker.add({ x: 60, y: 0 }, 250);
        tracker.add({ x: 110, y: 20 }, 300);
        const velocity = tracker.velocity(300);
        expect(velocity.x).toBeCloseTo(1, 9);
        expect(velocity.y).toBeCloseTo(0.2, 9);
    });

    it('is still when the finger stopped before lifting', () => {
        const tracker = new VelocityTracker();
        tracker.add({ x: 0, y: 0 }, 0);
        tracker.add({ x: 100, y: 0 }, 50);
        expect(tracker.velocity(400)).toEqual({ x: 0, y: 0 });
    });

    it('is still with one sample, or after a reset', () => {
        const tracker = new VelocityTracker();
        tracker.add({ x: 0, y: 0 }, 0);
        expect(tracker.velocity(0)).toEqual({ x: 0, y: 0 });
        tracker.add({ x: 100, y: 0 }, 50);
        tracker.reset();
        expect(tracker.velocity(50)).toEqual({ x: 0, y: 0 });
    });
});

describe('Momentum', () => {
    it('keeps moving after release and slows to a stop', () => {
        const raf = createFakeRaf();
        const steps: number[] = [];
        const momentum = new Momentum(raf.request, raf.cancel);

        expect(momentum.start(1, (dx) => steps.push(dx))).toBe(true);
        let time = 0;
        for (let frame = 0; frame < 500 && raf.pending() > 0; frame += 1) {
            time += 16;
            raf.tick(time);
        }

        expect(momentum.running()).toBe(false);
        expect(steps.length).toBeGreaterThan(10);
        // Each frame is shorter than the last: friction, not a constant glide.
        for (let i = 1; i < steps.length; i += 1) expect(steps[i]!).toBeLessThan(steps[i - 1]!);
        // 0.95 per 16ms frame from 1 px/ms: about 16 / (1 - 0.95) = 320 px in all.
        const total = steps.reduce((sum, dx) => sum + dx, 0);
        expect(total).toBeGreaterThan(250);
        expect(total).toBeLessThan(330);
    });

    it('decays by 0.95 per 16ms frame', () => {
        const raf = createFakeRaf();
        const steps: number[] = [];
        const momentum = new Momentum(raf.request, raf.cancel);
        momentum.start(1, (dx) => steps.push(dx));
        raf.tick(100);
        raf.tick(116);
        raf.tick(132);
        expect(steps[1]! / steps[0]!).toBeCloseTo(0.95, 6);
        expect(steps[2]! / steps[1]!).toBeCloseTo(0.95, 6);
    });

    it('goes the other way for a negative speed', () => {
        const raf = createFakeRaf();
        const steps: number[] = [];
        new Momentum(raf.request, raf.cancel).start(-1, (dx) => steps.push(dx));
        raf.tick(16);
        expect(steps[0]!).toBeLessThan(0);
    });

    it('caps how fast a glide starts', () => {
        const raf = createFakeRaf();
        const steps: number[] = [];
        new Momentum(raf.request, raf.cancel).start(MOMENTUM_MAX_SPEED * 10, (dx) =>
            steps.push(dx),
        );
        raf.tick(16);
        expect(steps[0]).toBeCloseTo(MOMENTUM_MAX_SPEED * 16, 9);
    });

    it('does not start below the stopping speed', () => {
        const raf = createFakeRaf();
        const momentum = new Momentum(raf.request, raf.cancel);
        expect(momentum.start(MOMENTUM_MIN_SPEED / 2, () => {})).toBe(false);
        expect(raf.pending()).toBe(0);
    });

    it('stops when told to', () => {
        const raf = createFakeRaf();
        const step = vi.fn();
        const momentum = new Momentum(raf.request, raf.cancel);
        momentum.start(1, step);
        momentum.stop();
        raf.tick(16);
        expect(step).not.toHaveBeenCalled();
        expect(momentum.running()).toBe(false);
        expect(raf.pending()).toBe(0);
    });
});

describe('SyntheticMouseFilter', () => {
    it('passes mouse input when no finger has been near', () => {
        expect(new SyntheticMouseFilter().isSynthetic(1_000)).toBe(false);
    });

    it('drops mouse input while a finger is down', () => {
        const filter = new SyntheticMouseFilter();
        filter.touchDown();
        expect(filter.isSynthetic(10_000)).toBe(true);
    });

    it('drops mouse input for 500ms after the last finger lifts', () => {
        const filter = new SyntheticMouseFilter();
        filter.touchDown();
        filter.touchUp(1_000);
        expect(filter.isSynthetic(1_000 + SYNTHETIC_MOUSE_MS - 1)).toBe(true);
        expect(filter.isSynthetic(1_000 + SYNTHETIC_MOUSE_MS)).toBe(false);
    });

    it('forgets fingers whose release was lost', () => {
        const filter = new SyntheticMouseFilter();
        filter.touchDown();
        filter.reset();
        expect(filter.isSynthetic(10_000)).toBe(false);
    });

    it('counts fingers, so lifting one of two keeps filtering', () => {
        const filter = new SyntheticMouseFilter();
        filter.touchDown();
        filter.touchDown();
        filter.touchUp(1_000);
        expect(filter.isSynthetic(5_000)).toBe(true);
        filter.touchUp(5_000);
        expect(filter.isSynthetic(5_000 + SYNTHETIC_MOUSE_MS)).toBe(false);
    });
});

describe('DoubleTap', () => {
    it('is a press close in time and place to a tap on the same zone', () => {
        const taps = new DoubleTap();
        expect(taps.completes({ x: 10, y: 10 }, 'priceAxis', 0)).toBe(false);
        taps.record({ x: 10, y: 10 }, 'priceAxis', 0);
        expect(taps.completes({ x: 14, y: 12 }, 'priceAxis', 200)).toBe(true);
    });

    it('is not two taps too far apart in time', () => {
        const taps = new DoubleTap();
        taps.record({ x: 10, y: 10 }, 'priceAxis', 0);
        expect(taps.completes({ x: 10, y: 10 }, 'priceAxis', 1_000)).toBe(false);
    });

    it('is not two taps on different zones', () => {
        const taps = new DoubleTap();
        taps.record({ x: 10, y: 10 }, 'priceAxis', 0);
        expect(taps.completes({ x: 10, y: 10 }, 'timeAxis', 100)).toBe(false);
    });

    it('is not two taps far apart on screen', () => {
        const taps = new DoubleTap();
        taps.record({ x: 10, y: 10 }, 'priceAxis', 0);
        expect(taps.completes({ x: 10, y: 200 }, 'priceAxis', 100)).toBe(false);
    });

    it('a third press starts over rather than making a second double', () => {
        const taps = new DoubleTap();
        taps.record({ x: 10, y: 10 }, 'priceAxis', 0);
        expect(taps.completes({ x: 10, y: 10 }, 'priceAxis', 100)).toBe(true);
        expect(taps.completes({ x: 10, y: 10 }, 'priceAxis', 200)).toBe(false);
    });
});

describe('pointerKind', () => {
    it('reads an empty or unknown pointer type as a mouse', () => {
        expect(pointerKind('')).toBe('mouse');
        expect(pointerKind('mouse')).toBe('mouse');
        expect(pointerKind('touch')).toBe('touch');
        expect(pointerKind('pen')).toBe('pen');
        expect(pointerKind('kinect')).toBe('mouse');
    });
});
