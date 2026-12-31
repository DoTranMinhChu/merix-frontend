/** Tên đọc được của mã máy ở trang quản trị. */
import type { Locale } from '@core/i18n';
import { pageVi, type PageCatalog } from '@core/i18n/page-vi';
import { usePageTranslations } from '@core/i18n/page';

export type CodeGroup =
    | 'alertCode'
    | 'alertHelp'
    | 'capability'
    | 'severity'
    | 'jobType'
    | 'jobStat'
    | 'jobReason'
    | 'jobStatus'
    | 'driftVariant'
    | 'driftResult'
    | 'driftCell'
    | 'assetLevel'
    | 'admin.monitor.coverage.status'
    | 'admin.monitor.recon.check'
    | 'admin.monitor.recon.status';

/** Mã lạ (backend mới hơn trang) hiện nguyên mã. */
export function codeName(locale: Locale, group: CodeGroup, code: string): string {
    const key = `${group}.${code}`;
    if (!Object.hasOwn(pageVi, key)) return code;
    return usePageTranslations(locale)(key as keyof PageCatalog & `alertCode.${string}`);
}
