/** File này không import gì: `boot.ts` nạp nó ngay ở mọi trang. */

/** Chỉ có khi đã đăng nhập. */
export const SYNC_META_KEY = 'merix.sync';
/** Không đồng bộ, nhưng đăng xuất hay đổi người thì xoá. */
export const RECENT_KEY = 'merix.recent';

export const LOCAL_WRITE_EVENT = 'merix-local-write';
/** Ở đây chứ không ở `sync.ts`, để nghe được mà không kéo theo phần đồng bộ. */
export const SYNC_EVENT = 'merix-sync';

let muted = 0;

/** Gọi sau mỗi lần ghi `localStorage` thành công. SSR và test node không có `window`. */
export function announceWrite(key: string): void {
    if (muted > 0 || typeof globalThis.dispatchEvent !== 'function') return;
    globalThis.dispatchEvent(new CustomEvent(LOCAL_WRITE_EVENT, { detail: key }));
}

/** Lần ghi trong `fn` không kích hoạt lượt đẩy. `fn` phải chạy đồng bộ. */
export function quietly<T>(fn: () => T): T {
    muted += 1;
    try {
        return fn();
    } finally {
        muted -= 1;
    }
}
