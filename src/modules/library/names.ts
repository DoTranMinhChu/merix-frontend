import type { Locale } from '@core/i18n';
import { communityT } from '@core/i18n/community';
import type { PageTranslate } from '@core/i18n/page';
import { CATEGORIES, type Category } from '../../library/types';

export const isCategory = (value: string): value is Category =>
    (CATEGORIES as readonly string[]).includes(value);

/** Loại lạ (backend mới hơn) hiện là "Khác". */
export const categoryName = (t: PageTranslate, category: string): string =>
    t(`library.category.${isCategory(category) ? category : 'OTHER'}`);

/** Nhãn của chỉ báo, và cũng là thứ lọc thư viện theo được. Bán không đứng riêng: `BUY` là chiến lược. */
export const LABELS = ['FILTER', 'COLUMN', 'BUY'] as const;

/** Mã lạ thì bỏ qua. */
export const labelNames = (locale: Locale, signals: readonly string[]): string[] =>
    LABELS.filter((label) => signals.includes(label)).map((label) =>
        communityT(locale)(`signal.${label}`),
    );
