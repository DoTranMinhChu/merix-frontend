/** Client trình duyệt của `/api/account/*`. Không ném: mọi lỗi là một `Result`. */
import type { ServerList, SyncSnapshot } from './plan';
import type { DocRef } from './units';

export type Result<T> =
    | { ok: true; data: T }
    /** `retryAfter`: giây phải chờ; client này chỉ đọc nó ở 429. */
    | { ok: false; status: number; code: string; retryAfter?: number };

/** 401 vì phiên là của tài khoản khác với trang: thử lại không bao giờ được. */
export const ACCOUNT_MISMATCH = 'ACCOUNT_MISMATCH';

const NETWORK = { ok: false, status: 0, code: 'NETWORK' } as const;
/** Đồng bộ gọi mạng khi đang giữ khoá chung của mọi tab: request treo không được giữ nó mãi. */
const TIMEOUT_MS = 15_000;
const SNAPSHOT_TIMEOUT_MS = 30_000;
/** Đường truyền chậm nhất còn phục vụ (10 KB/s): thân lớn được thêm giờ theo mức này. */
const SLOWEST_BYTES_PER_MS = 10;
/** Tải về thì không biết trước cỡ: đủ cho một tài liệu ở trần 1 MiB. */
const DOWNLOAD_TIMEOUT_MS = 105_000;

async function call<T>(
    method: 'GET' | 'PUT' | 'DELETE',
    path: string,
    body?: string,
    keepalive?: boolean,
    timeoutMs = Math.max(TIMEOUT_MS, Math.ceil((body?.length ?? 0) / SLOWEST_BYTES_PER_MS)),
): Promise<Result<T>> {
    // Cookie là chung của mọi tab, còn trang thuộc về một tài khoản: nói rõ để proxy từ chối khi
    // người khác đã đăng nhập ở tab khác.
    const account = document.documentElement.dataset.account;
    if (!account) return { ok: false, status: 401, code: ACCOUNT_MISMATCH };
    try {
        const res = await fetch(`/api/account/${path}`, {
            method,
            headers: {
                'X-Merix-Account': account,
                // Proxy đòi kiểu JSON ở mọi request ghi, kể cả DELETE không có thân.
                ...(method !== 'GET' && { 'Content-Type': 'application/json' }),
            },
            ...(body !== undefined && { body }),
            keepalive,
            signal: AbortSignal.timeout(timeoutMs),
        });
        if (res.status === 204)
            return method === 'DELETE' ? { ok: true, data: null as T } : NETWORK;
        const data = (await res.json().catch(() => null)) as (T & { code?: string }) | null;
        if (!res.ok) {
            const retryAfter = res.status === 429 ? Number(res.headers.get('Retry-After')) : 0;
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

const docPath = (ref: DocRef) => `documents/${ref.kind}/${encodeURIComponent(ref.key)}`;
const listPath = (id: string) => `watchlists/${encodeURIComponent(id)}`;

export const fetchSnapshot = () =>
    call<SyncSnapshot>('GET', 'sync', undefined, undefined, SNAPSHOT_TIMEOUT_MS);

export const getDoc = (ref: DocRef) =>
    call<{ body: unknown; version: number }>(
        'GET',
        docPath(ref),
        undefined,
        undefined,
        DOWNLOAD_TIMEOUT_MS,
    );

/** `body` là chuỗi JSON đang nằm trong kho: ghép thẳng, không parse lại. */
export const putDoc = (ref: DocRef, body: string, version: number, keepalive?: boolean) =>
    call<{ version: number }>(
        'PUT',
        docPath(ref),
        `{"body":${body},"version":${version}}`,
        keepalive,
    );

export const deleteDoc = (ref: DocRef, version: number) =>
    call<null>('DELETE', `${docPath(ref)}?version=${version}`);

export type ListInput = Pick<ServerList, 'name' | 'position' | 'sort' | 'symbols'>;

/** Chỉ gửi đúng các trường này: backend từ chối trường lạ. */
export const putList = (
    id: string,
    { name, position, sort, symbols }: ListInput,
    version: number,
    keepalive?: boolean,
) =>
    call<{ version: number }>(
        'PUT',
        listPath(id),
        JSON.stringify({ name, position, sort, symbols, version }),
        keepalive,
    );

export const deleteList = (id: string, version: number) =>
    call<null>('DELETE', `${listPath(id)}?version=${version}`);
