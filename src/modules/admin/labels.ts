/** Tên đọc được của mã máy ở trang quản trị, và giờ Việt Nam cho các bảng. */
import { formatSessionDate } from '@core/i18n/format';
import type { Locale } from '@core/i18n';
import { pageVi, type PageCatalog } from '@core/i18n/page-vi';
import { usePageTranslations } from '@core/i18n/page';

export type CodeGroup =
    'alertCode' | 'alertHelp' | 'capability' | 'severity' | 'jobType' | 'jobStat' | 'assetLevel';

/** Mã lạ (backend mới hơn trang) hiện nguyên mã. */
export function codeName(locale: Locale, group: CodeGroup, code: string): string {
    const key = `${group}.${code}`;
    if (!Object.hasOwn(pageVi, key)) return code;
    return usePageTranslations(locale)(key as keyof PageCatalog & `alertCode.${string}`);
}

/** `2026-12-30T18:05:00Z` -> `31/12/2026 01:05` (giờ Việt Nam, không theo giờ máy chủ). */
export function vnTime(locale: Locale, iso: string): string {
    const at = Date.parse(iso);
    if (Number.isNaN(at)) return iso;
    const vn = new Date(at + 7 * 3_600_000).toISOString();
    return `${formatSessionDate(locale, vn)} ${vn.slice(11, 16)}`;
}
