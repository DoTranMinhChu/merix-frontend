/**
 * Kiểm chữ của một ô số theo miền của nó, dùng chung cho ô tham số chỉ báo (`InputControl`) và ô
 * tham số kiểu biểu đồ (`ChartTypeFields`): trả số khi hợp lệ, không thì câu báo để hiện dưới ô.
 */
import type { Locale } from '@core/i18n';
import type { TerminalT } from '../i18n';
import { formatNumber } from '../i18n/numbers';
import '../i18n/vi-panels';

export interface NumberBounds {
    readonly min?: number;
    /** Cận dưới không lấy: giá trị phải lớn hơn hẳn (hộp cố định > 0). */
    readonly above?: number;
    readonly max?: number;
    readonly whole?: boolean;
}

export function checkNumber(
    text: string,
    bounds: NumberBounds,
    t: TerminalT,
    locale: Locale,
): number | string {
    const value = Number(text);
    const { min, above, max, whole } = bounds;
    if (text === '' || !Number.isFinite(value)) return t('input.errorNumber');
    if (whole && !Number.isInteger(value)) return t('input.errorInteger');
    if (above !== undefined && value <= above) return t('input.errorPositive');
    if (min !== undefined && value < min)
        return t('input.errorMin', { min: formatNumber(min, locale) });
    if (max !== undefined && value > max)
        return t('input.errorMax', { max: formatNumber(max, locale) });
    return value;
}
