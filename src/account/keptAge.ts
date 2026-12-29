/**
 * Tên và hạn của phần đang cất (xem `kept.ts`). Dùng được ở mã nạp ngay: file này không import gì, để
 * trang của khách dọn được phần quá hạn mà không nạp phần đồng bộ.
 */

const PREFIX = 'merix.sync.kept.';
/** Chủ của nó không quay lại trong chừng này thì phần đang cất bị xoá. */
export const KEPT_MAX_AGE_MS = 90 * 24 * 3600 * 1000;

export const keptKeyOf = (userId: number): string => PREFIX + userId;

/**
 * Xoá các phần đang cất đã quá hạn, trừ của người đang mở trang (`userId`). `true` khi trên máy còn
 * phần đang cất của ai đó.
 */
export function dropExpiredKept(storage: Storage, now: number, userId?: number): boolean {
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? '');
    for (const key of keys) {
        if (!key.startsWith(PREFIX) || (userId !== undefined && key === keptKeyOf(userId)))
            continue;
        let kept: { savedAt?: unknown } | null = null;
        try {
            kept = JSON.parse(storage.getItem(key) ?? 'null');
        } catch {
            // Cắt cụt: không còn gì đọc được để giữ.
        }
        const savedAt = Date.parse(String(kept?.savedAt));
        if (typeof kept !== 'object' || !kept || now - savedAt > KEPT_MAX_AGE_MS)
            storage.removeItem(key);
        else if (Number.isNaN(savedAt))
            try {
                // Còn đọc được mà không rõ ngày: tính hạn từ lúc này.
                const stamped = { ...kept, savedAt: new Date(now).toISOString() };
                storage.setItem(key, JSON.stringify(stamped));
            } catch {
                // Kho đầy: lần mở trang sau thử lại.
            }
    }
    return keys.some((key) => key.startsWith(PREFIX) && storage.getItem(key) !== null);
}
