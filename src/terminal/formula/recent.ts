/** Số chương trình đã liên kết mà một worker giữ lại. */
const KEPT = 24;

/**
 * Đặt `key` thành mục mới nhất, bỏ mục cũ nhất khi quá trần.
 *
 * `host.ts` và `engine.ts` dùng chung hàm này: host chỉ gửi lại khoá của những gói nó tin là worker
 * còn giữ, nên hai bên phải quên cùng một gói ở cùng một lúc.
 */
export function remember<V>(map: Map<string, V>, key: string, value: V): void {
    map.delete(key);
    map.set(key, value);
    if (map.size > KEPT) map.delete(map.keys().next().value!);
}
