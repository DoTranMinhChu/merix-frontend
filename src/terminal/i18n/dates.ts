/**
 * Tách khỏi `data/navigation.ts` để chú giải và cửa sổ dữ liệu (nạp ngay) không kéo nó vào gói
 * chính.
 */
import { formatSessionDate } from '../../core/i18n/format';

/** Tiếng Việt ngày trước, tiếng Anh tháng trước. */
export function datePattern(locale: string): 'dd/mm/yyyy' | 'mm/dd/yyyy' {
    return locale.toLowerCase().startsWith('vi') ? 'dd/mm/yyyy' : 'mm/dd/yyyy';
}

/** Theo đúng thứ tự `parseDate` đọc, để gõ lại được. */
export function writeDate(iso: string, locale: string): string {
    return formatSessionDate(datePattern(locale) === 'dd/mm/yyyy' ? 'vi' : 'en', iso);
}
