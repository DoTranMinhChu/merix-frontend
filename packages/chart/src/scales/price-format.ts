/** The most decimals a price is ever printed with. */
const MAX_DECIMALS = 8;

/**
 * How many decimals to print a price with: the axis precision, or more when
 * the price itself carries more.
 *
 * A price is data, and rounding data on the way to the screen invents a
 * number: a feed that prints 131.23 for an instrument configured at one
 * decimal would read 131.2 on the axis and 131.23 in the legend, two "last"
 * prices on one screen. Levels the chart makes up itself — the crosshair's,
 * the grid's — have no such digits to keep and use the precision as it is.
 */
export function priceDecimals(price: number, precision: number): number {
    if (!Number.isFinite(price)) return precision;
    for (let decimals = precision; decimals < MAX_DECIMALS; decimals += 1) {
        const scaled = price * 10 ** decimals;
        // Binary fractions are never quite the decimal: 1312 * 0.1 is
        // 131.20000000000002, which is still a price on the 0.1 grid.
        const tolerance = Math.max(1e-7, Math.abs(scaled) * 1e-12);
        if (Math.abs(scaled - Math.round(scaled)) < tolerance) return decimals;
    }
    return MAX_DECIMALS;
}
