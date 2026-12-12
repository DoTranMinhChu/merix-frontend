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
 * Kiểu và logic thuần nằm ở `admin-types.ts`, và được re-export từ đây để chỗ gọi chỉ phải
 * import một chỗ.
 *
 * Ba hàm dưới đây từng chứa ba bản sao của cùng một vòng `fetch`/`catch`. Nay chúng chỉ đặt
 * tham số cho `request` của `client.ts` (ADR-035).
 */
import { request, type FetchState } from './client';
import type { OpenAlertCounts, TokenPair } from './admin-types';

export * from './admin-types';

/** GET có token. */
export function adminGet<T>(path: string, token: string, timeoutMs = 8000): Promise<FetchState<T>> {
    return request<T>(path, { token, timeoutMs });
}

export const OPEN_ALERT_COUNTS_PATH = '/api/v1/admin/alerts/open-counts';

/** Số cảnh báo chưa xác nhận theo mức (xem {@link OpenAlertCounts}). */
export function getOpenAlertCounts(token: string): Promise<FetchState<OpenAlertCounts>> {
    return adminGet<OpenAlertCounts>(OPEN_ALERT_COUNTS_PATH, token);
}

/** POST có token. */
export function adminPost<T>(
    path: string,
    token: string,
    body: unknown,
    timeoutMs = 15000,
): Promise<FetchState<T>> {
    return request<T>(path, { method: 'POST', token, body, timeoutMs });
}

/** PATCH có token: cập nhật một phần, chỉ các trường có mặt trong `body` đổi. */
export function adminPatch<T>(
    path: string,
    token: string,
    body: unknown,
    timeoutMs = 15000,
): Promise<FetchState<T>> {
    return request<T>(path, { method: 'PATCH', token, body, timeoutMs });
}

/**
 * Đăng nhập. Trả về cặp token, hoặc lỗi.
 *
 * Backend trả cùng một mã cho mọi nhánh thất bại (email sai, mật khẩu sai, bị khoá). Không đoán
 * thêm ở đây: đoán sẽ làm rò thông tin mà backend cố ý không nói. Nên mọi lỗi 4xx của đường này
 * được quy về một mã duy nhất, và chữ của nó là .
 */
export async function login(email: string, password: string): Promise<FetchState<TokenPair>> {
    const res = await request<TokenPair>('/api/v1/auth/login', {
        method: 'POST',
        body: { email, password },
        timeoutMs: 10000,
    });
    if (res.kind === 'error' && res.status > 0) {
        return { ...res, code: 'LOGIN_FAILED' };
    }
    return res;
}
