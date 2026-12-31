/**
 * Cache 60 s cho GET công khai ẩn danh (market-snapshot, market-series, m0-forecasts, data-status…).
 *
 * KHÔNG được dùng cho request mang cookie phiên hay Authorization: khoá chỉ là `path`, nên một
 * phản hồi theo người dùng sẽ bị trả cho người khác. Admin dùng `request`, không qua đây.
 * Chỉ lưu `kind: 'ok'`; 2xx mà thân không đọc được (trang bảo trì của proxy) cũng là lỗi: trang nào cũng đọc
 * thẳng vào `data`. Backend hỏng thì trả lại mục đã hết hạn. Các lần miss đồng thời cùng khoá dùng chung một
 * lời gọi (không dồn dập backend); khi đầy thì bỏ mục cũ nhất theo thứ tự chèn của Map.
 * Chỉ giới hạn số mục, không giới hạn cỡ: đừng dùng cho phản hồi lớn như trang nến của biểu đồ.
 */
import { apiGet, checked, type FetchState } from './client';

const MAX_ENTRIES = 500;
/** Mục đã hết hạn còn dùng được tới tuổi này khi backend hỏng. */
const STALE_MS = 6 * 3_600_000;
/** Vừa hỏng thì ngần này nữa mới hỏi lại, để mỗi trang không phải chờ hết hạn của lời gọi. */
const RETRY_MS = 10_000;

interface Entry {
    at: number;
    value: FetchState<unknown>;
    retryAt: number;
}
type Store = Map<string, Entry>;
const shared: Store = new Map();
/** Khoá do khách chọn nằm riêng: gọi bao nhiêu khoá khác nhau cũng không đẩy được mục của các trang. */
const chosen: Store = new Map();
const inflight = new Map<string, Promise<FetchState<unknown>>>();

export function clearApiCache(): void {
    shared.clear();
    chosen.clear();
    inflight.clear();
}

/** Lỗi của backend hay đường truyền, không phải câu trả lời về chính đường dẫn này (404, 400). */
function isOutage(status: number): boolean {
    return status === 0 || status === 429 || status >= 500;
}

export async function cachedApiGet<T>(
    path: string,
    opts: {
        timeoutMs: number;
        clientIp?: string;
        ttlMs?: number;
        /** `path` mang tham số do khách gửi lên. */
        fromVisitor?: true;
    },
): Promise<FetchState<T>> {
    const store = opts.fromVisitor ? chosen : shared;
    const ttl = opts.ttlMs ?? 60_000;
    const hit = store.get(path);
    if (hit && (Date.now() - hit.at < ttl || Date.now() < hit.retryAt))
        return hit.value as FetchState<T>;
    const pending = inflight.get(path);
    if (pending) return pending as Promise<FetchState<T>>;

    const call = apiGet<T>(path, opts.timeoutMs, opts.clientIp)
        .then((answer) => {
            const value = checked(answer, (data) => data !== null);
            if (value.kind === 'ok') {
                store.delete(path); // đưa khoá về cuối thứ tự chèn
                if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value as string);
                store.set(path, { at: Date.now(), value, retryAt: 0 });
            } else if (hit && isOutage(value.status) && Date.now() - hit.at < STALE_MS) {
                hit.retryAt = Date.now() + RETRY_MS;
                return hit.value as FetchState<T>;
            }
            return value;
        })
        .finally(() => inflight.delete(path));
    inflight.set(path, call);
    return call;
}
