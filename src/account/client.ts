/** Client trình duyệt của `/api/account/*`. Không ném: mọi lỗi là một `Result`. */
import type { ServerList, SyncSnapshot } from './plan';
import type { DocRef } from './units';

export type Result<T> = { ok: true; data: T } | { ok: false; status: number; code: string };

const NETWORK = { ok: false, status: 0, code: 'NETWORK' } as const;

async function call<T>(
    method: 'GET' | 'PUT' | 'DELETE',
    path: string,
    body?: string,
    keepalive?: boolean,
): Promise<Result<T>> {
    try {
        const res = await fetch(`/api/account/${path}`, {
            method,
            // Proxy đòi kiểu JSON ở mọi request ghi, kể cả DELETE không có thân.
            headers: method === 'GET' ? {} : { 'Content-Type': 'application/json' },
            ...(body !== undefined && { body }),
            keepalive,
        });
        if (res.status === 204) return { ok: true, data: null as T };
        const data = (await res.json().catch(() => null)) as (T & { code?: string }) | null;
        if (!res.ok) return { ok: false, status: res.status, code: data?.code ?? 'UNKNOWN' };
        return data === null ? NETWORK : { ok: true, data };
    } catch {
        return NETWORK;
    }
}

const docPath = (ref: DocRef) => `documents/${ref.kind}/${encodeURIComponent(ref.key)}`;
const listPath = (id: string) => `watchlists/${encodeURIComponent(id)}`;

export const fetchSnapshot = () => call<SyncSnapshot>('GET', 'sync');

export const getDoc = (ref: DocRef) =>
    call<{ body: unknown; version: number }>('GET', docPath(ref));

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
