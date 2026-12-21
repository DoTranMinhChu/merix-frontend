/** UTC epoch milliseconds. The only time representation the engine accepts. */
export type EpochMs = number;

/**
 * One price bar.
 *
 * `isClosed` distinguishes a settled bar from one still forming. The distinction
 * reaches the indicator runtime, because look-ahead prevention depends on it.
 */
export interface Bar {
    readonly time: EpochMs;
    readonly open: number;
    readonly high: number;
    readonly low: number;
    readonly close: number;
    readonly volume?: number;
    readonly isClosed: boolean;
}

/**
 * A range in bar-index space, not in time.
 *
 * Positioning is by logical index throughout the engine so that weekends,
 * public holidays and trading halts leave the axis evenly spaced instead of
 * stretching it. Fractional values are meaningful: they address positions
 * between bars, which is what smooth panning and zooming produce.
 */
export interface LogicalRange {
    readonly from: number;
    readonly to: number;
}

/** A single plotted value. `null` means "no value here" — a gap, not a zero. */
export interface DataPoint {
    readonly time: EpochMs;
    readonly value: number | null;
}

/** An inclusive price span. */
export interface PriceRange {
    readonly min: number;
    readonly max: number;
}

/** How the main price series is drawn. */
export type ChartSeriesType = 'candlestick' | 'bar' | 'line' | 'area';

/** A rectangle in CSS pixels, relative to the chart container's top-left. */
export interface Rect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
