import type { BarSeriesStore } from '../data/series-store.js';
import type { PaneLayout } from '../layout/pane-layout.js';
import type { LayerStack } from '../renderer/layer-stack.js';
import type { CrosshairPosition } from '../renderer/crosshair.js';
import type { PriceScale } from '../scales/price-scale.js';
import { DEFAULT_BAR_SPACING, type TimeScale } from '../scales/time-scale.js';
import type { EpochMs } from '../types.js';
import {
    DoubleTap,
    LONG_PRESS_SLOP,
    LongPress,
    Momentum,
    PinchTracker,
    pointerKind,
    SyntheticMouseFilter,
    VelocityTracker,
    type GestureTimers,
    type PinchStep,
    type PointerInfo,
    type PointerKind,
} from './gestures.js';

export type { PointerInfo, PointerKind } from './gestures.js';

export interface PointerPoint {
    readonly x: number;
    readonly y: number;
    /** Shift held: a drawing's angle snaps to 0/45/90 degrees (K-82). */
    readonly shift?: boolean;
    /** Ctrl, or Cmd on a Mac, held: dragging a drawing clones it (K-82). */
    readonly ctrl?: boolean;
}

/** A pane and the scale that reads prices inside it. */
export interface PaneBinding {
    readonly id: string;
    readonly priceScale: PriceScale;
}

/** Pixels a mouse click may wander before it counts as a drag. */
const CLICK_SLOP = 3;

export interface PointerIntercept {
    /** True when this gesture belongs to the interceptor rather than the chart. */
    shouldHandle(point: PointerPoint): boolean;
    /**
     * A click on ground this intercept declined.
     *
     * Declining is what lets the chart pan from empty space, but a click there
     * still means something to the drawing layer: it is how a selection ends.
     * Reported only when the pointer did not travel, so a drag that pans still
     * leaves the selection alone.
     */
    backgroundClick?(point: PointerPoint): void;
    /**
     * The press, where it went down. For a finger this arrives late — once it
     * has travelled past the slop, or as it lifts — because until then it may
     * yet be the first finger of a pinch, which must never reach the tool.
     */
    down(point: PointerPoint): void;
    move(point: PointerPoint): void;
    up(point: PointerPoint): void;
    /** The reader called it off (Escape): abandon the gesture and the tool. */
    cancel(): void;
    /**
     * The gesture was taken away mid-flight: the browser cancelled the
     * pointer, or a second finger made it a pinch. Undo what it did so far but
     * keep the tool. Falls back to `cancel` when absent.
     */
    abort?(): void;
    /**
     * A finger held still on ground this intercept claimed. Return true when
     * that meant something (a menu for the drawing under it); the rest of the
     * press is then ignored until the finger lifts.
     */
    longPress?(point: PointerPoint): boolean;
    /** Handle a key press. Return true when it was consumed. */
    key?(key: string): boolean;
    /** A secondary click landed. The chart owns what happens next. */
    contextMenu?(point: PointerPoint): void;
}

/** What the chart lets the pointer controller do to its panes. */
export interface PaneResizer {
    /**
     * The pane whose top edge is within reach of this y, if any. The reach
     * depends on what is reaching: a fingertip needs far more than a cursor.
     */
    dividerAt(y: number, pointer?: PointerKind): string | null;
    /** Move that divider by a number of pixels, positive downwards. */
    moveDivider(paneId: string, deltaY: number): void;
    /** Put the panes back to the ratios they were created with. */
    resetPanes(): void;
}

export interface PointerControllerDeps {
    readonly store: BarSeriesStore;
    readonly timeScale: TimeScale;
    readonly priceScale: PriceScale;
    readonly layout: PaneLayout;
    readonly layers: LayerStack;
    readonly mainPaneId: string;
    /** Absent on a chart whose panes are fixed. */
    readonly paneResizer?: PaneResizer;
    /**
     * Given first refusal on every pointer gesture. Drawing tools claim the
     * pointer so that drawing a trendline does not also pan the chart.
     */
    readonly intercept?: PointerIntercept;
    /** Every pane, main first. Read on demand so panes can come and go. */
    readonly panes: () => readonly PaneBinding[];
    /** Frames for the glide after a flick. Default: the global rAF. */
    readonly requestFrame?: (callback: FrameRequestCallback) => number;
    readonly cancelFrame?: (handle: number) => void;
    /**
     * Milliseconds on the `performance.now` clock, for events that do not say
     * when they happened. Default: `performance.now`.
     */
    readonly now?: () => number;
    /** Timers for the long-press. Default: the global ones. */
    readonly timers?: GestureTimers;
    /**
     * Where the crosshair's price snaps to at a bar, or null to follow the
     * pointer. The chart's magnet crosshair (K-49) answers with the nearest of
     * the bar's open, high, low and close in the price pane.
     */
    readonly snapPrice?: (paneId: string, index: number, price: number) => number | null;
}

/** One wheel event, as `WheelEvent` reports it. */
export interface WheelInput {
    readonly deltaX: number;
    readonly deltaY: number;
    /** 0 pixels (the default), 1 lines, 2 pages: `WheelEvent.deltaMode`. */
    readonly deltaMode?: number;
    readonly shiftKey?: boolean;
    /** Set by a trackpad pinch, which browsers report as a ctrl+wheel. */
    readonly ctrlKey?: boolean;
}

export type CrosshairListener = (position: CrosshairPosition | null) => void;
export type RangeListener = () => void;
export type PointerTypeListener = (type: PointerKind) => void;
export type Unsubscribe = () => void;

type DragMode = 'pan' | 'priceScale' | 'timeScale';

/** Where on the chart a point is, for what a press or a double-click there means. */
type Zone = 'plot' | 'priceAxis' | 'timeAxis' | 'divider';

/** Wheel delta is in arbitrary units; this maps it onto a smooth zoom factor. */
const WHEEL_ZOOM_SENSITIVITY = 0.0015;

/**
 * A trackpad pinch arrives as ctrl+wheel, with a delta of about
 * `-100 · ln(scale)` (Chrome). This makes spreading two fingers to twice
 * their distance show half the bars.
 */
const PINCH_WHEEL_SENSITIVITY = 0.01;

/**
 * The most one ctrl+wheel event may zoom, as a log factor (about 1.22×).
 *
 * A pinch comes as a stream of small deltas, well inside this. Ctrl with a
 * mouse wheel comes as 100 a notch, which at the pinch rate is 2.7× a
 * notch; capped, it zooms about as a plain notch does.
 */
const MAX_PINCH_WHEEL_STEP = 0.2;

/**
 * Pixels per line, for a wheel that counts in lines (Firefox: three per
 * notch). 32 makes a Firefox notch about a Chrome one (100px), which is the
 * zoom a reader moving between browsers expects (K-21).
 */
const WHEEL_LINE_PX = 32;

/** Vertical drag distance on the price axis, mapped onto a scale factor. */
const PRICE_DRAG_SENSITIVITY = 0.005;

/**
 * How fast dragging the time axis changes the bar spacing.
 *
 * Gentler than the price axis: the horizontal gutter runs the width of the
 * chart, so a gesture across it covers far more pixels than a vertical one.
 */
const TIME_DRAG_SENSITIVITY = 0.004;

const MOUSE: PointerInfo = { id: 1, type: 'mouse' };

/**
 * What the pointer is doing, by pointer. One gesture at a time: a second
 * finger turns a one-finger gesture into a pinch rather than running beside
 * it, and a mouse moving while a finger drags only hovers.
 */
type Gesture =
    | { readonly kind: 'idle' }
    /**
     * The drawing layer owns it. `delivered` once the intercept has been told
     * of the press: at once for a mouse, later for a finger (see `down`).
     */
    | {
          readonly kind: 'intercept';
          readonly pointer: PointerInfo;
          readonly pressedAt: PointerPoint;
          last: PointerPoint;
          delivered: boolean;
      }
    | {
          readonly kind: 'resize';
          readonly pointer: PointerInfo;
          readonly paneId: string;
          readonly pressedAt: PointerPoint;
          last: PointerPoint;
      }
    | {
          readonly kind: 'drag';
          readonly pointer: PointerInfo;
          readonly mode: DragMode;
          readonly zone: Zone;
          /** The pane the drag started in: its scale is the one a drag moves. */
          readonly paneId: string;
          /** Where the pointer went down, for telling a click from a drag. */
          readonly pressedAt: PointerPoint;
          last: PointerPoint;
          travelled: boolean;
      }
    /** A finger long-pressed the chart: moving it moves the crosshair. */
    | { readonly kind: 'crosshair'; readonly pointer: PointerInfo }
    /** Spent (a menu opened, an axis reset): ignore it until it lifts. */
    | { readonly kind: 'held'; readonly pointer: PointerInfo }
    /** Two fingers. Ignored when they landed on an axis. */
    | { readonly kind: 'pinch'; readonly ignored: boolean };

const IDLE: Gesture = { kind: 'idle' };

/**
 * A crosshair a finger left behind, held by what it marks rather than
 * where: the bar's time and the price, in its pane. Older history landing
 * renumbers every bar, and a scroll moves every pixel; the pin stays on
 * the bar and the price the reader chose.
 */
interface Pin {
    /** Null when it was left past the newest bar, where there is no time to hold. */
    readonly time: EpochMs | null;
    /**
     * With no time: how many bars past the newest it was left. Held in bars
     * rather than pixels, so a scroll carries it with the chart instead of
     * leaving it on a stale spot of screen (C2).
     */
    readonly beyond: number;
    readonly paneId: string;
    readonly price: number;
}

// Reached through globalThis so the package holds no bare reference to the
// frame globals, which lint forbids precisely to keep them injectable.
const defaultRequestFrame = (callback: FrameRequestCallback): number =>
    globalThis.requestAnimationFrame(callback);
const defaultCancelFrame = (handle: number): void => {
    globalThis.cancelAnimationFrame(handle);
};
const defaultNow = (): number => globalThis.performance?.now() ?? Date.now();

/**
 * Styles the controller puts on its host while attached, and why.
 *
 * `touch-action: none` is the one that matters: without it the browser takes
 * a finger's drag as a page scroll or pinch-zoom and cancels the chart's
 * pointer a few pixels in (K-16, K-17). The engine sets it so any page that
 * hosts a chart gets a chart that works under a finger.
 */
const HOST_STYLES: readonly (readonly [string, string])[] = [
    ['touch-action', 'none'],
    // A long-press is the crosshair, not a text selection or iOS's callout.
    ['user-select', 'none'],
    ['-webkit-user-select', 'none'],
    ['-webkit-touch-callout', 'none'],
];

/**
 * Translates pointer, wheel and keyboard input into scale changes and a
 * crosshair position.
 *
 * Every handler is a public method taking a plain object, so the interaction
 * logic is testable without synthesising DOM events; `attach()` only wires
 * those methods to real listeners.
 *
 * Mouse and finger read differently, after TradingView: a mouse hovers to
 * show the crosshair and drags to pan; a finger drags to pan (and glides on
 * after a flick), pinches to zoom, holds still to bring up a crosshair that
 * stays where it was lifted, and taps to select or dismiss. A pen is read as
 * a mouse: it hovers, and it is precise.
 *
 * Reading the bar under the pointer goes through the time scale and a single
 * indexed lookup — never a scan of the series. Pointer movement is the most
 * frequent event the chart handles, and anything proportional to history
 * length here is what makes a chart feel heavy with ten years of data loaded.
 */
export class PointerController {
    readonly #target: HTMLElement;
    readonly #deps: PointerControllerDeps;
    readonly #crosshairListeners = new Set<CrosshairListener>();
    readonly #pinListeners = new Set<CrosshairListener>();
    readonly #rangeListeners = new Set<RangeListener>();
    readonly #typeListeners = new Set<PointerTypeListener>();
    readonly #now: () => number;
    readonly #touches = new PinchTracker();
    readonly #longPress: LongPress;
    readonly #velocity = new VelocityTracker();
    readonly #momentum: Momentum;
    readonly #synthetic = new SyntheticMouseFilter();
    readonly #doubleTap = new DoubleTap();
    #listeners: Array<[string, EventListener]> = [];
    #savedStyles: Array<[string, string]> = [];
    #crosshair: CrosshairPosition | null = null;
    /** What a lifted finger left the crosshair on, or null when it is not pinned. */
    #pinned: Pin | null = null;
    #gesture: Gesture = IDLE;
    #pointerType: PointerKind = 'mouse';
    /** Set while a glide frame moves the view, so the glide does not stop itself. */
    #gliding = false;
    /** The host's cursor before a divider hover replaced it, or null when not hovering one. */
    #cursorBeforeDivider: string | null = null;
    #attached = false;

    constructor(target: HTMLElement, deps: PointerControllerDeps) {
        this.#target = target;
        this.#deps = deps;
        this.#now = deps.now ?? defaultNow;
        this.#longPress = new LongPress(deps.timers);
        this.#momentum = new Momentum(
            deps.requestFrame ?? defaultRequestFrame,
            deps.cancelFrame ?? defaultCancelFrame,
        );
        // Anything else moving the view ends a glide: the realtime button, a
        // linked chart, a range preset. The glide fighting them leaves the
        // reader somewhere neither meant. Bars renumbered under the view, or a
        // plot that changed width, are not a new view, and it glides on.
        deps.timeScale.onChange((cause) => {
            if (cause === 'view' && !this.#gliding) this.#momentum.stop();
        });
    }

    attach(): void {
        if (this.#attached) return;
        this.#attached = true;

        const style = this.#target.style;
        this.#savedStyles = HOST_STYLES.map(([name]) => [name, style.getPropertyValue(name)]);
        for (const [name, value] of HOST_STYLES) style.setProperty(name, value);

        const add = (
            type: string,
            handler: EventListener,
            options?: AddEventListenerOptions,
        ): void => {
            this.#target.addEventListener(type, handler, options);
            this.#listeners.push([type, handler]);
        };

        add('pointerdown', (event) => {
            const pointer = event as PointerEvent;
            const info = infoOf(pointer);
            // The secondary button is the context menu's, which has its own event.
            if (info.type !== 'touch' && pointer.button > 0) return;
            // Every drag stays the chart's until it ends, wherever it wanders: a
            // pan that strays over the sidebar must not stop dead (K-16, RESP-20).
            try {
                this.#target.setPointerCapture?.(pointer.pointerId);
            } catch {
                // A pointer the browser has already let go of; nothing to capture.
            }
            this.handlePointerDown(toPoint(pointer, this.#target), info);
        });
        add('pointermove', (event) => {
            const pointer = event as PointerEvent;
            this.handlePointerMove(toPoint(pointer, this.#target), infoOf(pointer));
        });
        add('pointerup', (event) => {
            const pointer = event as PointerEvent;
            this.handlePointerUp(toPoint(pointer, this.#target), infoOf(pointer));
        });
        add('pointercancel', (event) => {
            this.handlePointerCancel(infoOf(event as PointerEvent));
        });
        // Capture taken away without a release (an element removed, a system
        // gesture): the gesture is over as surely as on a cancel. After a normal
        // release this arrives too, and finds nothing left to end.
        add('lostpointercapture', (event) => {
            this.handlePointerCancel(infoOf(event as PointerEvent));
        });
        // A finger's movement is the chart's, all of it. touch-action stops the
        // browser scrolling, but its gesture recogniser still sees a flick and
        // treats the next tap anywhere on the page as "stop the fling",
        // swallowing that tap's click: the realtime button tapped during a
        // glide did nothing. Cancelling the touch moves keeps the browser from
        // recognising a fling at all; pointer events are unaffected.
        add(
            'touchmove',
            (event) => {
                if (event.cancelable) event.preventDefault();
            },
            { passive: false },
        );
        add('pointerleave', (event) => {
            this.handlePointerLeave(infoOf(event as PointerEvent));
        });
        add('dblclick', (event) => {
            this.handleDoubleClick(toPoint(event as MouseEvent, this.#target));
        });
        add(
            'wheel',
            (event) => {
                const wheel = event as WheelEvent;
                // The chart owns wheel input; without this the page scrolls out from
                // under the pointer, or a trackpad pinch zooms the whole page.
                wheel.preventDefault();
                this.handleWheel(toPoint(wheel, this.#target), {
                    deltaX: wheel.deltaX,
                    deltaY: wheel.deltaY,
                    deltaMode: wheel.deltaMode,
                    shiftKey: wheel.shiftKey,
                    ctrlKey: wheel.ctrlKey,
                });
            },
            { passive: false },
        );
        add(
            'contextmenu',
            (event) => {
                // The browser's own menu would cover whatever the chart wants to
                // show in its place — and on a touch screen it is what a hold opens.
                event.preventDefault();
                this.handleContextMenu(toPoint(event as MouseEvent, this.#target));
            },
            { passive: false },
        );
        add('keydown', (event) => {
            this.handleKeyDown((event as KeyboardEvent).key);
        });
    }

    detach(): void {
        for (const [type, handler] of this.#listeners) {
            this.#target.removeEventListener(type, handler);
        }
        this.#listeners = [];
        if (this.#attached) {
            for (const [name, value] of this.#savedStyles) {
                this.#target.style.setProperty(name, value);
            }
        }
        this.#savedStyles = [];
        this.#momentum.stop();
        this.#longPress.cancel();
        this.#attached = false;
    }

    crosshair(): CrosshairPosition | null {
        return this.#crosshair;
    }

    /** The crosshair a lifted finger left behind, or null. */
    pinnedCrosshair(): CrosshairPosition | null {
        return this.#pinned === null ? null : this.#crosshair;
    }

    /** What the last press came from. A finger gets bigger targets. */
    pointerType(): PointerKind {
        return this.#pointerType;
    }

    /** End a glide now, for a host whose own control is about to move the view. */
    stopMomentum(): void {
        this.#momentum.stop();
    }

    /**
     * Put a pinned crosshair away. The host's "go to the latest bar" and
     * "reset the view" are a reader starting over, and a pin left from before
     * would mark a bar that is no longer what they are looking at (C2).
     */
    clearPin(): void {
        if (this.#pinned === null) return;
        this.#clearCrosshair();
    }

    onCrosshairMove(listener: CrosshairListener): Unsubscribe {
        this.#crosshairListeners.add(listener);
        return () => this.#crosshairListeners.delete(listener);
    }

    /**
     * Fires with the position when a lifted finger pins the crosshair, again
     * whenever the pinned crosshair is redrawn somewhere else (a scroll, a
     * resize), and with null when the pin is gone (a tap, a pan, a mouse).
     */
    onCrosshairPin(listener: CrosshairListener): Unsubscribe {
        this.#pinListeners.add(listener);
        return () => this.#pinListeners.delete(listener);
    }

    onRangeChange(listener: RangeListener): Unsubscribe {
        this.#rangeListeners.add(listener);
        return () => this.#rangeListeners.delete(listener);
    }

    onPointerTypeChange(listener: PointerTypeListener): Unsubscribe {
        this.#typeListeners.add(listener);
        return () => this.#typeListeners.delete(listener);
    }

    /**
     * Put a pinned crosshair back on its bar and price after the bars or the
     * scales moved under it. The chart calls this as it draws the overlay, so
     * the line, its labels and the legend reading it agree on one bar.
     */
    reprojectPin(): void {
        const pin = this.#pinned;
        const current = this.#crosshair;
        if (pin === null || current === null) return;

        const { store, timeScale, layout, mainPaneId } = this.#deps;
        const index =
            pin.time === null ? store.length - 1 + pin.beyond : store.indexOfTime(pin.time);
        const binding = this.#deps.panes().find((pane) => pane.id === pin.paneId);
        // The bar or the pane is gone (new data, a pane closed): nothing to mark.
        if ((pin.time !== null && store.at(index)?.time !== pin.time) || binding === undefined) {
            this.#clearCrosshair();
            return;
        }

        const main = layout.paneRect(mainPaneId);
        const pane = layout.paneRect(binding.id);
        const x = main.x + timeScale.indexToX(index);
        const y = pane.y + binding.priceScale.priceToY(pin.price);
        if (index === current.index && x === current.x && y === current.y) return;

        const next: CrosshairPosition = { ...current, index, x, y };
        this.#crosshair = next;
        this.#deps.layers.markDirty('overlay');
        for (const listener of this.#crosshairListeners) listener(next);
        for (const listener of this.#pinListeners) listener(next);
    }

    handlePointerDown(point: PointerPoint, info: PointerInfo = MOUSE): void {
        const now = info.time ?? this.#now();
        if (info.type === 'mouse' && this.#synthetic.isSynthetic(now)) return;
        this.#setPointerType(info.type);
        // Any new press stops a glide: a finger on a moving chart means "stop".
        this.#momentum.stop();

        if (info.type === 'touch') {
            // The first finger on the screen while others are still tracked: their
            // releases were lost, and holding on to them would read this finger
            // as the second of a pinch.
            if (info.primary === true && this.#touches.size() > 0) this.#forgetLostTouches();
            this.#synthetic.touchDown();
            if (this.#touches.add(info.id, point)) {
                this.#beginPinch();
                return;
            }
            // A third finger, or a palm: nothing for it to do.
            if (this.#touches.size() > 1) return;
        } else if (this.#gesture.kind !== 'idle' && this.#ownedBy(info.type)) {
            // A mouse has one pointer: a press while its last gesture is still open
            // means that release never arrived. It must not lock the chart.
            this.#endGesture();
        }

        // A mouse pressed while a finger is mid-gesture only hovers.
        if (this.#gesture.kind !== 'idle') return;
        this.#beginSingle(point, info, now);
    }

    handlePointerMove(point: PointerPoint, info: PointerInfo = MOUSE): void {
        const now = info.time ?? this.#now();
        if (info.type === 'touch') {
            const step = this.#touches.move(info.id, point);
            if (this.#gesture.kind === 'pinch') {
                if (step !== null && !this.#gesture.ignored) this.#applyPinch(step);
                return;
            }
        } else if (info.type === 'mouse' && this.#synthetic.isSynthetic(now)) {
            return;
        } else if (this.#gesture.kind === 'idle') {
            // A mouse back after a finger hovers with a mouse's precision, not
            // the finger's wide targets.
            this.#setPointerType(info.type);
        }

        const gesture = this.#gesture;
        if (gesture.kind === 'idle' || gesture.kind === 'pinch') {
            // A finger that is not pressing does not exist; a mouse hovers.
            if (info.type !== 'touch') {
                this.#showDividerCursor(
                    this.#deps.paneResizer?.dividerAt(point.y, info.type) != null,
                );
                this.#updateCrosshair(point);
            }
            return;
        }
        if (!samePointer(gesture.pointer, info)) return;

        switch (gesture.kind) {
            case 'intercept':
                this.#longPress.move(point);
                gesture.last = point;
                if (!gesture.delivered) {
                    // Still possibly a tap or the start of a pinch: the tool hears
                    // nothing until the finger has really moved.
                    if (!travelled(gesture.pressedAt, point, info.type)) return;
                    gesture.delivered = true;
                    this.#deps.intercept?.down(gesture.pressedAt);
                }
                this.#deps.intercept?.move(point);
                if (info.type !== 'touch') this.#updateCrosshair(point);
                return;

            case 'resize':
                this.#deps.paneResizer?.moveDivider(gesture.paneId, point.y - gesture.last.y);
                gesture.last = point;
                if (info.type !== 'touch') this.#updateCrosshair(point);
                return;

            case 'crosshair':
                this.#updateCrosshair(point);
                return;

            case 'held':
                return;

            case 'drag':
                this.#longPress.move(point);
                if (!gesture.travelled && travelled(gesture.pressedAt, point, info.type)) {
                    gesture.travelled = true;
                    // Any pan puts a pinned crosshair away: it marks a bar that has
                    // just slid out from under it.
                    if (info.type === 'touch') this.#clearCrosshair();
                }
                this.#applyDrag(gesture, point);
                gesture.last = point;
                if (info.type === 'touch') this.#velocity.add(point, now);
                else this.#updateCrosshair(point);
                return;
        }
    }

    handlePointerUp(point?: PointerPoint, info: PointerInfo = MOUSE): void {
        const now = info.time ?? this.#now();
        if (info.type === 'touch') {
            if (!this.#touches.has(info.id)) return;
            this.#touches.remove(info.id);
            this.#synthetic.touchUp(now);
            if (this.#gesture.kind === 'pinch') {
                this.#afterPinch(now);
                return;
            }
        } else if (info.type === 'mouse' && this.#synthetic.isSynthetic(now)) {
            return;
        }

        const gesture = this.#gesture;
        if (gesture.kind === 'idle' || gesture.kind === 'pinch') return;
        if (!samePointer(gesture.pointer, info)) return;
        this.#longPress.cancel();
        this.#gesture = IDLE;

        switch (gesture.kind) {
            case 'intercept':
                if (point === undefined) return;
                // A finger that never travelled is a tap: the tool hears all of it now.
                if (!gesture.delivered) this.#deps.intercept?.down(gesture.pressedAt);
                this.#deps.intercept?.up(point);
                return;

            case 'crosshair':
                // Lifting leaves it where it is, so the legend and Data window keep
                // reading that bar: on a phone the finger is what hid them.
                this.#pin();
                return;

            case 'drag':
                if (!gesture.travelled) {
                    // A tap on empty chart puts a pinned crosshair away and ends the
                    // selection, as a click does.
                    if (info.type === 'touch') {
                        this.#clearCrosshair();
                        if (gesture.zone !== 'plot')
                            this.#doubleTap.record(gesture.pressedAt, gesture.zone, now);
                    }
                    if (point !== undefined) this.#deps.intercept?.backgroundClick?.(point);
                } else if (info.type === 'touch' && gesture.mode === 'pan') {
                    this.#glide(now);
                }
                return;

            case 'resize':
                // A divider tap that went nowhere may be the first of a double-tap;
                // it is not a background click, since the selection has nothing to
                // do with the boundary.
                if (
                    info.type === 'touch' &&
                    !travelled(gesture.pressedAt, point ?? gesture.last, 'touch')
                ) {
                    this.#doubleTap.record(gesture.pressedAt, 'divider', now);
                }
                return;

            case 'held':
                return;
        }
    }

    /**
     * The browser took the pointer back. Ends the gesture as a release would,
     * except that a drawing in progress is abandoned rather than committed and
     * nothing glides on.
     */
    handlePointerCancel(info: PointerInfo = MOUSE): void {
        const now = info.time ?? this.#now();
        if (info.type === 'touch') {
            if (!this.#touches.has(info.id)) return;
            this.#touches.remove(info.id);
            this.#synthetic.touchUp(now);
            if (this.#gesture.kind === 'pinch') {
                this.#afterPinch(now);
                return;
            }
        }

        const gesture = this.#gesture;
        if (gesture.kind === 'idle' || gesture.kind === 'pinch') return;
        if (!samePointer(gesture.pointer, info)) return;
        if (gesture.kind === 'crosshair') {
            this.#longPress.cancel();
            this.#gesture = IDLE;
            this.#pin();
            return;
        }
        this.#endGesture();
    }

    handleContextMenu(point: PointerPoint): void {
        // On a touch screen the browser sends this for a held finger. The
        // long-press has already decided what a hold means.
        if (this.#synthetic.isSynthetic(this.#now())) return;

        // A secondary click is neither a drag nor a draw: abandon whatever
        // gesture was in flight so the menu is not acting mid-stroke.
        this.#endGesture();
        this.#deps.intercept?.contextMenu?.(point);
    }

    /**
     * A double-click, by where it lands: the price axis goes back to
     * autoscale, the time axis to the default bar spacing at the latest bar,
     * a divider to the panes' default heights. The plot itself does nothing:
     * a double-click there is too easily two clicks.
     */
    handleDoubleClick(point: PointerPoint): void {
        // After two taps the browser sends one of these; the taps were handled.
        if (this.#synthetic.isSynthetic(this.#now())) return;
        this.#resetZone(this.#zoneAt(point, 'mouse'), point);
    }

    /**
     * The pointer left the chart. A mouse that is not dragging takes its
     * crosshair with it. A drag keeps going (the pointer is captured), and a
     * finger's leaving is just its lifting: neither clears anything.
     */
    handlePointerLeave(info: PointerInfo = MOUSE): void {
        if (info.type === 'touch') return;
        const gesture = this.#gesture;
        if (gesture.kind !== 'idle') {
            // A press that went off the chart went somewhere: releasing it is not
            // a click on the background, wherever it comes back to.
            if (gesture.kind === 'drag') gesture.travelled = true;
            return;
        }
        this.#showDividerCursor(false);
        this.#clearCrosshair();
    }

    handleKeyDown(key: string): void {
        if (this.#deps.intercept?.key?.(key) === true) return;

        if (key === 'Escape') {
            if (this.#gesture.kind === 'intercept') this.#gesture = IDLE;
            this.#deps.intercept?.cancel();
            this.#clearCrosshair();
        }
    }

    /**
     * A wheel or trackpad. A vertical wheel zooms about the pointer, as it
     * always has; a sideways swipe, or Shift with any wheel, pans; a trackpad
     * pinch (ctrl+wheel) zooms at a rate matched to the fingers.
     */
    handleWheel(point: PointerPoint, wheel: WheelInput): void {
        this.#momentum.stop();
        const { timeScale, layout, mainPaneId } = this.#deps;
        const pane = layout.paneRect(mainPaneId);

        // Lines (Firefox) and pages are put into pixels, so every browser zooms
        // at the same rate for the same notch.
        const unit =
            wheel.deltaMode === 1
                ? WHEEL_LINE_PX
                : wheel.deltaMode === 2
                  ? Math.max(1, pane.height)
                  : 1;
        const dx = wheel.deltaX * unit;
        const dy = wheel.deltaY * unit;

        if (wheel.shiftKey === true || Math.abs(dx) > Math.abs(dy)) {
            // Shift turns a vertical wheel sideways; some browsers have already
            // done so and report it as deltaX.
            const amount = Math.abs(dx) >= Math.abs(dy) ? dx : dy;
            if (amount === 0) return;
            timeScale.pan(amount);
        } else {
            if (dy === 0) return;
            const exponent =
                wheel.ctrlKey === true
                    ? Math.max(
                          -MAX_PINCH_WHEEL_STEP,
                          Math.min(MAX_PINCH_WHEEL_STEP, dy * PINCH_WHEEL_SENSITIVITY),
                      )
                    : dy * WHEEL_ZOOM_SENSITIVITY;
            // Watching the newest bar, a zoom holds the right edge so it stays in
            // view (and the go-to-realtime control stays away); anywhere else it
            // zooms about the pointer.
            if (timeScale.isAtLatest(this.#deps.store.length, 1))
                timeScale.stretchBy(Math.exp(exponent));
            else timeScale.zoom(point.x - pane.x, Math.exp(exponent));
        }

        this.#invalidateContent();
        this.#emitRangeChange();
        this.#updateCrosshair(point);
    }

    // ------------------------------------------------------------- gestures

    #beginSingle(point: PointerPoint, info: PointerInfo, now: number): void {
        const zone = this.#zoneAt(point, info.type);

        // A second tap on an axis or divider is its reset, as a double-click is.
        if (
            info.type === 'touch' &&
            zone !== 'plot' &&
            this.#doubleTap.completes(point, zone, now)
        ) {
            this.#resetZone(zone, point);
            this.#gesture = { kind: 'held', pointer: info };
            return;
        }

        const intercept = this.#deps.intercept;
        if (intercept !== undefined && intercept.shouldHandle(point)) {
            // A finger's press waits (see PointerIntercept.down); a mouse's is
            // the start of whatever it does.
            const delivered = info.type !== 'touch';
            this.#gesture = {
                kind: 'intercept',
                pointer: info,
                pressedAt: point,
                last: point,
                delivered,
            };
            if (delivered) intercept.down(point);
            else this.#longPress.start(point, () => this.#onInterceptLongPress());
            return;
        }

        // A divider takes precedence over panning: the grab zone is inside a pane,
        // and a drag that starts there is meant for the boundary, not the bars.
        if (zone === 'divider') {
            const paneId = this.#deps.paneResizer?.dividerAt(point.y, info.type) ?? null;
            if (paneId !== null) {
                this.#gesture = {
                    kind: 'resize',
                    pointer: info,
                    paneId,
                    pressedAt: point,
                    last: point,
                };
                return;
            }
        }

        // The time axis stretches the bars; the price axis scales the prices;
        // anywhere else pans.
        this.#gesture = {
            kind: 'drag',
            pointer: info,
            mode: zone === 'timeAxis' ? 'timeScale' : zone === 'priceAxis' ? 'priceScale' : 'pan',
            zone,
            // Dragging the axis beside the volume pane must scale that pane, not
            // the price pane the pointer is nowhere near.
            paneId: this.#paneAt(point.y).id,
            pressedAt: point,
            last: point,
            travelled: false,
        };

        if (info.type === 'touch') {
            this.#velocity.reset();
            this.#velocity.add(point, now);
            // Holding still on the chart itself brings up the crosshair. On an axis
            // a hold means nothing: there is no bar there to read.
            if (zone === 'plot') this.#longPress.start(point, () => this.#enterCrosshair());
        }
    }

    #enterCrosshair(): void {
        const gesture = this.#gesture;
        if (gesture.kind !== 'drag' || gesture.travelled) return;
        this.#gesture = { kind: 'crosshair', pointer: gesture.pointer };
        this.#updateCrosshair(gesture.last);
    }

    #onInterceptLongPress(): void {
        const gesture = this.#gesture;
        if (gesture.kind !== 'intercept') return;
        if (this.#deps.intercept?.longPress?.(gesture.last) === true) {
            this.#gesture = { kind: 'held', pointer: gesture.pointer };
        }
    }

    /** A second finger landed: whatever the first was doing becomes a pinch. */
    #beginPinch(): void {
        this.#longPress.cancel();
        const gesture = this.#gesture;
        // Two fingers still pan and zoom with a tool armed, and a half-made shape
        // goes rather than being finished by a pinch. The first finger never
        // reached the tool (its press waits), so nothing was committed by it.
        if (gesture.kind === 'intercept') this.#abortIntercept();
        if (gesture.kind === 'crosshair') this.#clearCrosshair();

        const midpoint = this.#touches.midpoint();
        const ignored = midpoint === null || this.#axisAt(midpoint) !== null;
        if (!ignored) this.#clearCrosshair();
        this.#gesture = { kind: 'pinch', ignored };
    }

    #applyPinch(step: PinchStep): void {
        const { timeScale, layout, mainPaneId } = this.#deps;
        const pane = layout.paneRect(mainPaneId);
        // Zoom about where the fingers were, then follow where they went: the bar
        // under the fingers stays under them.
        timeScale.zoom(step.anchorX - pane.x, step.ratio);
        if (step.dx !== 0) timeScale.pan(-step.dx);
        this.#invalidateContent();
        this.#emitRangeChange();
    }

    /** One of a pinch's fingers lifted. One left behind carries on panning. */
    #afterPinch(now: number): void {
        // A third finger lifting leaves the pair pinching.
        if (this.#touches.active()) return;

        const pinch = this.#gesture;
        const [left] = this.#touches.remaining();
        if (left === undefined) {
            this.#gesture = IDLE;
            return;
        }

        const pointer: PointerInfo = { id: left.id, type: 'touch' };
        if (pinch.kind === 'pinch' && pinch.ignored) {
            this.#gesture = { kind: 'held', pointer };
            return;
        }
        this.#gesture = {
            kind: 'drag',
            pointer,
            mode: 'pan',
            zone: 'plot',
            paneId: this.#paneAt(left.point.y).id,
            pressedAt: left.point,
            last: left.point,
            travelled: true,
        };
        this.#velocity.reset();
        this.#velocity.add(left.point, now);
    }

    /** The flick a finger lifted with, carried on and slowed by friction. */
    #glide(now: number): void {
        const speed = this.#velocity.velocity(now).x;
        this.#momentum.start(speed, (dx) => {
            const { timeScale } = this.#deps;
            const before = timeScale.visibleLogicalRange().from;
            this.#gliding = true;
            try {
                timeScale.pan(-dx);
            } finally {
                this.#gliding = false;
            }
            // Clamped at the end of the data: the glide stops there rather than
            // spinning on against the edge (C3).
            if (timeScale.visibleLogicalRange().from === before) return false;
            this.#invalidateContent();
            this.#emitRangeChange();
            return true;
        });
    }

    /** Whether the gesture in flight belongs to a pointer of this kind. */
    #ownedBy(type: PointerKind): boolean {
        const gesture = this.#gesture;
        return 'pointer' in gesture && gesture.pointer.type === type;
    }

    /** Drop the gesture in flight, undoing a drawing it had started. */
    #endGesture(): void {
        this.#longPress.cancel();
        const gesture = this.#gesture;
        if (gesture.kind === 'intercept' && gesture.delivered) this.#abortIntercept();
        this.#gesture = IDLE;
    }

    /** Forget fingers whose releases never arrived, and anything they were doing. */
    #forgetLostTouches(): void {
        this.#touches.reset();
        this.#synthetic.reset();
        if (this.#gesture.kind === 'pinch' || this.#ownedBy('touch')) this.#endGesture();
    }

    #abortIntercept(): void {
        const intercept = this.#deps.intercept;
        if (intercept?.abort !== undefined) intercept.abort();
        else intercept?.cancel();
    }

    #resetZone(zone: Zone, point: PointerPoint): void {
        switch (zone) {
            case 'divider':
                this.#deps.paneResizer?.resetPanes();
                return;
            case 'priceAxis':
                this.#paneAt(point.y).priceScale.setAutoScale(true);
                break;
            case 'timeAxis':
                this.#resetBarSpacing();
                break;
            case 'plot':
                return;
        }
        this.#invalidateContent();
        this.#emitRangeChange();
    }

    /** The default bar spacing, with the newest bar at the right edge. */
    #resetBarSpacing(): void {
        const { timeScale, store } = this.#deps;
        const width = timeScale.width();
        if (width <= 0 || store.length === 0) return;
        timeScale.setVisibleLogicalRange({ from: 0, to: width / DEFAULT_BAR_SPACING });
        timeScale.scrollToLatest(store.length);
    }

    #applyDrag(gesture: Extract<Gesture, { kind: 'drag' }>, point: PointerPoint): void {
        const previous = gesture.last;
        if (gesture.mode === 'pan') {
            // Dragging right reveals older bars, so the viewport moves the other way.
            this.#deps.timeScale.pan(-(point.x - previous.x));
            // Prices follow a vertical drag only once the reader has taken the
            // scale off autoscale; an auto scale re-fits every frame anyway, and a
            // finger's wobble must not knock it into manual (K-23).
            const scale = this.#bindingFor(gesture.paneId).priceScale;
            if (!scale.isAutoScaled()) scale.panBy(point.y - previous.y);
        } else if (gesture.mode === 'timeScale') {
            // Dragging left squeezes more bars in, which is the direction both
            // reference products use and the one that feels like pulling history
            // toward you.
            this.#deps.timeScale.stretchBy(
                Math.exp(-(point.x - previous.x) * TIME_DRAG_SENSITIVITY),
            );
        } else {
            const binding = this.#bindingFor(gesture.paneId);
            const pane = this.#deps.layout.paneRect(binding.id);
            const factor = Math.exp((point.y - previous.y) * PRICE_DRAG_SENSITIVITY);
            binding.priceScale.scaleBy(factor, previous.y - pane.y);
        }

        this.#invalidateContent();
        this.#emitRangeChange();
    }

    // ------------------------------------------------------------ crosshair

    #updateCrosshair(point: PointerPoint): void {
        const { store, timeScale, layout, mainPaneId } = this.#deps;

        // Moving the crosshair is the end of its pin.
        this.#unpin();

        if (store.length === 0) {
            this.#clearCrosshair();
            return;
        }

        // The index comes from the main pane's horizontal transform, which every
        // pane shares. The price comes from whichever pane the pointer is in:
        // reading the main scale down in the volume pane extrapolates a price far
        // outside the visible range and prints it as though it were real.
        const main = layout.paneRect(mainPaneId);
        const binding = this.#paneAt(point.y);
        const pane = layout.paneRect(binding.id);

        const index = Math.round(timeScale.xToIndex(point.x - main.x));
        const bar = store.at(index);

        const read = binding.priceScale.yToPrice(point.y - pane.y);
        const snapped = this.#deps.snapPrice?.(binding.id, index, read) ?? null;
        const next: CrosshairPosition = {
            paneId: binding.id,
            index,
            time: bar?.time ?? null,
            price: snapped ?? read,
            x: point.x,
            y: snapped === null ? point.y : pane.y + binding.priceScale.priceToY(snapped),
        };

        const previous = this.#crosshair;
        if (
            previous !== null &&
            previous.index === next.index &&
            previous.paneId === next.paneId &&
            previous.x === next.x &&
            previous.y === next.y
        ) {
            return;
        }

        this.#crosshair = next;
        this.#deps.layers.markDirty('overlay');
        for (const listener of this.#crosshairListeners) listener(next);
    }

    #clearCrosshair(): void {
        this.#unpin();
        if (this.#crosshair === null) return;
        this.#crosshair = null;
        this.#deps.layers.markDirty('overlay');
        for (const listener of this.#crosshairListeners) listener(null);
    }

    #pin(): void {
        const position = this.#crosshair;
        if (position === null || this.#pinned !== null) return;
        this.#pinned = {
            time: position.time,
            beyond: position.index - (this.#deps.store.length - 1),
            paneId: position.paneId,
            price: position.price,
        };
        for (const listener of this.#pinListeners) listener(position);
    }

    #unpin(): void {
        if (this.#pinned === null) return;
        this.#pinned = null;
        for (const listener of this.#pinListeners) listener(null);
    }

    // ---------------------------------------------------------------- where

    /** What a press at this point is on. A divider first: it lies inside a pane. */
    #zoneAt(point: PointerPoint, pointer: PointerKind): Zone {
        if (this.#deps.paneResizer?.dividerAt(point.y, pointer) != null) return 'divider';
        return this.#axisAt(point) ?? 'plot';
    }

    /** The axis gutter under a point, or null over the plot. */
    #axisAt(point: PointerPoint): 'priceAxis' | 'timeAxis' | null {
        const main = this.#deps.layout.paneRect(this.#deps.mainPaneId);
        // Outside the plot's columns is a price gutter, whichever side it is on,
        // and the corner where the gutters meet counts as the price axis.
        if (point.x < main.x || point.x >= main.x + main.width) return 'priceAxis';
        if (point.y >= this.#deps.layout.timeAxisRect().y) return 'timeAxis';
        return null;
    }

    /** The pane whose rect contains `y`, falling back to the main pane. */
    #paneAt(y: number): PaneBinding {
        for (const binding of this.#deps.panes()) {
            const rect = this.#deps.layout.paneRect(binding.id);
            if (y >= rect.y && y <= rect.y + rect.height) return binding;
        }
        return this.#bindingFor(this.#deps.mainPaneId);
    }

    #bindingFor(id: string): PaneBinding {
        const panes = this.#deps.panes();
        return panes.find((pane) => pane.id === id) ?? panes[0]!;
    }

    #setPointerType(type: PointerKind): void {
        if (this.#pointerType === type) return;
        this.#pointerType = type;
        for (const listener of this.#typeListeners) listener(type);
    }

    /** `row-resize` over a divider, and whatever the host had otherwise. */
    #showDividerCursor(on: boolean): void {
        const style = this.#target.style;
        if (on && this.#cursorBeforeDivider === null) {
            this.#cursorBeforeDivider = style.cursor;
            style.cursor = 'row-resize';
        } else if (!on && this.#cursorBeforeDivider !== null) {
            style.cursor = this.#cursorBeforeDivider;
            this.#cursorBeforeDivider = null;
        }
    }

    /**
     * The content moved, so everything anchored to it repaints.
     *
     * Drawings included: they are anchored to bars, and leaving their layer
     * alone pins them to the screen while the chart slides underneath. A
     * pinned crosshair too, which follows its bar.
     */
    #invalidateContent(): void {
        this.#deps.layers.markDirty('series');
        this.#deps.layers.markDirty('grid');
        this.#deps.layers.markDirty('drawings');
        if (this.#pinned !== null) this.#deps.layers.markDirty('overlay');
    }

    #emitRangeChange(): void {
        for (const listener of this.#rangeListeners) listener();
    }
}

function toPoint(
    event: {
        clientX: number;
        clientY: number;
        shiftKey?: boolean;
        ctrlKey?: boolean;
        metaKey?: boolean;
    },
    target: HTMLElement,
): PointerPoint {
    const bounds = target.getBoundingClientRect();
    return {
        x: event.clientX - bounds.left,
        y: event.clientY - bounds.top,
        // Only when held, so a plain point stays the plain {x, y} it always was.
        ...(event.shiftKey === true ? { shift: true } : {}),
        ...(event.ctrlKey === true || event.metaKey === true ? { ctrl: true } : {}),
    };
}

function infoOf(event: PointerEvent): PointerInfo {
    return {
        id: typeof event.pointerId === 'number' ? event.pointerId : MOUSE.id,
        type: pointerKind(event.pointerType ?? ''),
        primary: event.isPrimary === true,
        // Zero where an environment does not stamp events: read as "now" then.
        ...(event.timeStamp > 0 ? { time: event.timeStamp } : {}),
    };
}

function samePointer(a: PointerInfo, b: PointerInfo): boolean {
    return a.id === b.id && a.type === b.type;
}

/**
 * Whether a press has become a drag. A mouse is precise, so a few pixels
 * will do; a fingertip is never still, so it gets the long-press slop.
 */
function travelled(from: PointerPoint, to: PointerPoint, pointer: PointerKind): boolean {
    if (pointer === 'touch') return Math.hypot(to.x - from.x, to.y - from.y) >= LONG_PRESS_SLOP;
    return Math.abs(to.x - from.x) + Math.abs(to.y - from.y) > CLICK_SLOP;
}
