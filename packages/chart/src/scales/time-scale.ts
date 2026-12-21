import type { LogicalRange } from '../types.js';

export interface TimeScaleOptions {
    /** Narrowest bar spacing in CSS pixels. Reached by zooming out. */
    readonly minBarSpacing?: number;
    /** Widest bar spacing in CSS pixels. Reached by zooming in. */
    readonly maxBarSpacing?: number;
    /**
     * How many bars the series holds, read on demand. Given, a pan or zoom
     * stops while `MIN_VISIBLE_BARS` are still on screen at either end of the
     * data; left out, the view is unbounded.
     */
    readonly barCount?: () => number;
}

/**
 * Bars that stay on screen however far a reader pans past either end of the
 * data, as TradingView keeps them: a blank chart with a −1…1 axis is not a
 * place anyone means to go, and there is no landmark in it to find the way
 * back from (K-35).
 */
export const MIN_VISIBLE_BARS = 5;

/**
 * Pixels per bar a chart goes back to when its time axis is reset — the
 * spacing TradingView opens a chart at.
 */
export const DEFAULT_BAR_SPACING = 6;

const DEFAULT_MIN_BAR_SPACING = 0.5;
const DEFAULT_MAX_BAR_SPACING = 120;

/**
 * Horizontal transform between bar index and pixel.
 *
 * Positions are in logical index space, never wall-clock time, so a weekend,
 * holiday or trading halt is simply an index that does not exist and takes no
 * horizontal space. Fractional indices are meaningful, for smooth panning and
 * zooming between bars.
 */
export type ScaleChangeListener = (cause: TimeScaleChange) => void;

/**
 * Why the transform changed: the view moved (a pan, a zoom, a reset, a
 * programmatic scroll), the plot changed width, or the bars were renumbered
 * under an unchanged view (older history prepended). A glide stops for the
 * first and carries on through the others.
 */
export type TimeScaleChange = 'view' | 'width' | 'renumber';

/** The most of the viewport a right margin may take, so it cannot push every bar off screen. */
const MAX_MARGIN_SHARE = 0.4;

export class TimeScale {
    #width = 0;
    #from = 0;
    #to = 1;
    readonly #minBarSpacing: number;
    readonly #maxBarSpacing: number;
    readonly #barCount: (() => number) | null;
    readonly #listeners = new Set<ScaleChangeListener>();

    /** Notifies when the transform changes. The chart subscribes to this to repaint automatically. */
    onChange(listener: ScaleChangeListener): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    #emitChange(cause: TimeScaleChange = 'view'): void {
        for (const listener of this.#listeners) listener(cause);
    }

    constructor(options: TimeScaleOptions = {}) {
        this.#minBarSpacing = options.minBarSpacing ?? DEFAULT_MIN_BAR_SPACING;
        this.#maxBarSpacing = options.maxBarSpacing ?? DEFAULT_MAX_BAR_SPACING;
        this.#barCount = options.barCount ?? null;
    }

    /** Width of the plot area in CSS pixels, excluding the price axis gutter. */
    setWidth(px: number): void {
        if (!Number.isFinite(px) || px < 0) {
            throw new RangeError(
                `TimeScale width must be a finite non-negative number, received ${px}`,
            );
        }
        if (this.#width === px) return;
        this.#width = px;
        this.#emitChange('width');
    }

    width(): number {
        return this.#width;
    }

    /**
     * Show a range of bars. When the spacing limits cannot fit it exactly, the
     * `anchor` edge is the one kept: the left by default, the right for a
     * frame that ends at the newest bar (a range preset), whose point is the
     * present.
     */
    setVisibleLogicalRange(range: LogicalRange, anchor: 'left' | 'right' = 'left'): void {
        const span = range.to - range.from;
        if (!Number.isFinite(span) || span <= 0) {
            throw new RangeError(`TimeScale visible range span must be positive, received ${span}`);
        }
        if (anchor === 'right') this.#reframe(span, range.to, this.#width);
        else this.#reframe(span, range.from, 0);
    }

    visibleLogicalRange(): LogicalRange {
        return { from: this.#from, to: this.#to };
    }

    /** Pixels per bar. Zero when there is no width to divide — a collapsed container. */
    barSpacing(): number {
        const span = this.#to - this.#from;
        return this.#width > 0 && span > 0 ? this.#width / span : 0;
    }

    indexToX(index: number): number {
        return (index - this.#from) * this.barSpacing();
    }

    xToIndex(x: number): number {
        const spacing = this.barSpacing();
        return spacing > 0 ? this.#from + x / spacing : this.#from;
    }

    /** Scale the visible span by `factor` about `anchorX`. The index under the anchor pixel does not move. */
    zoom(anchorX: number, factor: number): void {
        if (!Number.isFinite(factor) || factor <= 0) {
            throw new RangeError(`TimeScale zoom factor must be positive, received ${factor}`);
        }
        const anchorIndex = this.xToIndex(anchorX);
        this.#reframe((this.#to - this.#from) * factor, anchorIndex, anchorX);
    }

    /**
     * Shift the viewport by `deltaPx`. Positive moves toward newer bars;
     * content slides left. Stops at the data's ends (see `MIN_VISIBLE_BARS`),
     * and a pan that cannot move is no change at all.
     */
    pan(deltaPx: number): void {
        const spacing = this.barSpacing();
        if (spacing <= 0) return;
        const deltaIndex = this.#clampShift(deltaPx / spacing);
        if (deltaIndex === 0) return;
        this.#from += deltaIndex;
        this.#to += deltaIndex;
        this.#emitChange();
    }

    /**
     * How far the window may actually move by `delta` bars without leaving
     * fewer than `MIN_VISIBLE_BARS` on screen at either end of the data.
     *
     * A window already past a limit (a programmatic frame) may move back
     * toward the data but no further out.
     */
    #clampShift(delta: number): number {
        const limits = this.#limits(this.#to - this.#from);
        if (limits === null) return delta;
        const { minFrom, maxFrom } = limits;
        if (delta > 0) return Math.max(0, Math.min(delta, maxFrom - this.#from));
        if (delta < 0) return Math.min(0, Math.max(delta, minFrom - this.#from));
        return 0;
    }

    /** Where the left edge may sit for a window of `span` bars, or null when unbounded. */
    #limits(span: number): { minFrom: number; maxFrom: number } | null {
        const count = this.#barCount?.() ?? 0;
        if (count <= 0) return null;
        const keep = Math.min(MIN_VISIBLE_BARS, count, span);
        // The newest `keep` bars still in view at the right; the oldest at the left.
        return { minFrom: keep - 1 - span, maxFrom: count - keep };
    }

    /** Pull a freshly computed window back inside the limits, keeping its span. */
    #clampFrom(from: number, span: number): number {
        const limits = this.#limits(span);
        if (limits === null) return from;
        return Math.min(limits.maxFrom, Math.max(limits.minFrom, from));
    }

    /**
     * Shift the visible window by bar indices. `"renumber"` when it is
     * following older history being prepended, so the same bars stay on screen.
     */
    shiftBy(deltaIndex: number, cause: TimeScaleChange = 'view'): void {
        if (deltaIndex === 0) return;
        this.#from += deltaIndex;
        this.#to += deltaIndex;
        this.#emitChange(cause);
    }

    /** Whether the newest bar is on screen at the right edge, within half a bar of where `scrollToLatest` puts it. */
    isAtLatest(barCount: number, slack = 0.5): boolean {
        if (barCount <= 0) return true;
        const span = this.#to - this.#from;
        const target = barCount - 1 + this.#effectiveMargin(span);
        return Math.abs(this.#to - target) <= slack;
    }

    /** Frame the whole series. */
    fitContent(barCount: number): void {
        if (barCount <= 0) return;
        this.setVisibleLogicalRange({ from: 0, to: Math.max(1, barCount - 1) });
    }

    /** Put the newest bar at the right edge (or `rightMargin` bars short of it), keeping the current span. */
    scrollToLatest(barCount: number): void {
        if (barCount <= 0) return;
        const span = this.#to - this.#from;
        this.#to = barCount - 1 + this.#effectiveMargin(span);
        this.#from = this.#to - span;
        this.#emitChange();
    }

    /** Bars of empty space kept between the newest bar and the axis. Capped at a share of the viewport when applied. */
    setRightMargin(bars: number): void {
        if (!Number.isFinite(bars) || bars < 0) {
            throw new RangeError(
                `TimeScale right margin must be a non-negative number, got ${bars}`,
            );
        }
        if (this.#rightMargin === bars) return;
        this.#rightMargin = bars;
        this.#emitChange();
    }

    rightMargin(): number {
        return this.#rightMargin;
    }

    #effectiveMargin(span: number): number {
        if (span <= 0) return 0;
        return Math.min(this.#rightMargin, span * MAX_MARGIN_SHARE);
    }

    /** Centre the viewport on one bar, keeping the current span. */
    centerOn(index: number): void {
        const span = this.#to - this.#from;
        this.#from = index - span / 2;
        this.#to = this.#from + span;
        this.#emitChange();
    }

    /** Put bar `index` at the left edge, keeping the current span. */
    scrollToIndex(index: number): void {
        const span = this.#to - this.#from;
        if (this.#from === index) return;
        this.#from = index;
        this.#to = index + span;
        this.#emitChange();
    }

    /** Change the bar spacing, holding the right edge still. */
    stretchBy(factor: number): void {
        if (!Number.isFinite(factor) || factor <= 0) {
            throw new RangeError(`TimeScale stretch factor must be positive, received ${factor}`);
        }
        this.#reframe((this.#to - this.#from) * factor, this.#to, this.#width);
    }

    /** Re-derive the range from a span and a fixed (index, pixel) pair, applying the spacing limits. */
    #rightMargin = 0;

    #reframe(span: number, anchorIndex: number, anchorX: number): void {
        const limited = this.#limitSpan(span);
        const spacing = this.#width > 0 ? this.#width / limited : 0;
        const anchorOffset = spacing > 0 ? anchorX / spacing : 0;
        // A zoom out at the edge of the data would otherwise swing the window
        // past it, with nothing to see but the axis.
        const nextFrom = this.#clampFrom(anchorIndex - anchorOffset, limited);
        const nextTo = nextFrom + limited;
        if (nextFrom === this.#from && nextTo === this.#to) return;
        this.#from = nextFrom;
        this.#to = nextTo;
        this.#emitChange();
    }

    #limitSpan(span: number): number {
        // With no width, spacing is undefined and the limits cannot be meaningfully applied.
        if (this.#width <= 0) return span;
        const spacing = this.#width / span;
        if (spacing > this.#maxBarSpacing) return this.#width / this.#maxBarSpacing;
        if (spacing < this.#minBarSpacing) return this.#width / this.#minBarSpacing;
        return span;
    }
}
