/**
 * Dựa trên broker_intelligence `frontend/src/drawings/label.ts` (`750b1eb`); đã sửa: giá luôn hai
 * chữ số lẻ như chú giải của ô (MERIX không có độ chính xác riêng theo mã), nên bỏ tham số mã;
 * `formatNumber` của `terminal/i18n/numbers.ts`.
 */
import { TEXT_KINDS, type Drawing, type DrawingKind } from '@merix/chart';
import type { Locale } from '@core/i18n';
import { formatNumber } from '../i18n/numbers';
import { drawingName } from './names';

/** Kinds that mark a time, not a price: their anchors' prices mean nothing. */
const TIME_ONLY: ReadonlySet<DrawingKind> = new Set<DrawingKind>([
    'vertical',
    'fibTimeZone',
    'dateRange',
]);

/**
 * What the object tree calls a drawing (K-87).
 *
 * Forty rows reading "Trend line" are forty rows to click through; the name
 * the analyst gave it, a note's own words, or the prices a line runs between
 * tell them apart at a glance.
 */
export function drawingLabel(drawing: Drawing, locale: Locale): string {
    if (drawing.name !== undefined) return drawing.name;
    const text = drawing.text?.trim() ?? '';
    if (TEXT_KINDS.has(drawing.kind) && text !== '') return text;

    const name = drawingName(drawing.kind, locale);
    const first = drawing.anchors[0];
    const last = drawing.anchors.at(-1);
    // A note with nothing written yet is a note; a price note shows its price.
    const wordless = TEXT_KINDS.has(drawing.kind) && drawing.kind !== 'priceNote';
    if (first === undefined || last === undefined || TIME_ONLY.has(drawing.kind) || wordless) {
        return name;
    }
    // Hai chữ số lẻ, không in mọi chữ số: điểm đặt bằng tay rơi giữa hai bước giá, và
    // "86.46456831" không phải giá ai đặt.
    const price = (value: number): string => formatNumber(value, locale, { precision: 2 });
    return drawing.anchors.length === 1
        ? `${name} · ${price(first.price)}`
        : `${name} · ${price(first.price)} → ${price(last.price)}`;
}
