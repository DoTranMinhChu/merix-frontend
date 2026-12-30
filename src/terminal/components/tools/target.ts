import type { Locale } from '@core/i18n';
import { terminalT } from '../../i18n';
import type { IndicatorInstance } from '../../indicators/instance';
import { effectiveParams, indicatorName } from '../../indicators/resolve';
import { isUserDefId, userInfo } from '../../indicators/user';
import type { BarsRef } from '../../formula/protocol';
import type { ToolTarget } from './types';

/** Đường đang thấy được tính trên nến ngày thường, như cảnh báo sẽ tính. */
export const isDaily = (ref: BarsRef) => ref.timeframe === '1D' && ref.plain;

/** Đọc sống: chỉ báo của người dùng có tên và tham số sau khi host nạp xong. */
export function toolTarget(
    { defId, params }: Pick<IndicatorInstance, 'defId' | 'params'>,
    locale: Locale,
): ToolTarget {
    // Bản sao: store sửa phiên bản tại chỗ, còn bảng giữ tham số của lúc được mở.
    const inst: IndicatorInstance = { id: '', defId, params: { ...params } };
    return {
        defId,
        get params() {
            return effectiveParams(inst);
        },
        get name() {
            return isUserDefId(defId)
                ? (userInfo(defId).name ?? '')
                : indicatorName(inst, locale, terminalT(locale));
        },
    };
}
