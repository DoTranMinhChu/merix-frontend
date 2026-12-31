import { vi, type Catalog, type MessageKey } from './vi';

export type { MessageKey } from './vi';

export const LOCALES = ['vi', 'en'] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = 'vi';

const CATALOGS: Partial<Record<Locale, Catalog>> = { vi };

/** Chỉ `load-en.ts` gọi. Chưa nạp tiếng Anh thì `useTranslations('en')` cho chữ tiếng Việt. */
export function addCatalog(locale: Locale, catalog: Catalog): void {
    CATALOGS[locale] = catalog;
}

export function isLocale(value: string | undefined | null): value is Locale {
    return !!value && (LOCALES as readonly string[]).includes(value);
}

/** Theo đoạn đầu của đường dẫn (`/en/...`). Không đọc `Accept-Language`: một địa chỉ cho hai nội dung thì cache giữ nhầm bản. */
export function resolveLocale(url: URL): Locale {
    const first = url.pathname.split('/').filter(Boolean)[0];
    return isLocale(first) ? first : DEFAULT_LOCALE;
}

type Args<V> = V extends (...args: infer P) => string ? P : [];

/** `t.locale` đi cùng hàm dịch, để chữ và ngày (`formatDate(t.locale, …)`) luôn cùng một locale. */
export function useTranslations(locale: Locale) {
    return translator(locale, CATALOGS[locale] ?? vi);
}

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

export function clientTranslations(): Translate {
    const lang = typeof document === 'undefined' ? '' : document.documentElement.lang;
    return useTranslations(isLocale(lang) ? lang : DEFAULT_LOCALE);
}

/** Chữ theo `code`; `message` của backend chỉ dùng khi mã không có trong catalog, đặt trong ngoặc. */
export function errorMessage(
    t: Translate,
    error: { code: string; status?: number; message?: string },
    params?: { symbol?: string },
): string {
    if (error.code === 'FORECAST_NOT_READY' && params?.symbol) {
        return t('error.FORECAST_NOT_READY', params.symbol);
    }

    const key = `error.${error.code}`;
    // Khoá động nên TypeScript không biết tham số: `isPlainErrorKey` thu hẹp về khoá có thật và là chuỗi.
    if (isPlainErrorKey(key)) return t(key);

    if (typeof error.status === 'number' && error.status > 0) {
        return t('error.httpStatus', error.status);
    }
    return t('error.UNKNOWN');
}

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

export function pathInLocale(url: URL, locale: Locale): string {
    return localePath(locale, url.pathname.replace(/^\/en(?=\/|$)/, '') || '/') + url.search;
}

/** Đường dẫn theo locale: tiếng Việt không tiền tố, tiếng Anh thêm `/en`. `path` bắt đầu bằng `/`. */
export function localePath(locale: Locale, path: string): string {
    return locale === DEFAULT_LOCALE ? path : `/${locale}${path}`;
}
