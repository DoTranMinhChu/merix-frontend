/** Tách khỏi `numbers.ts`: chỉ các ô nhập nạp chậm cần đọc số, gói chính thì không. */

/** Mọi loại khoảng trắng mà chữ dán vào có thể dùng để nhóm số. */
const SPACES = /[\s\u00a0\u202f]/gu;

function count(text: string, mark: string): number {
    return text.split(mark).length - 1;
}

/**
 * Nhóm ba chữ số: "1,300,000" hay "1 300". Nhóm đầu có một tới ba chữ số và không bắt đầu bằng 0,
 * nên "0,500" không phải là nhóm.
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
 * null khi không đọc được. Nhận cả hai dấu thập phân (`44.6`, `44,6`), và khoảng trắng để nhóm số.
 * Có cả hai dấu thì dấu sau cùng là thập phân; một dấu lặp lại nhiều lần là nhóm số. Dấu chấm đơn
 * luôn là thập phân. Dấu phẩy đơn cũng vậy, trừ khi đứng trước đúng ba chữ số: `1,574` là cách
 * trang viết 1574 (nhưng `0,500` là một nửa).
 *
 * null chứ không 0 hay NaN cho ô trống, dấu đứng một mình, dấu nhóm sai chỗ, số mũ và chữ: không
 * đoán số.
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
        // Một dấu lặp lại nhiều lần: chỉ có thể là nhóm số.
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
    // "-0" là số không: âm không sẽ in thành "-0" ở vài bộ định dạng.
    return negative && value !== 0 ? -value : value;
}
