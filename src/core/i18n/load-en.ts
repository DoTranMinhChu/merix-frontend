/** Trình duyệt chỉ nạp file này ở trang tiếng Anh, nên trang tiếng Việt không tải `en.ts`. */
import { en } from './en';
import { addCatalog } from './index';

addCatalog('en', en);
