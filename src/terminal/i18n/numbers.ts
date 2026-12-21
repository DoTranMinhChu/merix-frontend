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

interface Marks {
    readonly group: string;
    readonly decimal: string;
}

const marksCache = new Map<string, Marks>();

/** The grouping and decimal marks a locale prints, as Intl reports them. */
function marksOf(locale: string): Marks {
    const cached = marksCache.get(locale);
    if (cached !== undefined) return cached;

    let group = ',';
    let decimal = '.';
    try {
        for (const part of new Intl.NumberFormat(locale).formatToParts(1000.5)) {
            if (part.type === 'group') group = part.value;
            if (part.type === 'decimal') decimal = part.value;
        }
    } catch {
        // An unknown locale tag: English marks, the same fallback as t().
    }
    const marks = { group, decimal };
    marksCache.set(locale, marks);
    return marks;
}

/** Spaces of every width a locale (or a paste from one) groups digits with. */
const SPACES = /[\s\u00a0\u202f]/gu;

function count(text: string, mark: string): number {
    return text.split(mark).length - 1;
}

/**
 * Digits split into groups of three: "1.300.000" or "1 300". The first group
 * has one to three digits and no leading zero, so "0.500" is not a grouping.
 */
function readGroupedInteger(text: string, group: string | null): string | null {
    const spaced = text.replace(SPACES, ' ');
    const parts = (group === null ? spaced : spaced.split(group).join(' ')).split(' ');
    if (parts.length === 1) return /^\d*$/u.test(text) ? text : null;
    const [first, ...rest] = parts;
    if (!/^[1-9]\d{0,2}$/u.test(first!)) return null;
    if (!rest.every((part) => /^\d{3}$/u.test(part))) return null;
    return parts.join('');
}

/**
 * Read a number the reader typed, or null when it is not one.
 *
 * Accepts both decimal marks in either locale (`1300.5`, `1300,5`), each
 * locale's grouped form (`1.300,5` in vi, `1,300.5` in en) and spaces as
 * grouping. When both marks appear, the last one is the decimal. A lone mark
 * is grouping only when it is the locale's group mark followed by exactly
 * three digits — `21.500` is twenty-one thousand five hundred in vi and
 * twenty-one and a half in en, which is what each reader means by it.
 *
 * Null, not zero or NaN, for empty input, a bare sign, a misplaced group mark,
 * exponents and words: a guessed number is worse than a refused one when
 * somebody is about to trade on it.
 */
export function parseNumber(text: string, locale: string): number | null {
    const match = /^([+\-\u2212])?(.*)$/su.exec(text.trim());
    const negative = match?.[1] === '-' || match?.[1] === '\u2212';
    const body = match?.[2] ?? '';
    if (!/^[\d.,\s\u00a0\u202f]+$/u.test(body)) return null;

    const dots = count(body, '.');
    const commas = count(body, ',');
    let decimal: string | null = null;
    let group: string | null = null;

    if (dots > 0 && commas > 0) {
        decimal = body.lastIndexOf('.') > body.lastIndexOf(',') ? '.' : ',';
        group = decimal === '.' ? ',' : '.';
        if (count(body, decimal) !== 1) return null;
    } else if (dots + commas > 1) {
        // One mark, several times: it can only be grouping.
        group = dots > 0 ? '.' : ',';
    } else if (dots + commas === 1) {
        const mark = dots === 1 ? '.' : ',';
        const [before, after] = body.split(mark) as [string, string];
        const grouping =
            mark === marksOf(locale).group &&
            /^[1-9]\d{0,2}$/u.test(before) &&
            /^\d{3}$/u.test(after);
        if (grouping) group = mark;
        else decimal = mark;
    }

    let integer = body;
    let fraction = '';
    if (decimal !== null) {
        const at = body.indexOf(decimal);
        integer = body.slice(0, at);
        fraction = body.slice(at + 1);
        if (!/^\d+$/u.test(fraction)) return null;
    }

    const digits = readGroupedInteger(integer, group);
    if (digits === null || digits.length + fraction.length === 0) return null;

    const value = Number(`${digits === '' ? '0' : digits}.${fraction === '' ? '0' : fraction}`);
    if (!Number.isFinite(value)) return null;
    // "-0" is zero; a minus zero would print as "-0" in some formatters.
    return negative && value !== 0 ? -value : value;
}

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
