/** Client trình duyệt của `/api/community/*`. Không ném: mọi lỗi là một `Result`. */
import type { Result } from '../account/client';
import { retryExpired } from '../account/retry';

const NETWORK = { ok: false, status: 0, code: 'NETWORK' } as const;
/** Dài hơn hạn 6 giây của proxy cộng 3 giây chờ làm mới phiên. */
const TIMEOUT_MS = 15_000;

async function send<T>(
    method: string,
    path: string,
    body: unknown,
    account: string | undefined,
): Promise<Result<T | null>> {
    try {
        const res = await fetch(`/api/community/${path}`, {
            method,
            headers: {
                ...(account && { 'X-Merix-Account': account }),
                // Proxy đòi kiểu JSON ở mọi request ghi, kể cả khi không có thân.
                ...(method !== 'GET' && { 'Content-Type': 'application/json' }),
            },
            ...(body !== undefined && { body: JSON.stringify(body) }),
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (res.status === 204) return { ok: true, data: null };
        const data = (await res.json().catch(() => null)) as (T & { code?: string }) | null;
        if (!res.ok) {
            const retryAfter = Number(res.headers.get('Retry-After'));
            return {
                ok: false,
                status: res.status,
                code: data?.code ?? 'UNKNOWN',
                ...(retryAfter > 0 && { retryAfter }),
            };
        }
        return data === null ? NETWORK : { ok: true, data };
    } catch {
        return NETWORK;
    }
}

/** `data` là `null` khi máy chủ trả 204. */
export function callCommunity<T>(
    method: string,
    path: string,
    body?: unknown,
): Promise<Result<T | null>> {
    // Trang dựng lúc chưa đăng nhập thì không gửi: proxy phân biệt được với phiên đã hết.
    const account = document.documentElement.dataset.account;
    const once = () => send<T>(method, path, body, account);
    return account ? retryExpired(once) : once();
}
