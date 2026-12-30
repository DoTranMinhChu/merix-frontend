/**
 * Client gọi các endpoint admin.
 *
 * # Token không bao giờ đi vào JavaScript của trình duyệt
 *
 * Access token nằm trong cookie `HttpOnly`, và **chỉ SSR đọc được nó**. Trình duyệt không có
 * cách nào lấy token ra, nên một lỗ hổng XSS ở trang admin không đổi được thành một token bị
 * đánh cắp.
 *
 * Đổi lại: mọi lần gọi API đều đi qua SSR. Với trang admin — vài người dùng, vài chục request
 * mỗi phiên — đó là đánh đổi đúng chiều.
 *
 * # IP của người dùng đi cùng mọi lời gọi
 *
 * Backend chỉ thấy SSR, nên mỗi lời gọi mang `clientIp` (`Astro.clientAddress`) làm
 * `X-Forwarded-For`, như các lời gọi công khai. Thiếu nó thì mọi trang admin chung một bucket
 * rate limit.
 *
 * Kiểu và logic thuần nằm ở `admin-types.ts`, và được re-export từ đây để chỗ gọi chỉ phải
 * import một chỗ.
 *
 * Ba hàm dưới đây từng chứa ba bản sao của cùng một vòng `fetch`/`catch`. Nay chúng chỉ đặt
 * tham số cho `request` của `client.ts` (ADR-035).
 */
import { checked, request, type FetchState } from './client';
import type { Caller } from './account';
import type { AppUser, OpenAlertCounts, Page } from './admin-types';

export * from './admin-types';

/** Vai trò vừa bị hạ: với người dùng là không đủ quyền, và chỉ `FORBIDDEN` có câu. */
async function asForbidden<T>(answer: Promise<FetchState<T>>): Promise<FetchState<T>> {
    const res = await answer;
    return res.kind === 'error' && res.code === 'ADMIN_REQUIRED'
        ? { ...res, code: 'FORBIDDEN' }
        : res;
}

/** GET có token. */
export function adminGet<T>(
    path: string,
    caller: Caller,
    timeoutMs = 8000,
): Promise<FetchState<T>> {
    return asForbidden(request<T>(path, { ...caller, timeoutMs }));
}

export const OPEN_ALERT_COUNTS_PATH = '/api/v1/admin/alerts/open-counts';

/** Số cảnh báo chưa xác nhận theo mức (xem {@link OpenAlertCounts}). */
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

/** POST có token. */
export function adminPost<T>(
    path: string,
    caller: Caller,
    body: unknown,
    timeoutMs = 15000,
): Promise<FetchState<T>> {
    return asForbidden(request<T>(path, { method: 'POST', ...caller, body, timeoutMs }));
}

/** PATCH có token: cập nhật một phần, chỉ các trường có mặt trong `body` đổi. */
export function adminPatch<T>(
    path: string,
    caller: Caller,
    body: unknown,
    timeoutMs = 15000,
): Promise<FetchState<T>> {
    return asForbidden(request<T>(path, { method: 'PATCH', ...caller, body, timeoutMs }));
}
