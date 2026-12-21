import type { Rect } from '../types.js';

/** Width of the price axis gutter, in CSS pixels. */
export const PRICE_AXIS_WIDTH = 64;

/** Height of the time axis strip, in CSS pixels. */
export const TIME_AXIS_HEIGHT = 28;

/** Gap drawn between stacked panes, in CSS pixels. */
export const PANE_SEPARATOR = 1;

/**
 * The price pane's floor on a short chart (WP-17): the lesser of this many
 * pixels and this share of the plot. A phone on its side with three
 * indicators otherwise kept a 120px price pane for 140px of oscillators.
 * Only for the panes' own heights: a split the reader dragged is theirs.
 */
const MAIN_FLOOR_HEIGHT = 160;
const MAIN_FLOOR_SHARE = 0.6;

/**
 * Which edge the price axis occupies.
 *
 * Left is what a desk moving from another product expects; both is what a
 * reader comparing a long chart against two levels wants, since the price
 * they are watching is as likely to be on one edge as the other.
 */
export const PRICE_AXIS_PLACEMENTS = ['right', 'left', 'both'] as const;

export type PriceAxisPlacement = (typeof PRICE_AXIS_PLACEMENTS)[number];

export interface PaneSpec {
    readonly id: string;
    /** Relative share of the available plot height. Normalised against the other panes. */
    readonly heightRatio: number;
}

export interface Size {
    readonly width: number;
    readonly height: number;
}

/**
 * Divides the chart surface into panes, axis gutters and separators.
 *
 * Everything this returns is in **CSS pixels**. The device pixel ratio appears
 * in exactly one place — `backingSize()`, which the renderer uses to size the
 * canvas backing store before applying a single scale transform. Keeping the
 * ratio out of the rects is what stops it leaking into hit-testing, scales and
 * drawing maths, where a factor of 2 or 3 would be invisible until someone
 * opened the chart on a retina display.
 */
export class PaneLayout {
    #cssWidth = 0;
    #cssHeight = 0;
    #dpr = 1;
    #panes: readonly PaneSpec[] = [];
    #placement: PriceAxisPlacement = 'right';
    /** A series wants a scale of its own on the left: a right-hand axis grows a left one. */
    #secondary = false;
    #axisWidth = PRICE_AXIS_WIDTH;
    #mainFloor = true;

    setPanes(specs: readonly PaneSpec[]): void {
        const seen = new Set<string>();
        for (const spec of specs) {
            if (seen.has(spec.id)) {
                throw new RangeError(`PaneLayout received a duplicate pane id: ${spec.id}`);
            }
            seen.add(spec.id);

            if (!Number.isFinite(spec.heightRatio) || spec.heightRatio <= 0) {
                throw new RangeError(
                    `PaneLayout pane "${spec.id}" needs a positive height ratio, received ${spec.heightRatio}`,
                );
            }
        }
        this.#panes = [...specs];
    }

    setSize(cssWidth: number, cssHeight: number, dpr: number): void {
        if (
            !Number.isFinite(cssWidth) ||
            !Number.isFinite(cssHeight) ||
            cssWidth < 0 ||
            cssHeight < 0
        ) {
            throw new RangeError(
                `PaneLayout size must be finite and non-negative, received ${cssWidth}x${cssHeight}`,
            );
        }
        if (!Number.isFinite(dpr) || dpr <= 0) {
            throw new RangeError(`PaneLayout device pixel ratio must be positive, received ${dpr}`);
        }

        this.#cssWidth = cssWidth;
        this.#cssHeight = cssHeight;
        this.#dpr = dpr;
    }

    devicePixelRatio(): number {
        return this.#dpr;
    }

    /** Canvas backing-store size in device pixels, rounded to whole pixels. */
    backingSize(): Size {
        return {
            width: Math.round(this.#cssWidth * this.#dpr),
            height: Math.round(this.#cssHeight * this.#dpr),
        };
    }

    /**
     * False when the surface is too small to draw anything meaningful — a chart
     * created inside a collapsed panel, or one whose container has not been laid
     * out yet. Callers skip the frame rather than dividing by zero.
     */
    isRenderable(): boolean {
        return (
            this.#cssWidth > this.#axisWidth &&
            this.#cssHeight > TIME_AXIS_HEIGHT &&
            this.#availableHeight() > 0
        );
    }

    paneRect(id: string): Rect {
        const index = this.#panes.findIndex((pane) => pane.id === id);
        if (index === -1) {
            throw new RangeError(`PaneLayout has no pane with id "${id}"`);
        }

        const heights = this.#heights();
        let y = 0;
        for (let i = 0; i < index; i += 1) y += heights[i]! + PANE_SEPARATOR;

        return { x: this.#leftGutter(), y, width: this.#plotWidth(), height: heights[index]! };
    }

    /** Whether the price pane keeps its floor: off once the reader sized the panes. */
    setMainFloor(on: boolean): void {
        this.#mainFloor = on;
    }

    /** Whether the price pane is at its floor right now, the others shortened for it. */
    floored(): boolean {
        const heights = this.#heights();
        const available = this.#availableHeight();
        return (
            heights.length > 1 &&
            heights[0]! !== (available * this.#panes[0]!.heightRatio) / this.#totalRatio()
        );
    }

    /**
     * Each pane's height by its ratio, except that the first (the prices)
     * never drops under its floor: the others give up height in proportion.
     */
    #heights(): number[] {
        const available = this.#availableHeight();
        const totalRatio = this.#totalRatio();
        const heights = this.#panes.map((pane) => (available * pane.heightRatio) / totalRatio);
        const floor = Math.min(MAIN_FLOOR_HEIGHT, available * MAIN_FLOOR_SHARE);
        if (!this.#mainFloor || heights.length < 2 || heights[0]! >= floor) return heights;
        const others = available - heights[0]!;
        const scale = (available - floor) / others;
        return heights.map((height, index) => (index === 0 ? floor : height * scale));
    }

    /**
     * Widen (or narrow) the price gutter to fit its labels.
     *
     * Floored at the default: a gutter that shrank to fit "1.2" would make the
     * plot change width every time the price crossed a digit.
     */
    setPriceAxisWidth(width: number): void {
        if (!Number.isFinite(width)) return;
        this.#axisWidth = Math.max(PRICE_AXIS_WIDTH, Math.ceil(width));
    }

    priceAxisWidth(): number {
        return this.#axisWidth;
    }

    setPriceAxisPlacement(placement: PriceAxisPlacement): void {
        this.#placement = placement;
    }

    priceAxisPlacement(): PriceAxisPlacement {
        return this.#placement;
    }

    setSecondaryAxis(on: boolean): void {
        this.#secondary = on;
    }

    secondaryAxis(): boolean {
        return this.#secondary;
    }

    /** The gutters in use: the reader's placement, plus a left one a series asked for. */
    #effective(): PriceAxisPlacement {
        return this.#secondary && this.#placement === 'right' ? 'both' : this.#placement;
    }

    /** The left-hand gutter, or null when the axis does not use that edge. */
    leftPriceAxisRect(paneId: string): Rect | null {
        if (this.#effective() === 'right') return null;
        const pane = this.paneRect(paneId);
        return {
            x: 0,
            y: pane.y,
            width: Math.min(this.#axisWidth, this.#cssWidth),
            height: pane.height,
        };
    }

    /**
     * The right-hand gutter.
     *
     * It stays the price axis even when the placement is `left`: callers that
     * draw or hit-test one axis want the one that is there, and asking them to
     * pick between two rects per call is how a region check ends up checking
     * the wrong edge.
     */
    priceAxisRect(paneId: string): Rect {
        const pane = this.paneRect(paneId);
        const width = Math.min(this.#axisWidth, this.#cssWidth);
        return {
            x: this.#effective() === 'left' ? 0 : this.#leftGutter() + this.#plotWidth(),
            y: pane.y,
            width,
            height: pane.height,
        };
    }

    timeAxisRect(): Rect {
        return {
            // Under the plot, wherever the price axis is: a time axis running under
            // the gutter would label pixels that hold no bars.
            x: this.#leftGutter(),
            y: Math.max(0, this.#cssHeight - TIME_AXIS_HEIGHT),
            width: this.#plotWidth(),
            height: Math.min(TIME_AXIS_HEIGHT, this.#cssHeight),
        };
    }

    #leftGutter(): number {
        if (this.#effective() === 'right') return 0;
        return Math.min(this.#axisWidth, this.#cssWidth);
    }

    #gutters(): number {
        return this.#effective() === 'both' ? 2 * this.#axisWidth : this.#axisWidth;
    }

    /**
     * What is left for the plot.
     *
     * Floored at zero: a phone-width chart with both gutters would otherwise
     * have a plot of negative width, and every coordinate derived from it would
     * be nonsense rather than merely cramped.
     */
    #plotWidth(): number {
        return Math.max(0, this.#cssWidth - this.#gutters());
    }

    /** Plot height left for panes once the time axis and the separators are removed. */
    #availableHeight(): number {
        const plotHeight = Math.max(0, this.#cssHeight - TIME_AXIS_HEIGHT);
        const separators = Math.max(0, this.#panes.length - 1) * PANE_SEPARATOR;
        return Math.max(0, plotHeight - separators);
    }

    #totalRatio(): number {
        const total = this.#panes.reduce((sum, pane) => sum + pane.heightRatio, 0);
        return total > 0 ? total : 1;
    }
}
