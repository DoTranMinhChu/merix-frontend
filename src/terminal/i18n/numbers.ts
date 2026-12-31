/** {@link formatNumber} và `parseNumber` là hai chiều của nhau: số hiện ra thì gõ lại được. */

import { numberFormat } from '@merix/chart';
import { NO_VALUE } from '@core/i18n/format';

export { parseNumber } from './parseNumber';

export interface FormatNumberOptions {
    /**
     * Kẹp trong 0..20 vì `Intl` ném lỗi ngoài khoảng đó. Bỏ trống: mặc định của `Intl` (tới 3). Bỏ
     * qua với số rút gọn, luôn có nhiều nhất một số lẻ.
     */
    readonly precision?: number;
    /** Rút gọn |v| ≥ 1e6 theo ngôn ngữ ("100.7tr", "100.7M"); nhỏ hơn thì viết đủ. */
    readonly compact?: boolean;
}

const COMPACT_FROM = 1_000_000;

/** NaN và vô cực thành gạch ngang: ô trống đọc như còn đang tải. */
export function formatNumber(
    value: number,
    locale: string,
    options: FormatNumberOptions = {},
): string {
    if (!Number.isFinite(value)) return NO_VALUE;
    if (options.compact === true && Math.abs(value) >= COMPACT_FROM) {
        return numberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(
            value,
        );
    }
    const precision =
        options.precision === undefined || !Number.isFinite(options.precision)
            ? undefined
            : Math.min(20, Math.max(0, Math.trunc(options.precision)));
    return numberFormat(
        locale,
        precision === undefined
            ? {}
            : { minimumFractionDigits: precision, maximumFractionDigits: precision },
    ).format(value);
}
