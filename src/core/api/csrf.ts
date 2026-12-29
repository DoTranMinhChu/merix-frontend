/**
 * CSRF double-submit cho form POST dưới `/admin` và `/account`.
 *
 * # Vì sao thêm token khi đã có `SameSite=Lax` và kiểm `Origin`
 *
 * Hai lớp kia dựa vào hành vi của trình duyệt. Token thì không: một form chỉ hợp lệ khi nó mang
 * đúng giá trị mà trang trước đó đã đặt vào cookie `merix_csrf`, và một trang ở site khác không
 * đọc được cookie đó để chép vào form.
 *
 * Cookie cố ý **không** `HttpOnly`: double-submit chỉ cần so hai giá trị ở server, và token này
 * không cho quyền gì một mình — nó vô dụng nếu thiếu phiên `merix_at`, vốn vẫn `HttpOnly`.
 */

/** Tên cookie giữ token. */
export const CSRF_COOKIE = 'merix_csrf';
/** Header thay cho trường form: kiểm được mà không phải đọc body. */
export const CSRF_HEADER = 'x-csrf-token';
/** Tên trường ẩn trong form. */
export const CSRF_FIELD = '_csrf';

const TOKEN_SHAPE = /^[0-9a-f]{64}$/;

/** 256 bit ngẫu nhiên, dạng hex. */
export function newCsrfToken(): string {
    const bytes = new Uint8Array(32);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Cookie có phải một token do chính ta cấp không (đúng dạng), hay là rác cần cấp lại. */
export function isWellFormedToken(value: string | undefined | null): value is string {
    return typeof value === 'string' && TOKEN_SHAPE.test(value);
}

/** So sánh không rò độ dài phần khớp. Cả hai phải hợp lệ; rỗng không bao giờ khớp rỗng. */
export function csrfMatches(cookie: string | undefined | null, field: string | null): boolean {
    if (!isWellFormedToken(cookie) || field === null || field.length !== cookie.length) {
        return false;
    }
    let diff = 0;
    for (let i = 0; i < cookie.length; i++) diff |= cookie.charCodeAt(i) ^ field.charCodeAt(i);
    return diff === 0;
}

/**
 * Request ghi này có mang đúng token không.
 *
 * Đọc trên bản `clone()` để trang vẫn đọc được `formData()` của chính nó sau đó. Body không phải
 * form (JSON, rỗng, sai content-type) được tính là không khớp.
 */
export async function requestHasValidCsrf(
    request: Request,
    cookie: string | undefined,
): Promise<boolean> {
    if (!isWellFormedToken(cookie)) return false;
    // Header trước: có thì quyết định luôn, không buffer body.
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
