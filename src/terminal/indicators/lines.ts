/** Tên các đường đang hiện của chỉ báo, cho cửa sổ dữ liệu và CSV. */
import type { Locale } from '@core/i18n';
import { vi, type TerminalKey, type TerminalT } from '../i18n';
import type { IndicatorInstance } from './instance';
import { indicatorName, resolveSample } from './resolve';

/**
 * Tên hiển thị của `title` công thức: khoá riêng theo loại (`indicator.part.level.Upper` cho mức
 * ±100 của CCI) trước, rồi khoá chung, không có khoá thì giữ nguyên.
 */
export function partName(title: string, t: TerminalT, kind?: 'level' | 'plot' | 'fill'): string {
    const key = [`indicator.part.${kind}.${title}`, `indicator.part.${title}`].find(
        (each) => each in vi,
    );
    return key === undefined ? title : t(key as TerminalKey);
}

/**
 * Tên từng giá trị của `IndicatorReading.values`, cùng thứ tự (các đường không ẩn). Một đường thì
 * chỉ tên chỉ báo; nhiều đường thì thêm tên đường. Không có đường nào (VPVR, ẩn hết) thì rỗng.
 */
export function lineNames(inst: IndicatorInstance, locale: Locale, t: TerminalT): string[] {
    const name = indicatorName(inst, locale, t);
    const plots = resolveSample(inst).plots.filter((plot) => !plot.hidden);
    if (plots.length === 1) return [name];
    return plots.map((plot) => `${name} ${partName(plot.title, t, 'plot')}`);
}
