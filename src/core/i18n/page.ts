/**
 * Catalog chung cộng catalog chỉ máy chủ dùng. Mã chạy trong trình duyệt không được import file này
 * (`page.test.ts` kiểm): nó kéo cả hai thứ tiếng của các khoá đó vào gói JS.
 */
import { translator, type Locale } from './index';
import { vi, type Catalog } from './vi';
import { pageVi, type PageCatalog } from './page-vi';

const pageCatalog: Catalog & PageCatalog = { ...vi, ...pageVi };
const CATALOGS: Partial<Record<Locale, typeof pageCatalog>> = { vi: pageCatalog };

export function addPageCatalog(locale: Locale, catalog: typeof pageCatalog): void {
    CATALOGS[locale] = catalog;
}

export function usePageTranslations(locale: Locale) {
    return translator(locale, CATALOGS[locale] ?? pageCatalog);
}

export type PageTranslate = ReturnType<typeof usePageTranslations>;
export type PageKey = keyof Catalog | keyof PageCatalog;
