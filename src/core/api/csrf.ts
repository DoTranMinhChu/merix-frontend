/**
 * CSRF double-submit: form phải mang đúng giá trị trong cookie, thứ mà trang ở site khác không đọc được.
 * Không dựa vào hành vi của trình duyệt như `SameSite` và `Origin`. Cookie không cần `HttpOnly`: token này một mình không cho quyền gì.
 */

export const CSRF_COOKIE = 'merix_csrf';
/** Header thay cho trường form: kiểm được mà không phải đọc body. */
export const CSRF_HEADER = 'x-csrf-token';
export const CSRF_FIELD = '_csrf';

const TOKEN_SHAPE = /^[0-9a-f]{64}$/;

export function newCsrfToken(): string {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function isWellFormedToken(value: string | undefined | null): value is string {
    return typeof value === 'string' && TOKEN_SHAPE.test(value);
}

/** So sánh trong thời gian không phụ thuộc phần khớp. Rỗng không khớp rỗng. */
export function csrfMatches(cookie: string | undefined | null, field: string | null): boolean {
    if (!isWellFormedToken(cookie) || field === null || field.length !== cookie.length) {
        return false;
    }
    let diff = 0;
    for (let i = 0; i < cookie.length; i++) diff |= cookie.charCodeAt(i) ^ field.charCodeAt(i);
    return diff === 0;
}

/** Đọc trên bản `clone()` để trang vẫn đọc được `formData()` sau đó. Thân không phải form thì không khớp. */
export async function requestHasValidCsrf(
    request: Request,
    cookie: string | undefined,
): Promise<boolean> {
    if (!isWellFormedToken(cookie)) return false;
    const header = request.headers.get(CSRF_HEADER);
    if (header !== null) return csrfMatches(cookie, header);
    try {
        const form = await request.clone().formData();
        const field = form.get(CSRF_FIELD);
        return csrfMatches(cookie, typeof field === 'string' ? field : null);
    } catch {
        return false;
    }
}
