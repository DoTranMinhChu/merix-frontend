/**
 * Chữ của `prompts.ts` và `names.ts`. Cả hai thứ tiếng nằm cùng các phần nạp chậm đó, nên trang của
 * khách không tải chúng; không import file này từ `boot.ts` hay `announce.ts`.
 */
import { translator, type Locale } from '@core/i18n';

export const accountVi = {
    signOutKept:
        'Một số thay đổi chưa được lưu lên tài khoản. Nếu đăng xuất, chúng ở lại máy này và được gửi khi bạn đăng nhập lại ở đây.',
    signOutAnyway: 'Vẫn đăng xuất',
    signOutStay: 'Ở lại',
    changed:
        'Bạn đã đăng nhập, đăng xuất hoặc đổi tài khoản ở một thẻ khác. Tải lại trang trước khi làm tiếp.',
    reload: 'Tải lại',
    'data.watchlists': 'Danh mục theo dõi',
    'data.workspace': 'Bố cục biểu đồ',
    'data.chartTemplates': 'Mẫu biểu đồ',
    'data.drawingTemplates': 'Mẫu hình vẽ',
    'data.drawingFavourites': 'Công cụ vẽ ưa thích',
    'data.indicatorFavourites': 'Chỉ báo ưa thích',
    'data.indicatorSets': 'Bộ chỉ báo',
    'data.customIndicators': 'Bản nháp chỉ báo',
    'data.shortcuts': 'Phím tắt',
    'data.assetChart': 'Cài đặt biểu đồ ở trang mã',
    'data.drawings': (symbol: string) => `Hình vẽ của ${symbol}`,
    'data.kept': 'Thay đổi chưa gửi từ lần trước',
    'data.other': 'Dữ liệu khác',
    'data.more': (names: string, n: number) => `${names} và ${n} mục khác`,
};

export const accountEn: typeof accountVi = {
    signOutKept:
        'Some changes are not saved to your account yet. If you sign out, they stay on this device and are sent when you sign in here again.',
    signOutAnyway: 'Sign out anyway',
    signOutStay: 'Stay signed in',
    changed:
        'You signed in, signed out or switched accounts in another tab. Reload the page before you continue.',
    reload: 'Reload',
    'data.watchlists': 'Watchlists',
    'data.workspace': 'Chart layout',
    'data.chartTemplates': 'Chart templates',
    'data.drawingTemplates': 'Drawing templates',
    'data.drawingFavourites': 'Favourite drawing tools',
    'data.indicatorFavourites': 'Favourite indicators',
    'data.indicatorSets': 'Indicator sets',
    'data.customIndicators': 'Indicator drafts',
    'data.shortcuts': 'Keyboard shortcuts',
    'data.assetChart': 'Chart settings on symbol pages',
    'data.drawings': (symbol: string) => `Drawings on ${symbol}`,
    'data.kept': 'Unsent changes from last time',
    'data.other': 'Other data',
    'data.more': (names: string, n: number) => `${names} and ${n} more`,
};

export const accountTranslations = (locale: Locale) =>
    translator(locale, locale === 'en' ? accountEn : accountVi);
export type AccountTranslate = ReturnType<typeof accountTranslations>;
