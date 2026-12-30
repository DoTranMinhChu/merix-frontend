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
export const writeNumber = (value: number, locale: string): string =>
    value.toLocaleString(locale, { useGrouping: false, maximumFractionDigits: 20 });

/** Vài bàn phím số của điện thoại không có dấu trừ. */
export const keypad = ({ above = -1, min = above }: Bounds, whole: boolean) =>
    min < 0 ? 'text' : whole ? 'numeric' : 'decimal';

/** Có `step` thì về đúng nấc, tính từ `min`, như ô số của trình duyệt; không thì cộng trừ 1. */
function stepped(value: number, by: 1 | -1, { min, max, step }: Bounds): number {
    const base = min ?? 0;
    if (step === undefined)
        return Math.min(max ?? Infinity, Math.max(min ?? -Infinity, value + by));
    const at = (value - base) / step;
    const near = Math.round(at);
    const next = Math.abs(at - near) < 1e-6 ? near + by : by > 0 ? Math.ceil(at) : Math.floor(at);
    const last = max === undefined ? Infinity : Math.floor((max - base) / step + 1e-6);
    return base + Math.min(last, Math.max(min === undefined ? -Infinity : 0, next)) * step;
}

/**
 * Số sau khi bấm mũi tên lên hay xuống; `null` là phím khác. `value`: khi chữ trong ô không đọc được.
 *
 * Viết số ấy vào ô rồi phát `input`, như ô số của trình duyệt: nơi nào nghe người dùng sửa thì nghe
 * được cả mũi tên.
 */
export function stepKey(
    event: KeyboardEvent & { currentTarget: HTMLInputElement },
    value: number,
    bounds: Bounds,
    locale: string,
): number | null {
    const by = event.key === 'ArrowUp' ? 1 : event.key === 'ArrowDown' ? -1 : null;
    if (by === null || event.altKey || event.ctrlKey || event.metaKey) return null;
    event.preventDefault();
    const field = event.currentTarget;
    const now = parseNumber(field.value, locale) ?? value;
    // shortcut: 12 chữ số, để bỏ số lẻ rác của phép cộng; giá trị và nấc cần nhiều hơn thì mũi tên
    // đứng yên (1234567 với nấc 0,000001), gõ vẫn được. Có chỉ báo như thế thì làm tròn theo nấc.
    const next = Number(stepped(now, by, bounds).toPrecision(12));
    field.value = writeNumber(next, locale);
    field.dispatchEvent(new Event('input', { bubbles: true }));
    return next;
}
