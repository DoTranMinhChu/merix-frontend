import type { Translate } from '@core/i18n';
import { CATEGORIES, type Category } from '../../library/types';

export const isCategory = (value: string): value is Category =>
    (CATEGORIES as readonly string[]).includes(value);

/** Loại lạ (backend mới hơn) hiện là "Khác". */
export const categoryName = (t: Translate, category: string): string =>
    t(`library.category.${isCategory(category) ? category : 'OTHER'}`);
