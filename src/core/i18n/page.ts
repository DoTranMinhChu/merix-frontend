/**
 * Hàm dịch của trang dựng ở máy chủ: biết cả catalog chung lẫn catalog chỉ máy chủ dùng
 * (`page-vi.ts`, `page-en.ts`: quản trị, tài khoản, thư viện…).
 *
 * **Mã chạy trong trình duyệt không được import file này** (`page.test.ts` kiểm): nó kéo cả hai
 * thứ tiếng của các khoá đó vào gói JS của `/chart` và `/asset`.
 */
import { translator, type Locale } from './index';
import { vi, type Catalog } from './vi';
import { pageVi, type PageCatalog } from './page-vi';

const pageCatalog: Catalog & PageCatalog = { ...vi, ...pageVi };
const CATALOGS: Partial<Record<Locale, typeof pageCatalog>> = { vi: pageCatalog };

/** Chỉ `load-page-en.ts` gọi. */
export function addPageCatalog(locale: Locale, catalog: typeof pageCatalog): void {
    CATALOGS[locale] = catalog;
}

export function usePageTranslations(locale: Locale) {
    return translator(locale, CATALOGS[locale] ?? pageCatalog);
}

/** Truyền được vào mọi chỗ nhận `Translate`: nó biết nhiều khoá hơn. */
export type PageTranslate = ReturnType<typeof usePageTranslations>;
export type PageKey = keyof Catalog | keyof PageCatalog;
