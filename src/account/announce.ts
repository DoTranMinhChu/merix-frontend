/**
 * Hằng dùng được ở mã nạp ngay (`boot.ts`): file này không import gì, để không kéo theo phần
 * đồng bộ vốn chỉ nạp khi cần.
 */

/** Siêu dữ liệu đồng bộ; chỉ có khi đã đăng nhập. */
export const SYNC_META_KEY = 'merix.sync';
/** Bản sao dữ liệu của máy bị tài khoản thay ở lần đăng nhập đầu. */
export const LOCAL_BACKUP_KEY = 'merix.localBackup';
