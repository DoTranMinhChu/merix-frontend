// Dựa trên broker_intelligence `frontend/src/i18n/numbers.ts` ở commit `750b1eb`; đã sửa: một luật cho
// mọi ngôn ngữ, vì trang viết số một kiểu (`44.60`, `1,574.46`).
/** Tách khỏi `numbers.ts`: chỉ các ô nhập nạp chậm cần đọc số, gói chính của `/chart` thì không. */

/** Spaces of every width a paste groups digits with. */
const SPACES = /[\s\u00a0\u202f]/gu;

function count(text: string, mark: string): number {
    return text.split(mark).length - 1;
}

/**
 * Digits split into groups of three: "1,300,000" or "1 300". The first group
 * has one to three digits and no leading zero, so "0,500" is not a grouping.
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
 * Both decimal marks are read (`44.6`, `44,6`), and spaces as grouping. When
 * both marks appear, the last one is the decimal; one mark several times is
 * grouping. A lone point is always the decimal. A lone comma is the decimal
 * too, except before exactly three digits: `1,574` is how the site itself
 * writes 1574 (but `0,500` is a half, no grouped number starts with 0).
 *
 * Null, not zero or NaN, for empty input, a bare sign, a misplaced group mark,
 * exponents and words: a guessed number is worse than a refused one when
 * somebody is about to trade on it.
 */
export function parseNumber(text: string): number | null {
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
    } else if (/^[1-9]\d{0,2},\d{3}$/u.test(body)) {
        group = ',';
    } else if (dots + commas === 1) {
        decimal = dots === 1 ? '.' : ',';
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
