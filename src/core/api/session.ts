/**
 * Phiên đăng nhập trong cookie `HttpOnly`, để XSS không đọc được token. `Lax`: liên kết từ site khác vẫn thấy
 * đang đăng nhập, còn POST từ site khác không kèm cookie.
 */
import type { AstroCookies } from 'astro';
import { localePath, resolveLocale, type Locale } from '@core/i18n';
import { getMe, signOutBackend } from './account';
import type { FetchState } from './client';
import {
    encodeProfile,
    decodeProfile,
    PROFILE_COOKIE,
    REFRESH_COOKIE,
    TOKEN_COOKIE,
    type Profile,
    type TokenPair,
} from './account-types';

/** Sau proxy TLS, `url.protocol` là `http:` còn `X-Forwarded-Proto` mới nói đúng; là danh sách thì lấy giá trị đầu. */
export function isSecureRequest(request: Request, url: URL): boolean {
    const fwd = request.headers.get('x-forwarded-proto');
    if (fwd !== null) return fwd.split(',')[0].trim().toLowerCase() === 'https';
    return url.protocol === 'https:';
}

const LONG_LIVED = 30 * 24 * 3600;

function cookieOpts(secure: boolean, maxAge: number) {
    return {
        httpOnly: true,
        secure,
        sameSite: 'lax' as const,
        path: '/',
        maxAge,
    };
}

export function saveSession(
    cookies: AstroCookies,
    secure: boolean,
    tokens: TokenPair,
    profile?: Profile,
): void {
    // Cookie hết hạn trước token, để không gửi một token đã chết.
    const maxAge = Math.max(60, tokens.expiresIn - 30);
    cookies.set(TOKEN_COOKIE, tokens.accessToken, cookieOpts(secure, maxAge));
    cookies.set(REFRESH_COOKIE, tokens.refreshToken, cookieOpts(secure, LONG_LIVED));
    if (profile) saveProfile(cookies, secure, profile);
}

export function saveProfile(cookies: AstroCookies, secure: boolean, profile: Profile): void {
    cookies.set(PROFILE_COOKIE, encodeProfile(profile), cookieOpts(secure, LONG_LIVED));
}

export function clearSession(cookies: AstroCookies): void {
    for (const name of [TOKEN_COOKIE, REFRESH_COOKIE, PROFILE_COOKIE])
        cookies.delete(name, { path: '/' });
}

export async function startSession(
    cookies: AstroCookies,
    secure: boolean,
    tokens: TokenPair,
    clientIp: string,
): Promise<void> {
    // Phiên cũ bị thay: request đang chờ refresh không được đè hay xoá cookie mới.
    // Thu hồi ở backend nhưng không chờ; lỗi thì token tự hết hạn.
    const old = readRefresh(cookies);
    if (old) {
        dropRefresh(old);
        void signOutBackend(old, clientIp);
    }
    const me = await getMe({ token: tokens.accessToken, clientIp });
    // Xoá trước: không lấy được tên thì không để lại tên của người đăng nhập trước.
    clearSession(cookies);
    saveSession(cookies, secure, tokens, me.kind === 'ok' ? me.data : undefined);
}

export function readToken(cookies: AstroCookies): string | null {
    return cookies.get(TOKEN_COOKIE)?.value ?? null;
}

/**
 * Refresh token của backend luôn là 64 ký tự hex. Giá trị khác coi như không có, để cookie bịa không gọi được
 * backend và không chiếm chỗ trong các Map dưới đây.
 */
function readRefresh(cookies: AstroCookies): string | null {
    const value = cookies.get(REFRESH_COOKIE)?.value;
    if (value === undefined) return null;
    if (/^[0-9a-f]{64}$/.test(value)) return value;
    cookies.delete(REFRESH_COOKIE, { path: '/' });
    return null;
}

export function readSession(cookies: AstroCookies) {
    return {
        token: readToken(cookies),
        refresh: readRefresh(cookies),
        profile: decodeProfile(cookies.get(PROFILE_COOKIE)?.value),
    };
}

const refreshing = new Map<string, Promise<FetchState<TokenPair>>>();

/**
 * Gộp các request song song cùng refresh token thành một lời gọi. Không nhớ kết quả: trình lại token cũ thì
 * backend cấp cặp mới chừng nào cặp trước chưa được dùng.
 */
export function refreshOnce(
    refresh: string,
    call: () => Promise<FetchState<TokenPair>>,
): Promise<FetchState<TokenPair>> {
    const pending = refreshing.get(refresh);
    if (pending) return pending;
    const result = call().finally(() => refreshing.delete(refresh));
    refreshing.set(refresh, result);
    return result;
}

/** Đủ dài hơn một request đang dở (chờ refresh rồi dựng trang). */
const DROPPED_MS = 60_000;
/**
 * Refresh token vừa bị bỏ → lúc quên, và bỏ vì đăng xuất hay vì có phiên mới.
 * shortcut: chỉ tiến trình này biết. Request đang dở ở tiến trình khác vẫn có thể ghi đè cookie bằng
 * cặp đã thu hồi, sống tới khi access token hết hạn; muốn kín thì access token phải tra được phiên.
 */
const dropped = new Map<string, { until: number; signedOut: boolean }>();

function drop(refresh: string, signedOut: boolean): void {
    const now = Date.now();
    for (const [token, { until }] of dropped) if (until <= now) dropped.delete(token);
    dropped.set(refresh, { until: now + DROPPED_MS, signedOut });
}

/** Phiên được thay bằng phiên mới: request đang dở với token cũ không được lưu hay xoá cookie nào. */
export function dropRefresh(refresh: string): void {
    drop(refresh, false);
}

/** Đăng xuất: như `dropRefresh`, và trình duyệt không còn phiên nào. */
export function forgetRefresh(refresh: string): void {
    drop(refresh, true);
}

export function isDropped(refresh: string): boolean {
    return (dropped.get(refresh)?.until ?? 0) > Date.now();
}

export function isSignedOut(refresh: string): boolean {
    return isDropped(refresh) && dropped.get(refresh)!.signedOut;
}

export function resetRefreshCache(): void {
    refreshing.clear();
    dropped.clear();
}

/** Đường dẫn quay lại sau khi đăng nhập. Chỉ nhận đường dẫn nội bộ, để không thành open redirect. */
export function safeRedirectPath(raw: string | null, fallback = '/account'): string {
    if (!raw) return fallback;
    // `//host` là URL tuyệt đối.
    if (!raw.startsWith('/') || raw.startsWith('//')) return fallback;
    // Dấu `\` bị một số trình duyệt chuẩn hoá thành `/`; ký tự điều khiển bị bỏ khi phân tích URL
    // (`/\t/host` thành `//host`) hoặc dùng để chèn header vào `Location`.
    if (/[\\\p{Cc}]/u.test(raw)) return fallback;
    // Header `Location` chỉ nhận ASCII. Chỉ mã hoá phần ngoài ASCII: dựng lại qua `URL` có thể
    // biến `/.//host` thành `//host`.
    return raw.replace(/\P{ASCII}+/gu, encodeURIComponent);
}

export function loginUrl(url: URL, locale: Locale = resolveLocale(url)): string {
    const bare = url.pathname.replace(/^\/en(?=\/|$)/, '') || '/';
    const next = safeRedirectPath(`${localePath(locale, bare)}${url.search}`);
    return localePath(locale, `/account/sign-in?next=${encodeURIComponent(next)}`);
}

/** Kiểm nguồn gốc của một request ghi. Thiếu cả `Origin` lẫn `Referer` thì từ chối. */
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

export function rejectCrossOrigin(): Response {
    return new Response('Request rejected: origin mismatch.', {
        status: 403,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
}
