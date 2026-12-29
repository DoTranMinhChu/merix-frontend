import type { PageTranslate } from '@core/i18n/page';
import { CATEGORIES, type Category } from '../../library/types';

export const isCategory = (value: string): value is Category =>
    (CATEGORIES as readonly string[]).includes(value);

/** Loại lạ (backend mới hơn) hiện là "Khác". */
export const categoryName = (t: PageTranslate, category: string): string =>
    t(`library.category.${isCategory(category) ? category : 'OTHER'}`);
