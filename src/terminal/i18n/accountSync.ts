/**
 * Câu báo của đồng bộ tài khoản (`state/accountSync.ts`). Cả hai thứ tiếng ở chunk nạp chậm của file
 * đó, nên không tính vào ngân sách của `/chart`. `{what}` là tên dữ liệu (`data.*` của `src/account/i18n.ts`).
 */
import type { Locale } from '../../core/i18n';

export const accountSyncVi = {
    late: 'Có bản mới từ tài khoản: {what}. Tải lại trang để áp dụng.',
    lateEdit:
        'Thay đổi vừa làm chưa vào tài khoản: {what}. Tài khoản đã có bản mới hơn. Khi tải lại trang, bản đó sẽ thay cho thay đổi này. Hãy tải lại rồi sửa lại nếu cần.',
    dropped:
        'Một số thay đổi không còn ở đây: {what}. Chúng thuộc về tài khoản đăng nhập trước trên máy này. Nếu bạn vừa sửa các phần đó, hãy tải lại trang rồi sửa lại.',
    accountChanged:
        'Bạn đã đăng nhập, đăng xuất hoặc đổi tài khoản ở một thẻ khác. Thay đổi ở trang này có thể không được lưu. Hãy tải lại trang.',
    newerVersion:
        'Chưa đồng bộ được: {what}. Dữ liệu này được lưu bằng phiên bản MERIX mới hơn. Tải lại trang để cập nhật.',
    conflict: 'Thay đổi trên máy này đã bị thay bằng bản mới hơn từ thiết bị khác: {what}.',
    conflictCopied:
        'Thay đổi trên máy này đã bị thay bằng bản mới hơn từ thiết bị khác: {what}. Bản bị thay ở trang Tài khoản.',
    draftConflict:
        'Có hai bản sửa của cùng một nháp chỉ báo, thường là từ hai thiết bị. Nếu nội dung khác nhau thì cả hai đều được giữ: bản của máy này có thêm số ở tên, ví dụ “RSI (2)”, hoặc nằm trong phần bản cũ ở trang Tài khoản.',
    keptDamaged:
        'Không mở lại được các thay đổi chưa gửi từ lần đăng nhập trước. Bản lưu của chúng ở trang Tài khoản.',
    signedOut: 'Phiên đăng nhập đã hết. Thay đổi được giữ trên máy này tới khi bạn đăng nhập lại.',
    storageFull:
        'Bộ nhớ trình duyệt đã đầy nên chưa lấy được bản của tài khoản: {what}. Hãy xoá bản cũ ở trang Tài khoản, hoặc hình vẽ không dùng nữa.',
    storageFullAll:
        'Bộ nhớ trình duyệt đã đầy nên chưa đồng bộ được. Hãy xoá bản cũ ở trang Tài khoản, hoặc hình vẽ không dùng nữa.',
    backupFailed:
        'Bộ nhớ trình duyệt đã đầy nên chưa đồng bộ được: {what}. Bản trên máy này vẫn còn nguyên. Hãy xoá bản cũ ở trang Tài khoản, hoặc hình vẽ không dùng nữa.',
    tooLarge:
        'Quá lớn để lưu lên tài khoản (tối đa 1 MB): {what}. Dữ liệu vẫn được giữ trên máy này.',
    tooManyLists:
        'Tài khoản chỉ lưu được {max} danh mục theo dõi, nên danh mục mới chưa được lưu lên tài khoản. Hãy xoá một danh mục không dùng nữa.',
    accountFull:
        'Tài khoản đã hết chỗ nên thay đổi mới chưa được lưu lên tài khoản, gồm {what}. Dữ liệu vẫn ở trên máy này. Hãy xoá hình vẽ hoặc mẫu không dùng nữa.',
    rejected:
        'Chưa lưu được lên tài khoản: {what}. Dữ liệu vẫn ở trên máy này và sẽ được gửi lại khi bạn sửa nó.',
};

export type AccountSyncKey = keyof typeof accountSyncVi;

export const accountSyncEn: Record<AccountSyncKey, string> = {
    late: 'New in your account: {what}. Reload the page to apply it.',
    lateEdit:
        'Your last change is not in your account: {what}. The account has a newer copy. When you reload, that copy replaces your change. Reload, then make the change again if you still need it.',
    dropped:
        'Some changes are no longer here: {what}. They belong to the account that was signed in on this device before. If you just made them, reload the page and make them again.',
    accountChanged:
        'You signed in, signed out or switched accounts in another tab. Changes on this page may not be saved. Reload the page.',
    newerVersion:
        'Not synced yet: {what}. This data was saved by a newer version of MERIX. Reload the page to update.',
    conflict: 'A newer copy from another device replaced your change on this device: {what}.',
    conflictCopied:
        'A newer copy from another device replaced your change on this device: {what}. The replaced copy is on the Account page.',
    draftConflict:
        'The same indicator draft was edited twice, usually on two devices. If the contents differ, both are kept: the one from this device has a number added to its name, such as “RSI (2)”, or is with the old copies on the Account page.',
    keptDamaged:
        'Your unsent changes from last time could not be opened again. A saved copy of them is on the Account page.',
    signedOut: 'Your session ended. Changes stay on this device until you sign in again.',
    storageFull:
        'Browser storage is full, so the copy in your account could not be loaded: {what}. Delete the old copies on the Account page, or drawings you no longer use.',
    storageFullAll:
        'Browser storage is full, so nothing could be synced. Delete the old copies on the Account page, or drawings you no longer use.',
    backupFailed:
        'Browser storage is full, so this is not synced yet: {what}. The copy on this device is untouched. Delete the old copies on the Account page, or drawings you no longer use.',
    tooLarge: 'Too large to save to your account (1 MB at most): {what}. It stays on this device.',
    tooManyLists:
        'Your account can hold {max} watchlists, so the new one is not saved to it. Delete a watchlist you no longer need.',
    accountFull:
        'Your account is full, so new changes are not saved to it, including {what}. They stay on this device. Delete drawings or templates you no longer use.',
    rejected:
        'Could not save to your account: {what}. It stays on this device and is sent again the next time you change it.',
};

export function accountSyncText(
    locale: Locale,
    key: AccountSyncKey,
    params: { what: string; max: number },
): string {
    const catalog = locale === 'en' ? accountSyncEn : accountSyncVi;
    return catalog[key].replace('{what}', () => params.what).replace('{max}', String(params.max));
}
