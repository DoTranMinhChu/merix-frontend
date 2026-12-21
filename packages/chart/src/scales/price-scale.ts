import type { PriceRange } from '../types.js';

export interface PriceScaleOptions {
    /** Share of the pane height kept clear above the highest price. */
    readonly topMarginRatio?: number;
    /** Share of the pane height kept clear below the lowest price. */
    readonly bottomMarginRatio?: number;
}

export const DEFAULT_MARGIN_RATIO = 0.1;

/** Used when there is no data to scale to. Finite and non-degenerate, so transforms stay valid. */
const EMPTY_RANGE: PriceRange = { min: -1, max: 1 };

/** A flat range is widened by this share of its own magnitude, with an absolute floor. */
const FLAT_RANGE_RATIO = 0.005;
const FLAT_RANGE_FLOOR = 1e-6;

/** Smallest span a scale may hold, relative to its own magnitude. */
const MIN_SPAN_RATIO = 1e-9;
const MIN_SPAN_FLOOR = 1e-9;

function expandIfFlat(range: PriceRange): PriceRange {
    if (range.max > range.min) return range;
    const centre = (range.min + range.max) / 2;
    const half = Math.max(Math.abs(centre) * FLAT_RANGE_RATIO, FLAT_RANGE_FLOOR);
    return { min: centre - half, max: centre + half };
}

/**
 * Vertical transform between price and pixel.
 *
 * The axis is inverted (a higher price is a smaller y), and margins keep the
 * extremes off the pane edges. Handles two degenerate cases without dividing
 * by a zero span: no data to scale to, and a window whose prices are all
 * identical (a halted symbol, or a single bar).
 */
export type ScaleChangeListener = () => void;

/**
 * How the axis is read. All four lay the candles out identically —
 * `percentage` and `indexed` only change the numbers printed beside them.
 */
export const PRICE_SCALE_MODES = ['linear', 'logarithmic', 'percentage', 'indexed'] as const;

export type PriceScaleMode = (typeof PRICE_SCALE_MODES)[number];

export class PriceScale {
    #height = 0;
    #min = EMPTY_RANGE.min;
    #max = EMPTY_RANGE.max;
    #autoScale = true;
    #mode: PriceScaleMode = 'linear';
    #inverted = false;
    #locked = false;
    /** What percentage and indexed modes are measured from (the first visible bar's close). Null until set. */
    #baseline: number | null = null;
    readonly #listeners = new Set<ScaleChangeListener>();
    #topMarginRatio = DEFAULT_MARGIN_RATIO;
    #bottomMarginRatio = DEFAULT_MARGIN_RATIO;

    constructor(options: PriceScaleOptions = {}) {
        this.#applyMargins(
            options.topMarginRatio ?? DEFAULT_MARGIN_RATIO,
            options.bottomMarginRatio ?? DEFAULT_MARGIN_RATIO,
        );
    }

    /**
     * Change the breathing room above and below the plot.
     *
     * A pane's scale outlives the layers on it, so a volume layer that becomes
     * the pane's base must be able to drop the bottom margin without replacing
     * the scale other code already holds.
     */
    setMargins(topMarginRatio: number, bottomMarginRatio: number): void {
        const changed =
            topMarginRatio !== this.#topMarginRatio ||
            bottomMarginRatio !== this.#bottomMarginRatio;
        this.#applyMargins(topMarginRatio, bottomMarginRatio);
        if (changed) for (const listener of this.#listeners) listener();
    }

    #applyMargins(top: number, bottom: number): void {
        const total = top + bottom;
        if (!Number.isFinite(total) || top < 0 || bottom < 0) {
            throw new RangeError('PriceScale margin ratios must be finite and non-negative');
        }
        if (total >= 1) {
            throw new RangeError(
                `PriceScale margin ratios must leave room to draw, received ${total} of the height`,
            );
        }
        this.#topMarginRatio = top;
        this.#bottomMarginRatio = bottom;
    }

    /** Notifies when the transform changes, so the chart can repaint without being told to. */
    onChange(listener: ScaleChangeListener): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    /**
     * The single write path for the range.
     *
     * Only emits on an actual change, to avoid triggering an endless chain of
     * redraws when autoscaling runs during a draw.
     */
    #setRange(min: number, max: number): void {
        if (min === this.#min && max === this.#max) return;
        this.#min = min;
        this.#max = max;
        for (const listener of this.#listeners) listener();
    }

    setHeight(px: number): void {
        if (!Number.isFinite(px) || px < 0) {
            throw new RangeError(
                `PriceScale height must be a finite non-negative number, received ${px}`,
            );
        }
        if (this.#height === px) return;
        this.#height = px;
        for (const listener of this.#listeners) listener();
    }

    height(): number {
        return this.#height;
    }

    isAutoScaled(): boolean {
        return this.#autoScale;
    }

    /**
     * Hand the range back to the data, or take it over. Announced like any
     * other change: a chart that only learned of it on the next pointer move
     * left "auto" lit over a scale still squashed by hand (K-33).
     */
    setAutoScale(on: boolean): void {
        if (this.#autoScale === on) return;
        this.#autoScale = on;
        for (const listener of this.#listeners) listener();
    }

    /** Offer a data-derived range. Ignored while the scale is under manual control. */
    autoScaleTo(range: PriceRange | null): void {
        if (this.#locked || !this.#autoScale) return;

        if (range === null) {
            this.#setRange(EMPTY_RANGE.min, EMPTY_RANGE.max);
            return;
        }

        if (!Number.isFinite(range.min) || !Number.isFinite(range.max) || range.max < range.min) {
            throw new RangeError(
                `PriceScale range must be finite with max >= min, received ${range.min}..${range.max}`,
            );
        }

        const expanded = expandIfFlat(range);
        this.#setRange(expanded.min, expanded.max);
    }

    setManualRange(min: number, max: number): void {
        if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) {
            throw new RangeError(
                `PriceScale manual range must be finite with max > min, received ${min}..${max}`,
            );
        }
        this.#autoScale = false;
        this.#setRange(min, max);
    }

    visibleRange(): PriceRange {
        return { min: this.#min, max: this.#max };
    }

    /** What was asked for. */
    mode(): PriceScaleMode {
        return this.#mode;
    }

    /** What is actually in use: falls back to linear if the range reaches zero or below, where log has no value. */
    effectiveMode(): PriceScaleMode {
        return this.#mode === 'logarithmic' && this.#min > 0 && this.#max > this.#min
            ? 'logarithmic'
            : 'linear';
    }

    setMode(mode: PriceScaleMode): void {
        if (this.#mode === mode) return;
        this.#mode = mode;
        for (const listener of this.#listeners) listener();
    }

    /** Flip a pixel about the plot's middle when the axis is inverted. */
    #flip(y: number): number {
        if (!this.#inverted) return y;
        return 2 * this.#plotTop() + this.#plotHeight() - y;
    }

    /** Prices outside the visible range map outside the plot area rather than clamping. */
    priceToY(price: number): number {
        return this.#flip(this.#priceToYUpright(price));
    }

    yToPrice(y: number): number {
        return this.#yToPriceUpright(this.#flip(y));
    }

    #priceToYUpright(price: number): number {
        const plotHeight = this.#plotHeight();
        if (plotHeight <= 0) return this.#plotTop();

        if (this.effectiveMode() === 'logarithmic') {
            const span = Math.log(this.#max) - Math.log(this.#min);
            if (span <= 0) return this.#plotTop();
            // A price at or below zero has no logarithm; map it below the pane.
            if (price <= 0) return this.#plotTop() + plotHeight * 2;
            return this.#plotTop() + ((Math.log(this.#max) - Math.log(price)) / span) * plotHeight;
        }

        const span = this.#max - this.#min;
        if (span <= 0) return this.#plotTop();
        return this.#plotTop() + ((this.#max - price) / span) * plotHeight;
    }

    #yToPriceUpright(y: number): number {
        const plotHeight = this.#plotHeight();
        if (plotHeight <= 0) return (this.#min + this.#max) / 2;

        if (this.effectiveMode() === 'logarithmic') {
            const span = Math.log(this.#max) - Math.log(this.#min);
            if (span <= 0) return (this.#min + this.#max) / 2;
            return Math.exp(Math.log(this.#max) - ((y - this.#plotTop()) / plotHeight) * span);
        }

        const span = this.#max - this.#min;
        if (span <= 0) return (this.#min + this.#max) / 2;
        return this.#max - ((y - this.#plotTop()) / plotHeight) * span;
    }

    /** Scale the price span about `anchorY`, keeping the price under that pixel fixed. Disables autoscale. */
    scaleBy(factor: number, anchorY: number): void {
        if (!Number.isFinite(factor) || factor <= 0) {
            throw new RangeError(`PriceScale scale factor must be positive, received ${factor}`);
        }

        if (this.#locked) return;
        this.#autoScale = false;

        // Floor the span so repeated zoom-in cannot collapse it toward zero.
        const centre = (this.#min + this.#max) / 2;
        const minSpan = Math.max(Math.abs(centre) * MIN_SPAN_RATIO, MIN_SPAN_FLOOR);
        const newSpan = Math.max(minSpan, (this.#max - this.#min) * factor);
        const plotHeight = this.#plotHeight();

        if (plotHeight <= 0) {
            this.#setRange(centre - newSpan / 2, centre + newSpan / 2);
            return;
        }

        const anchorPrice = this.yToPrice(anchorY);
        const anchorRatio = (anchorY - this.#plotTop()) / plotHeight;
        const nextMax = anchorPrice + anchorRatio * newSpan;
        this.#setRange(nextMax - newSpan, nextMax);
    }

    /**
     * Slide the range so the content moves `deltaY` pixels, positive downwards,
     * as a drag does. Disables autoscale.
     *
     * Read through `yToPrice` rather than as a price delta, so the same pixel
     * shift holds on a logarithmic or inverted axis: the price now at the top
     * edge is whatever sat `deltaY` above it.
     */
    panBy(deltaY: number): void {
        if (this.#locked || !Number.isFinite(deltaY) || deltaY === 0) return;
        if (this.#plotHeight() <= 0) return;
        this.#autoScale = false;

        const top = this.yToPrice(this.#plotTop() - deltaY);
        const bottom = this.yToPrice(this.#plotTop() + this.#plotHeight() - deltaY);
        this.#setRange(Math.min(top, bottom), Math.max(top, bottom));
    }

    /** Turn the axis over, for someone reading a short. */
    setInverted(inverted: boolean): void {
        if (this.#inverted === inverted) return;
        this.#inverted = inverted;
        for (const listener of this.#listeners) listener();
    }

    isInverted(): boolean {
        return this.#inverted;
    }

    /** Stop the axis moving on its own (autoscaling); a manually set range still applies. */
    setLocked(locked: boolean): void {
        if (this.#locked === locked) return;
        this.#locked = locked;
        if (locked) this.#autoScale = false;
        for (const listener of this.#listeners) listener();
    }

    isLocked(): boolean {
        return this.#locked;
    }

    /** What percentage and indexed measure from — the window's first close. */
    setBaseline(baseline: number | null): void {
        if (this.#baseline === baseline) return;
        this.#baseline = baseline;
        for (const listener of this.#listeners) listener();
    }

    baseline(): number | null {
        return this.#baseline;
    }

    /** The number to print beside a price, in the current mode. Null if there is no baseline to measure from. */
    labelFor(price: number): number | null {
        if (this.#mode !== 'percentage' && this.#mode !== 'indexed') return price;

        const baseline = this.#baseline;
        if (baseline === null || baseline === 0) return null;

        const ratio = price / baseline;
        return this.#mode === 'indexed' ? ratio * 100 : (ratio - 1) * 100;
    }

    #plotTop(): number {
        return this.#height * this.#topMarginRatio;
    }

    #plotHeight(): number {
        return this.#height * (1 - this.#topMarginRatio - this.#bottomMarginRatio);
    }
}
