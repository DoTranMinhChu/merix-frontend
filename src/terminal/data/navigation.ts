/**
 * Dựa trên broker_intelligence `frontend/src/data/navigation.ts` (`750b1eb`); đã sửa: bỏ giờ
 * (`parseClock`, `zonedTime`), bỏ `presetInterval` và `canonicalTimeframe`, múi giờ cố định UTC+7
 * (`dateTime` là nửa đêm phiên như `Bar.time`), `shortfallToast` thành `shortfallNotice` trả khoá
 * catalog terminal thay vì chữ.
 *
 * Where a navigation request takes the chart: dates typed in the reader's own
 * order, and how a date is written back to them.
 */
import type { NavigationResult } from '@merix/chart';
import { sessionTime } from '@merix/market';
import type { TerminalKey } from '../i18n';

/** How a date is written in each language: day first in Vietnamese, ISO in English. */
export function datePattern(locale: string): 'dd/mm/yyyy' | 'yyyy-mm-dd' {
    return locale.toLowerCase().startsWith('vi') ? 'dd/mm/yyyy' : 'yyyy-mm-dd';
}

export interface CalendarDate {
    readonly year: number;
    readonly month: number;
    readonly day: number;
}

/**
 * A date a reader typed, in their language's order, or null.
 *
 * Each order is unambiguous on its own: 15/03/2021 cannot be read as a
 * fifteenth month, and 2021-03-15 starts with its year. A browser's own
 * date field writes mm/dd/yyyy in English, which a Vietnamese desk reads
 * the wrong way round (CHART-34).
 */
export function parseDate(text: string, locale: string): CalendarDate | null {
    const trimmed = text.trim();
    const dayFirst = datePattern(locale) === 'dd/mm/yyyy';
    const match = dayFirst
        ? /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/u.exec(trimmed)
        : /^(\d{4})-(\d{1,2})-(\d{1,2})$/u.exec(trimmed);
    if (match === null) return null;

    const [first, second, third] = [Number(match[1]), Number(match[2]), Number(match[3])];
    const date = dayFirst
        ? { year: third, month: second, day: first }
        : { year: first, month: second, day: third };

    // 31/02 is not a date; Date.UTC would quietly roll it into March.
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

/** The ISO "yyyy-mm-dd" a native date picker reads and writes. */
export function isoDate(date: CalendarDate): string {
    const pad = (value: number): string => String(value).padStart(2, '0');
    return `${date.year}-${pad(date.month)}-${pad(date.day)}`;
}

/** Ngày ISO `yyyy-mm-dd` viết theo đúng thứ tự `parseDate` đọc, để gõ lại được. */
export function writeDate(iso: string, locale: string): string {
    return datePattern(locale) === 'dd/mm/yyyy' ? iso.split('-').reverse().join('/') : iso;
}

export const formatDate = (date: CalendarDate, locale: string): string =>
    writeDate(isoDate(date), locale);

/**
 * Nửa đêm UTC+7 của ngày, như `Bar.time`: engine tới phiên của ngày ấy, ngày không có phiên thì
 * phiên liền trước (`goToTime`).
 */
export function dateTime(date: CalendarDate): number {
    return sessionTime(isoDate(date));
}

/**
 * What to tell a reader whose jump fell short, or null when it did not:
 * "Earliest data" when there is nothing older, "loaded back to" when one
 * jump's page limit stopped it (jumping again goes further), an error when a
 * page failed. The date is written in the order the go-to-date field reads.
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
