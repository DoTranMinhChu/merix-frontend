/**
 * Phiên đăng nhập admin, giữ trong cookie `HttpOnly`.
 *
 * # Vì sao không dùng localStorage
 *
 * Token trong `localStorage` đọc được bằng JavaScript, nên một lỗ hổng XSS ở bất kỳ đâu trong
 * trang admin đều đổi được thành một access token bị đánh cắp. Cookie `HttpOnly` thì trình duyệt
 * không cho JS đọc — SSR đọc được, trang thì không.
 *
 * # `SameSite=Strict` là lớp đầu; token CSRF (`csrf.ts`) là lớp sau
 *
 * Trang admin dùng form POST thật (không fetch), nên nếu không làm gì thì nó bị CSRF: một trang
 * khác có thể submit form sang `/admin` và trình duyệt sẽ kèm cookie theo. `SameSite=Strict` chặn
 * đúng điều đó — cookie không được gửi kèm cho request khởi phát từ site khác, kể cả điều hướng
 * top-level. Đổi lại: vào `/admin` từ một link ngoài sẽ thấy trang đăng nhập ở lần đầu. Với khu
 * vực admin, đó là đánh đổi đúng chiều.
 */
import type { AstroCookies } from 'astro';
import { REFRESH_COOKIE, TOKEN_COOKIE } from './admin-types';

/**
 * Request này đến qua HTTPS không. Sau proxy TLS, `url.protocol` là `http:` còn
 * `X-Forwarded-Proto` mới nói đúng; có header thì tin header (giá trị đầu nếu là danh sách).
 */
export function isSecureRequest(request: Request, url: URL): boolean {
    const fwd = request.headers.get('x-forwarded-proto');
    if (fwd !== null) return fwd.split(',')[0].trim().toLowerCase() === 'https';
    return url.protocol === 'https:';
}

/** Cookie chỉ gửi qua HTTPS khi đang chạy thật. Local HTTP thì không thể bật `secure`. */
function cookieOpts(secure: boolean, maxAge: number) {
    return {
        httpOnly: true,
        secure,
        sameSite: 'strict' as const,
        path: '/',
        maxAge,
    };
}

export function saveSession(
    cookies: AstroCookies,
    secure: boolean,
    tokens: { accessToken: string; refreshToken: string; expiresIn: number },
): void {
    // Trừ 30 giây: cookie nên hết hạn trước token, để không bao giờ gửi một token đã chết.
    const maxAge = Math.max(60, tokens.expiresIn - 30);
    cookies.set(TOKEN_COOKIE, tokens.accessToken, cookieOpts(secure, maxAge));
    // Refresh token sống lâu hơn; ở đây chỉ cần đủ cho một phiên làm việc.
    cookies.set(REFRESH_COOKIE, tokens.refreshToken, cookieOpts(secure, 7 * 24 * 3600));
}

export function clearSession(cookies: AstroCookies): void {
    cookies.delete(TOKEN_COOKIE, { path: '/' });
    cookies.delete(REFRESH_COOKIE, { path: '/' });
}

/** Token hiện tại, hoặc `null`. */
export function readToken(cookies: AstroCookies): string | null {
    return cookies.get(TOKEN_COOKIE)?.value ?? null;
}

/**
 * Đường dẫn để quay lại sau khi đăng nhập.
 *
 * Chỉ nhận đường dẫn **nội bộ**: nhận URL tuyệt đối ở đây là một open redirect — kẻ tấn công gửi
 * `?next=https://site-gia/` rồi đợi người dùng đăng nhập xong bị đẩy sang trang giả.
 */
export function safeRedirectPath(raw: string | null, fallback = '/admin'): string {
    if (!raw) return fallback;
    // Phải bắt đầu bằng một dấu `/` và không được bắt đầu bằng `//` (`//host` là URL tuyệt đối).
    if (!raw.startsWith('/') || raw.startsWith('//')) return fallback;
    // Dấu `\` bị một số trình duyệt chuẩn hoá thành `/`, nên `/\evil.com` có thể thành `//evil.com`.
    // `\r`/`\n` là vật liệu để chèn header vào `Location`.
    if (/[\\\r\n]/.test(raw)) return fallback;
    return raw;
}

/** URL đăng nhập mang theo đường dẫn hiện tại, để quay lại đúng chỗ sau khi đăng nhập. */
export function loginUrl(url: URL): string {
    const next = `${url.pathname}${url.search}`;
    return `/admin/login?next=${encodeURIComponent(safeRedirectPath(next))}`;
}

/**
 * Kiểm nguồn gốc của một request ghi.
 *
 * # Vì sao tự viết thay vì tin `security.checkOrigin` của Astro
 *
 * Đo được trên dev server: `POST /admin` với `Origin: https://site-gia.example` đi qua và chạy
 * handler. Hai request CSRF trong lần thử đầu không tạo job thật — nhưng đó là nhờ khoá chặn
 * trùng gồm cả phút hiện tại, không phải nhờ một lớp phòng thủ nào.
 *
 * Cookie `SameSite=Strict` mới là lớp chính: trình duyệt thật không gửi cookie kèm một form POST
 * khởi phát từ site khác, nên request sẽ không có phiên và bị đẩy về trang đăng nhập. Hàm này là
 * lớp thứ hai, và nó ở đây vì nó **test được** — khác với một mặc định của framework.
 *
 * Thiếu cả `Origin` lẫn `Referer` thì từ chối: mọi trình duyệt đều gửi `Origin` cho form POST
 * khác nguồn, và cho cùng nguồn thì nó cũng gửi. Một request ghi không có cả hai là một công cụ
 * dòng lệnh, không phải một trang.
 */
export function isSameOrigin(request: Request, url: URL): boolean {
    const origin = request.headers.get('origin');
    if (origin !== null) return origin === url.origin;

    // Vài trình duyệt cũ không gửi `Origin` cho same-origin POST; `Referer` thay thế được.
    const referer = request.headers.get('referer');
    if (referer === null) return false;
    try {
        return new URL(referer).origin === url.origin;
    } catch {
        return false;
    }
}

/** 403 cho một request ghi khác nguồn. Không tiết lộ gì thêm. */
export function rejectCrossOrigin(): Response {
    return new Response('Request rejected: origin mismatch.', {
        status: 403,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
}

/**
 * `sub` của access token (id tài khoản), hoặc `null` nếu token không đọc được.
 *
 * Không kiểm chữ ký: chỉ dùng để tắt một ô trên giao diện. Backend vẫn là nơi cưỡng chế.
 */
export function tokenSubject(token: string): number | null {
    try {
        const part = token.split('.')[1] ?? '';
        const json = Buffer.from(part.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString();
        const sub = Number((JSON.parse(json) as { sub?: unknown }).sub);
        return Number.isInteger(sub) ? sub : null;
    } catch {
        return null;
    }
}
