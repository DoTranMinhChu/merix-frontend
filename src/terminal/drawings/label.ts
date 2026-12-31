import { TEXT_KINDS, type Drawing, type DrawingKind } from '@merix/chart';
import type { Locale } from '@core/i18n';
import { formatNumber } from '../i18n/numbers';
import { drawingName } from './names';

/** Các loại đánh dấu thời gian, không phải giá: giá của điểm neo không có nghĩa. */
const TIME_ONLY: ReadonlySet<DrawingKind> = new Set<DrawingKind>([
    'vertical',
    'fibTimeZone',
    'dateRange',
]);

/**
 * Tên người dùng đặt, chữ của ghi chú, hay các mức giá mà đường đi qua, để phân biệt các hình cùng
 * loại.
 */
export function drawingLabel(drawing: Drawing, locale: Locale): string {
    if (drawing.name !== undefined) return drawing.name;
    const text = drawing.text?.trim() ?? '';
    if (TEXT_KINDS.has(drawing.kind) && text !== '') return text;

    const name = drawingName(drawing.kind, locale);
    const first = drawing.anchors[0];
    const last = drawing.anchors.at(-1);
    // Ghi chú chưa có chữ thì chỉ là "ghi chú"; ghi chú giá thì hiện giá.
    const wordless = TEXT_KINDS.has(drawing.kind) && drawing.kind !== 'priceNote';
    if (first === undefined || last === undefined || TIME_ONLY.has(drawing.kind) || wordless) {
        return name;
    }
    // Hai chữ số lẻ: điểm đặt bằng tay rơi giữa hai bước giá, "86.46456831" không phải giá ai đặt.
    const price = (value: number): string => formatNumber(value, locale, { precision: 2 });
    return drawing.anchors.length === 1
        ? `${name} · ${price(first.price)}`
        : `${name} · ${price(first.price)} → ${price(last.price)}`;
}
