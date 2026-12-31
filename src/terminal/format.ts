import type { Locale } from '@core/i18n';
import { formatNumber } from './i18n/numbers';

/** Dạng `+0,35`, `−0,35` (dấu trừ thật), `0,00`. */
export function signed(value: number, locale: Locale): string {
    return (
        (value > 0 ? '+' : value < 0 ? '\u2212' : '') +
        formatNumber(Math.abs(value), locale, { precision: 2 })
    );
}
