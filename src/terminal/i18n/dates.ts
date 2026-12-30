/**
 * Thứ tự viết ngày theo ngôn ngữ, cùng kiểu với cả trang (`formatSessionDate`). Tách khỏi
 * `data/navigation.ts` để chú giải và cửa sổ dữ liệu (nạp ngay) không kéo `navigation.ts` vào gói
 * chính: `ChartCell` nạp nó trễ bằng `import()`.
 */
import { formatSessionDate } from '../../core/i18n/format';

/** How a date is written in each language: day first in Vietnamese, month first in English. */
export function datePattern(locale: string): 'dd/mm/yyyy' | 'mm/dd/yyyy' {
    return locale.toLowerCase().startsWith('vi') ? 'dd/mm/yyyy' : 'mm/dd/yyyy';
}

/** Ngày ISO `yyyy-mm-dd` viết theo đúng thứ tự `parseDate` đọc, để gõ lại được. */
export function writeDate(iso: string, locale: string): string {
    return formatSessionDate(datePattern(locale) === 'dd/mm/yyyy' ? 'vi' : 'en', iso);
}
