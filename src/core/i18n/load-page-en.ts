import { en } from './en';
import { addPageCatalog } from './page';
import { pageEn } from './page-en';

addPageCatalog('en', { ...en, ...pageEn });
