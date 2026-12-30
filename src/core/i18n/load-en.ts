/**
 * Thêm tiếng Anh vào `useTranslations`. Máy chủ và test nạp file này luôn (`middleware.ts`,
 * `test-setup.ts`); trình duyệt chỉ nạp ở trang tiếng Anh (`EnglishTexts.astro`), nên khách đọc tiếng
 * Việt không tải `en.ts`.
 */
import { en } from './en';
import { addCatalog } from './index';

addCatalog('en', en);
