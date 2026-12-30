/**
 * i18n cho frontend (ADR-035).
 *
 * # Ba quy tắc
 *
 * 1. **Không chuỗi hiển thị nào được gõ cứng trong `.astro`/`.ts`.** Chúng nằm trong catalog.
 * 2. **Backend không gửi chữ hiển thị.** Nó gửi `code`; [`errorMessage`] đổi mã thành chữ.
 * 3. **Thiếu khoá là lỗi biên dịch**, không phải chuỗi rỗng lúc chạy — xem `en.ts`.
 *
 * # Vì sao `t` là hàm chứ không phải object tra thẳng
 *
 * Một mục trong catalog có thể là chuỗi hoặc hàm có tham số. `t` chuẩn hoá hai thứ đó thành một
 * lời gọi, và quan trọng hơn: nó **ép kiểu tham số theo khoá**. Gọi `t('home.staleWarning')`
 * thiếu tham số, hay truyền chuỗi vào chỗ cần số, là lỗi lúc `astro check` — không phải
 * `undefined` hiện ra giữa trang.
 */
import { vi, type Catalog, type MessageKey } from './vi';

export type { MessageKey } from './vi';

/** Các locale được hỗ trợ. Thêm một locale = thêm một file catalog và một mục ở đây. */
export const LOCALES = ['vi', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

/**
 * Locale mặc định.
 *
 * `prefixDefaultLocale: false` trong `astro.config.mjs` nghĩa là đường dẫn tiếng Việt hiện tại
 * (`/`, `/asset/FPT`) **không đổi**. Không gãy liên kết cũ, không gãy SEO, không cần redirect.
 */
export const DEFAULT_LOCALE: Locale = 'vi';

const CATALOGS: Partial<Record<Locale, Catalog>> = { vi };

/** Chỉ `load-en.ts` gọi. Chưa nạp tiếng Anh thì `useTranslations('en')` cho chữ tiếng Việt. */
export function addCatalog(locale: Locale, catalog: Catalog): void {
    CATALOGS[locale] = catalog;
}

export function isLocale(value: string | undefined | null): value is Locale {
    return !!value && (LOCALES as readonly string[]).includes(value);
}

/**
 * Locale của một request.
 *
 * Thứ tự: đoạn đầu của đường dẫn (`/en/...`) → `Accept-Language` → mặc định. Đường dẫn thắng vì
 * nó là thứ người dùng **chọn**; header chỉ là suy đoán từ cấu hình trình duyệt.
 */
export function resolveLocale(url: URL, acceptLanguage?: string | null): Locale {
    const first = url.pathname.split('/').filter(Boolean)[0];
    if (isLocale(first)) return first;

    for (const part of (acceptLanguage ?? '').split(',')) {
        const tag = part.split(';')[0]?.trim().toLowerCase() ?? '';
        const base = tag.split('-')[0];
        if (isLocale(base)) return base;
    }
    return DEFAULT_LOCALE;
}

/** Tham số của một khoá: `[]` nếu mục là chuỗi, đúng tham số của hàm nếu là hàm. */
type Args<V> = V extends (...args: infer P) => string ? P : [];

/**
 * Hàm dịch của một locale.
 *
 * Dùng trong `.astro`: `const t = useTranslations(Astro.locals.locale);`
 *
 * # Vì sao `t.locale` tồn tại
 *
 * Chữ và **ngày** phải cùng một locale. Nhưng những chỗ cần định dạng ngày lại nằm sâu trong các
 * hàm dựng HTML thuần, và chuyền thêm một tham số `locale` song song với `t` xuống mọi tầng là mở đường cho hai thứ lệch
 * nhau — một chỗ quên đổi là đủ.
 *
 * Nên locale đi **cùng** hàm dịch, không đi cạnh nó. Mọi chỗ đã có `t` thì đã có
 * `formatDate(t.locale, …)`.
 */
export function useTranslations(locale: Locale) {
    return translator(locale, CATALOGS[locale] ?? vi);
}

/** Hàm `t` trên một catalog; `page.ts` dùng lại nó cho cả hai cặp catalog. */
export function translator<C>(locale: Locale, catalog: C) {
    const t = function <K extends keyof C>(key: K, ...args: Args<C[K]>): string {
        const entry = catalog[key];
        return typeof entry === 'function'
            ? (entry as (...a: unknown[]) => string)(...args)
            : (entry as string);
    };
    return Object.assign(t, { locale });
}

export type Translate = ReturnType<typeof translator<Catalog>>;

/**
 * Hàm dịch cho mã chạy **trong trình duyệt**.
 *
 * # Vì sao đọc từ `<html lang>` chứ không từ payload
 *
 * Script phía client không có `Astro.locals`. Nhúng locale vào `data-initial` thì nó thành một
 * bản sao thứ hai của cùng một sự thật — và hai bản sao sẽ lệch, đúng vào lúc một trang được
 * cache ở locale này rồi phục vụ cho locale kia.
 *
 * `<html lang>` do layout đặt từ chính `Astro.locals.locale`, nên nó **là** locale của trang
 * đang hiển thị, không phải một ghi chú về nó. Nó cũng là thứ trình đọc màn hình dùng, nên nếu
 * nó sai thì trang đã sai ở chỗ nghiêm trọng hơn.
 */
export function clientTranslations(): Translate {
    const lang = typeof document === 'undefined' ? '' : document.documentElement.lang;
    return useTranslations(isLocale(lang) ? lang : DEFAULT_LOCALE);
}

/**
 * Chữ hiển thị cho một lỗi từ backend.
 *
 * # Vì sao hàm này tồn tại thay vì render thẳng `message`
 *
 * Trước ADR-035, trang render thẳng trường `message` của backend ở 14 chỗ, trong khi `code` —
 * thứ được thiết kế đúng để branch theo — bị bắt rồi vứt đi. Hệ quả: toàn bộ chữ lỗi người dùng
 * thấy được sinh từ server Rust, nên thêm một ngôn ngữ nghĩa là deploy lại backend.
 *
 * Ở đây mã quyết định chữ. `message` của backend chỉ được dùng khi mã không có trong catalog, và
 * khi đó nó vào ngoặc như một chi tiết kỹ thuật, không phải câu nói với người dùng.
 */
export function errorMessage(
    t: Translate,
    error: { code: string; status?: number; message?: string },
    params?: { symbol?: string },
): string {
    if (error.code === 'FORECAST_NOT_READY' && params?.symbol) {
        return t('error.FORECAST_NOT_READY', params.symbol);
    }

    const key = `error.${error.code}`;
    // Tra khoá **động**, nên TypeScript không suy ra được danh sách tham số. Phép thu hẹp là
    // `isPlainErrorKey`: nó khẳng định khoá có trong catalog **và** mục ấy là chuỗi, tức gọi
    // không tham số là đúng. Mọi mã cần tham số (`FORECAST_NOT_READY`) đã xử lý ở trên.
    if (isPlainErrorKey(key)) return t(key);

    // Mã lạ: nói đúng những gì biết, không bịa.
    if (typeof error.status === 'number' && error.status > 0) {
        return t('error.httpStatus', error.status);
    }
    return t('error.UNKNOWN');
}

/** Khoá lỗi có thật trong catalog và không cần tham số. */
type PlainErrorKey = {
    [K in MessageKey]: K extends `error.${string}`
        ? Catalog[K] extends string
            ? K
            : never
        : never;
}[MessageKey];

function isPlainErrorKey(key: string): key is PlainErrorKey {
    return key in vi && typeof vi[key as MessageKey] === 'string';
}

/** Đường dẫn theo locale: tiếng Việt không tiền tố, tiếng Anh thêm `/en`. `path` bắt đầu bằng `/`. */
export function localePath(locale: Locale, path: string): string {
    return locale === DEFAULT_LOCALE ? path : `/${locale}${path}`;
}
