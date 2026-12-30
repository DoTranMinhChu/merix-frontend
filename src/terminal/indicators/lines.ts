/** Tên các đường đang hiện của chỉ báo, cho cửa sổ dữ liệu và CSV. */
import type { Locale } from '@core/i18n';
import type { FailureReason } from '../formula/protocol';
import { vi, type TerminalKey, type TerminalT } from '../i18n';
import type { IndicatorInstance } from './instance';
import { indicatorName } from './resolve';
import { isUserDefId, type DefId } from './user';

/**
 * Tên hiển thị của `title` công thức: khoá riêng theo loại (`indicator.part.level.Upper` cho mức
 * ±100 của CCI) trước, rồi khoá chung, không có khoá thì giữ nguyên. Tên trong công thức của người
 * dùng (`defId`) là chữ của tác giả: luôn giữ nguyên.
 */
export function partName(
    title: string,
    t: TerminalT,
    kind?: 'level' | 'plot' | 'fill',
    defId?: DefId,
): string {
    if (isUserDefId(defId)) return title;
    const key = [`indicator.part.${kind}.${title}`, `indicator.part.${title}`].find(
        (each) => each in vi,
    );
    return key === undefined ? title : t(key as TerminalKey);
}

/**
 * Vì sao một chỉ báo không vẽ được; `null` là chỉ báo dựng sẵn, không có lý do riêng. Bản nháp không
 * bao giờ bị MERIX gỡ: `removed` là thứ nó import; `missing` của bản thư viện không phải là bản nháp.
 */
export function failureText(reason: FailureReason | null, t: TerminalT, defId: DefId): string {
    if (reason === null || reason === 'superseded') return t('legend.failed');
    const library = defId.startsWith('lib:');
    if (reason === 'missing' && library) return t('legend.user.missingVersion');
    if (reason === 'removed' && !library) return t('legend.user.removedImport');
    return t(`legend.user.${reason}`);
}

/**
 * Tên từng đường trong `lines` (`IndicatorReading.values` của `inst`). Một đường thì chỉ tên chỉ
 * báo; nhiều đường thì thêm tên đường.
 */
export function lineNames(
    inst: IndicatorInstance,
    lines: readonly { readonly title: string }[],
    locale: Locale,
    t: TerminalT,
): string[] {
    const name = indicatorName(inst, locale, t);
    if (lines.length === 1) return [name];
    return lines.map(({ title }) => `${name} ${partName(title, t, 'plot', inst.defId)}`);
}
