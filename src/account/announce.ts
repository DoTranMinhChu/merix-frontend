/**
 * Hằng dùng được ở mã nạp ngay (`boot.ts`): file này không import gì, để không kéo theo phần
 * đồng bộ vốn chỉ nạp khi cần.
 */

/** Siêu dữ liệu đồng bộ; chỉ có khi đã đăng nhập. */
export const SYNC_META_KEY = 'merix.sync';
/** Bản sao dữ liệu của máy bị tài khoản thay ở lần đăng nhập đầu. */
export const LOCAL_BACKUP_KEY = 'merix.localBackup';
/** Các mã vừa xem ở ô tìm. Không đồng bộ, nhưng đăng xuất hay đổi người thì xoá. */
export const RECENT_KEY = 'merix.recent';

export const LOCAL_WRITE_EVENT = 'merix-local-write';
/** Ở đây chứ không ở `sync.ts`, để `Terminal.tsx` nghe được mà không kéo theo phần đồng bộ. */
export const SYNC_EVENT = 'merix-sync';

let muted = 0;

/** Gọi sau mỗi lần ghi `localStorage` thành công. SSR và test node không có gì để phát. */
export function announceWrite(key: string): void {
    if (muted > 0 || typeof globalThis.dispatchEvent !== 'function') return;
    globalThis.dispatchEvent(new CustomEvent(LOCAL_WRITE_EVENT, { detail: key }));
}

/** Đồng bộ ghi bản máy chủ qua đây, để không tự kích hoạt lượt đẩy. `fn` phải chạy đồng bộ. */
export function quietly<T>(fn: () => T): T {
    muted += 1;
    try {
        return fn();
    } finally {
        muted -= 1;
    }
}
