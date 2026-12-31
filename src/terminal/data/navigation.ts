import type { NavigationResult } from '@merix/chart';
import { sessionTime } from '@merix/market';
import type { TerminalKey } from '../i18n';
import { datePattern, writeDate } from '../i18n/dates';
import '../i18n/vi-panels';

export { datePattern, writeDate };

export interface CalendarDate {
    readonly year: number;
    readonly month: number;
    readonly day: number;
}

/**
 * Theo thứ tự ngày tháng của ngôn ngữ; null khi không đọc được. Tiếng Anh nhận cả 2021-03-15, dạng
 * mà ô chọn ngày của trình duyệt trả về.
 */
export function parseDate(text: string, locale: string): CalendarDate | null {
    const trimmed = text.trim();
    const dayFirst = datePattern(locale) === 'dd/mm/yyyy';
    const iso = dayFirst ? null : /^(\d{4})-(\d{1,2})-(\d{1,2})$/u.exec(trimmed);
    const match = iso ?? /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/u.exec(trimmed);
    if (match === null) return null;

    const [first, second, third] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = iso
        ? { year: first, month: second, day: third }
        : dayFirst
          ? { year: third, month: second, day: first }
          : { year: third, month: first, day: second };

    // 31/02 không phải là ngày: `Date.UTC` sẽ lặng lẽ đẩy nó sang tháng 3.
    const probe = new Date(Date.UTC(date.year, date.month - 1, date.day));
    if (
        probe.getUTCFullYear() !== date.year ||
        probe.getUTCMonth() !== date.month - 1 ||
        probe.getUTCDate() !== date.day
    ) {
        return null;
    }
    return date;
}

export function isoDate(date: CalendarDate): string {
    const pad = (value: number): string => String(value).padStart(2, '0');
    return `${date.year}-${pad(date.month)}-${pad(date.day)}`;
}

export const formatDate = (date: CalendarDate, locale: string): string =>
    writeDate(isoDate(date), locale);

/**
 * Nửa đêm UTC+7 của ngày, như `Bar.time`; ngày không có phiên thì engine tới phiên liền trước
 * (`goToTime`).
 */
export function dateTime(date: CalendarDate): number {
    return sessionTime(isoDate(date));
}

/**
 * Câu báo khi không tới được ngày đã chọn, null khi tới được: hết lịch sử, dừng vì giới hạn trang
 * của một lần nhảy (nhảy lại thì đi tiếp), hay một trang bị lỗi.
 */
export function shortfallNotice(
    result: NavigationResult,
    locale: string,
): { key: TerminalKey; params?: Record<string, string> } | null {
    if (result.reached || result.earliest === null) return null;
    // Mốc nến là nửa đêm UTC+7: cộng bảy giờ rồi đọc theo UTC là ngày của phiên.
    const at = new Date(result.earliest + 7 * 3600_000);
    const date = formatDate(
        { year: at.getUTCFullYear(), month: at.getUTCMonth() + 1, day: at.getUTCDate() },
        locale,
    );
    const key =
        result.shortfall === 'capped'
            ? 'nav.loadedBackTo'
            : result.shortfall === 'failed'
              ? 'nav.historyFailed'
              : result.shortfall === 'detached'
                ? 'nav.loadedOnlyBackTo'
                : 'nav.earliestData';
    return { key, params: { date } };
}
