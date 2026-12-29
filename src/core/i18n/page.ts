/**
 * Hàm dịch của trang dựng ở máy chủ: biết cả catalog chung lẫn catalog chỉ máy chủ dùng
 * (`page-vi.ts`, `page-en.ts`: quản trị, tài khoản, thư viện…).
 *
 * **Mã chạy trong trình duyệt không được import file này** (`page.test.ts` kiểm): nó kéo cả hai
 * thứ tiếng của các khoá đó vào gói JS của `/chart` và `/asset`.
 */
import { DEFAULT_LOCALE, translator, type Locale } from './index';
import { en } from './en';
import { vi, type Catalog } from './vi';
import { pageEn } from './page-en';
import { pageVi, type PageCatalog } from './page-vi';

const CATALOGS: Record<Locale, Catalog & PageCatalog> = {
    vi: { ...vi, ...pageVi },
    en: { ...en, ...pageEn },
};

export function usePageTranslations(locale: Locale) {
    return translator(locale, CATALOGS[locale] ?? CATALOGS[DEFAULT_LOCALE]);
}

/** Truyền được vào mọi chỗ nhận `Translate`: nó biết nhiều khoá hơn. */
export type PageTranslate = ReturnType<typeof usePageTranslations>;
export type PageKey = keyof Catalog | keyof PageCatalog;
