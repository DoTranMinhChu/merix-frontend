/**
 * Thứ tự viết ngày theo ngôn ngữ. Tách khỏi `data/navigation.ts` để chú giải và cửa sổ dữ liệu (nạp
 * ngay) không kéo `navigation.ts` vào gói chính: `ChartCell` nạp nó trễ bằng `import()`.
 */

/** How a date is written in each language: day first in Vietnamese, ISO in English. */
export function datePattern(locale: string): 'dd/mm/yyyy' | 'yyyy-mm-dd' {
    return locale.toLowerCase().startsWith('vi') ? 'dd/mm/yyyy' : 'yyyy-mm-dd';
}

/** Ngày ISO `yyyy-mm-dd` viết theo đúng thứ tự `parseDate` đọc, để gõ lại được. */
export function writeDate(iso: string, locale: string): string {
    return datePattern(locale) === 'dd/mm/yyyy' ? iso.split('-').reverse().join('/') : iso;
}
