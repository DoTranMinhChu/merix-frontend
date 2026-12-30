// Chép nguyên từ broker_intelligence `frontend/src/i18n/numbers.ts` ở commit `750b1eb`.
/**
 * Numbers the way a reader writes and reads them.
 *
 * `Number("1.300,5")` is `NaN` and `Number("")` is `0`: the first refuses a
 * Vietnamese broker's price and the second invents one nobody typed. Every
 * box that takes a price, a level or an indicator input reads through
 * {@link parseNumber}, and every number shown beside a label goes out through
 * {@link formatNumber}, so the two stay each other's inverse per locale.
 */

export { parseNumber } from './parseNumber';

export interface FormatNumberOptions {
    /**
     * Exact number of fraction digits, truncated to an integer and kept within
     * 0..20 (Intl throws outside it). Omitted: Intl's default (up to 3).
     * Ignored for a compact figure, which always has at most one.
     */
    readonly precision?: number;
    /**
     * Shorten |v| ≥ 1e6 to the locale's compact form ("100,7 Tr", "100.7M"),
     * with one fraction digit. Smaller values are written in full.
     */
    readonly compact?: boolean;
}

/** Below this a compact figure would hide digits a reader can still take in. */
const COMPACT_FROM = 1_000_000;

const formatCache = new Map<string, Intl.NumberFormat>();

function formatter(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
    // Building an Intl.NumberFormat is far dearer than using one, and legends
    // format on every crosshair move.
    const key = `${locale}|${JSON.stringify(options)}`;
    let cached = formatCache.get(key);
    if (cached === undefined) {
        cached = new Intl.NumberFormat(locale, options);
        formatCache.set(key, cached);
    }
    return cached;
}

/**
 * Write a number in the reader's locale. A dash for NaN and infinities: a
 * blank cell reads as "still loading", "NaN" as a crash.
 */
export function formatNumber(
    value: number,
    locale: string,
    options: FormatNumberOptions = {},
): string {
    if (!Number.isFinite(value)) return '—';
    if (options.compact === true && Math.abs(value) >= COMPACT_FROM) {
        return formatter(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(value);
    }
    const precision =
        options.precision === undefined || !Number.isFinite(options.precision)
            ? undefined
            : Math.min(20, Math.max(0, Math.trunc(options.precision)));
    return formatter(
        locale,
        precision === undefined
            ? {}
            : { minimumFractionDigits: precision, maximumFractionDigits: precision },
    ).format(value);
}
