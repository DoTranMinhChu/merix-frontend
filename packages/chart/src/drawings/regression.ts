import type { Bar } from '../types.js';

/**
 * A least-squares fit over closes, for the regression trend tool.
 *
 * The line itself, plus the one spread of the fit: `stdev` is what a channel
 * around it would be drawn at, so this module is the whole computation and
 * nothing downstream has to know what a regression is.
 */
export interface RegressionLine {
    /** The fitted price at any bar index — not clamped to the window. */
    valueAt(index: number): number;
    /** Standard deviation of the closes from the fitted line, inside the window. */
    readonly stdev: number;
}

/**
 * Fit a line to the closes from `from` to `to`, inclusive, both clamped to
 * the data. Null when there is nothing to fit — no bars, an out-of-range
 * window, or a window of a single bar, which has a price but no slope.
 */
export function regressionLine(
    bars: readonly Bar[],
    from: number,
    to: number,
): RegressionLine | null {
    const start = Math.max(0, Math.min(from, to));
    const end = Math.min(bars.length - 1, Math.max(from, to));
    if (start >= end) return null;

    const closes = bars.slice(start, end + 1).map((bar) => bar.close);
    const n = closes.length;

    // x measured from the window's own start, so the arithmetic stays small
    // and accurate regardless of how far into the series the window sits.
    const meanX = (n - 1) / 2;
    const meanY = closes.reduce((sum, value) => sum + value, 0) / n;

    let numerator = 0;
    let denominator = 0;
    for (let i = 0; i < n; i += 1) {
        numerator += (i - meanX) * (closes[i]! - meanY);
        denominator += (i - meanX) ** 2;
    }

    // Every x identical only happens at n=1, already refused above.
    const slope = denominator === 0 ? 0 : numerator / denominator;
    const intercept = meanY - slope * meanX;

    const variance =
        closes.reduce((sum, value, i) => {
            const fitted = intercept + slope * i;
            return sum + (value - fitted) ** 2;
        }, 0) / n;

    return {
        valueAt: (index: number) => intercept + slope * (index - start),
        stdev: Math.sqrt(variance),
    };
}
