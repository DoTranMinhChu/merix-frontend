/**
 * Chỉ gọi từ SSR: token nằm trong cookie `HttpOnly`, không vào JavaScript của trình duyệt. `clientIp`
 * thành `X-Forwarded-For`; thiếu nó thì mọi trang quản trị chung một bucket rate limit.
 */
import { checked, request, type FetchState } from './client';
import type { Caller } from './account';
import type { AppUser, OpenAlertCounts, Page } from './admin-types';

export * from './admin-types';

/** Vai trò vừa bị hạ: đổi `ADMIN_REQUIRED` thành `FORBIDDEN`, mã duy nhất có câu cho người dùng. */
async function asForbidden<T>(answer: Promise<FetchState<T>>): Promise<FetchState<T>> {
    const res = await answer;
    return res.kind === 'error' && res.code === 'ADMIN_REQUIRED'
        ? { ...res, code: 'FORBIDDEN' }
        : res;
}

export function adminGet<T>(
    path: string,
    caller: Caller,
    timeoutMs = 8000,
): Promise<FetchState<T>> {
    return asForbidden(request<T>(path, { ...caller, timeoutMs }));
}

export const OPEN_ALERT_COUNTS_PATH = '/api/v1/admin/alerts/open-counts';

export function getOpenAlertCounts(caller: Caller): Promise<FetchState<OpenAlertCounts>> {
    return adminGet<OpenAlertCounts>(OPEN_ALERT_COUNTS_PATH, caller);
}

/** Một trang danh sách tài khoản, chỉ nhận khi đủ phần mà trang đọc. */
export async function listUsers(
    query: URLSearchParams,
    caller: Caller,
): Promise<FetchState<Page<AppUser>>> {
    const res = await adminGet<Page<AppUser>>(`/api/v1/admin/users?${query}`, caller);
    return checked(
        res,
        (page) =>
            !!page?.pageInfo && Array.isArray(page.edges) && page.edges.every((e) => !!e?.node),
    );
}

export function adminPost<T>(
    path: string,
    caller: Caller,
    body: unknown,
    timeoutMs = 15000,
): Promise<FetchState<T>> {
    return asForbidden(request<T>(path, { method: 'POST', ...caller, body, timeoutMs }));
}

export function adminPatch<T>(
    path: string,
    caller: Caller,
    body: unknown,
    timeoutMs = 15000,
): Promise<FetchState<T>> {
    return asForbidden(request<T>(path, { method: 'PATCH', ...caller, body, timeoutMs }));
}
