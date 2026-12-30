/**
 * Ô số bằng ô chữ: `type="number"` đọc dấu thập phân theo ngôn ngữ của trình duyệt chứ không theo
 * trang, nên "0,3" ở trình duyệt tiếng Anh thành 3 mà không báo lỗi. Chữ đọc bằng `parseNumber`; ở đây
 * là phần còn lại mà ô số từng cho: cách viết, bàn phím điện thoại và phím mũi tên.
 */
import { parseNumber } from '../i18n/numbers';

interface Bounds {
    readonly min?: number;
    /** Cận dưới không lấy. */
    readonly above?: number;
    readonly max?: number;
    readonly step?: number | undefined;
}

/** Viết để `parseNumber` đọc lại đúng số ấy, nên không chia nghìn. */
export const writeNumber = (value: number): string =>
    value.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 });

/** Chữ của ô viết lại thành số đã hiểu ("1,250" thành "1250"), để thấy nó được đọc là bao nhiêu. */
export const echoNumber = (text: string): string => {
    const value = parseNumber(text);
    return value === null ? text : writeNumber(value);
};

/** Vài bàn phím số của điện thoại không có dấu trừ. */
export const keypad = ({ above = -1, min = above }: Bounds, whole: boolean) =>
    min < 0 ? 'text' : whole ? 'numeric' : 'decimal';

/** Số chữ số lẻ, kể cả của số viết kiểu `1e-7`. */
function decimals(value: number): number {
    const [digits = '', exponent = '0'] = String(value).split('e');
    return Math.max(0, (digits.split('.')[1]?.length ?? 0) - Number(exponent));
}

/** Bỏ số lẻ rác của phép cộng: kết quả không có nhiều chữ số lẻ hơn các số đã cộng. */
const tidy = (value: number, ...from: number[]) =>
    Number(value.toFixed(Math.min(100, Math.max(...from.map(decimals)))));

/** Có `step` thì về đúng nấc, tính từ `min`, như ô số của trình duyệt; không thì cộng trừ 1. */
function stepped(value: number, by: 1 | -1, { min, max, step }: Bounds): number {
    const base = min ?? 0;
    if (step === undefined)
        return Math.min(max ?? Infinity, Math.max(min ?? -Infinity, tidy(value + by, value)));
    const at = (value - base) / step;
    const near = Math.round(at);
    const next = Math.abs(at - near) < 1e-6 ? near + by : by > 0 ? Math.ceil(at) : Math.floor(at);
    const last = max === undefined ? Infinity : Math.floor((max - base) / step + 1e-6);
    const steps = Math.min(last, Math.max(min === undefined ? -Infinity : 0, next));
    return tidy(base + steps * step, base, step);
}

/**
 * Số sau khi bấm mũi tên lên hay xuống; `null` là phím khác. `value`: khi chữ trong ô không đọc được.
 *
 * Viết số ấy vào ô rồi phát `input`, như ô số của trình duyệt: nơi nào nghe người dùng sửa thì nghe
 * được cả mũi tên. `read`: khi ô đọc chữ theo cách riêng.
 */
export function stepKey(
    event: KeyboardEvent & { currentTarget: HTMLInputElement },
    value: number,
    bounds: Bounds,
    read = parseNumber,
): number | null {
    const by = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : null;
    if (by === null || event.altKey || event.ctrlKey || event.metaKey) return null;
    event.preventDefault();
    const field = event.currentTarget;
    const next = stepped(read(field.value) ?? value, by, bounds);
    field.value = writeNumber(next);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    return next;
}
