/**
 * Header bao mat cho moi phan hoi HTML tu SSR.
 *
 * # Vi sao CSP cua trang nay khac CSP cua API
 *
 * API chi tra JSON nen no dat duoc `default-src 'none'`. Trang nay la HTML that: no tai CSS va
 * JS cua chinh no tu `/_astro/`. Nen CSP o day la `'self'` — khat khe nhat con dung duoc.
 *
 * Diem dang noi: **khong co `unsafe-inline` cho script**. Astro voi `output: 'server'` sinh ra
 * the `<script type="module" src="...">` tro vao file, khong phai script inline, nen khong can
 * noi long. Neu mot ngay nao do them mot `<script>` inline, trang se vo — va do la dieu dung:
 * no bat nguoi viet phai chon giua inline script va mot CSP con bao ve duoc.
 *
 * `style-src` co `'unsafe-inline'` vi Astro dat `style` inline cho mot so component va cho
 * `transition:` cua view transitions. Day la danh doi that, khong phai su de dai: style inline
 * khong chay duoc ma, nen rui ro cua no thap hon han script inline.
 */
import type { MiddlewareHandler } from 'astro';
import type { APIContext } from 'astro';
import { localePath, resolveLocale } from '@core/i18n';
import '@core/i18n/load-en';
import '@core/i18n/load-page-en';
import {
    clearSession,
    isDropped,
    isSecureRequest,
    isSignedOut,
    loginUrl,
    readSession,
    refreshOnce,
    saveSession,
} from '@core/api/session';
import { PROFILE_COOKIE, REFRESH_COOKIE, TOKEN_COOKIE } from '@core/api/account-types';
import { readTextLimited } from '@core/api/body';
import { refreshTokens, tokenClaims, type SessionUser } from '@core/api/account';
import { CSRF_COOKIE, isWellFormedToken, newCsrfToken, requestHasValidCsrf } from '@core/api/csrf';
import { parseTheme, THEME_COOKIE } from '@modules/workspace/themeToggle';

/** `base` và mọi đường dẫn con, nhưng `/administrator` không thuộc `/admin`. */
function isUnder(base: string, pathname: string): boolean {
    return pathname === base || pathname.startsWith(`${base}/`);
}

/**
 * Đường dẫn không cần biết ai đang đăng nhập: dữ liệu công khai, kiểm tra sống, và đăng xuất (backend
 * thu hồi cả phiên từ refresh token cũ, nên không bắt người dùng chờ làm mới trước).
 */
const NO_SESSION = new Set(['/api/market', '/healthz', '/account/sign-out']);

const PUBLIC_REFRESH_WAIT_MS = 3000;

/** Trang dưới `/account` mà người chưa đăng nhập cũng dùng. */
const PUBLIC_ACCOUNT = /^\/account\/(sign-in|sign-up|forgot|verify|reset)\/?$/;

/** Trần thân form dưới `/admin` và `/account`. */
const MAX_FORM_BYTES = 64 * 1024;

/**
 * Chờ tối đa `ms`, hết hạn thì `null`. Chỉ thôi chờ, không huỷ lời gọi. Cặp token tới sau đó bị bỏ, và
 * request kế tiếp làm mới lại bằng token cũ.
 */
function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
    let timer: ReturnType<typeof setTimeout>;
    const timeout = new Promise<null>((ok) => (timer = setTimeout(() => ok(null), ms)));
    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Người đang đăng nhập của request; làm mới cặp token khi access token sắp hết hạn.
 * Chỉ 401 xoá phiên; lỗi khác hay quá hạn chờ thì giữ cookie cho lần sau và đặt `sessionUnknown`.
 */
async function sessionUser(context: APIContext, path: string): Promise<SessionUser | null> {
    const { token, refresh, profile } = readSession(context.cookies);
    let claims = token ? tokenClaims(token) : null;
    if (!claims || claims.exp * 1000 - Date.now() <= 60_000) {
        if (!refresh) return null;
        // Bị thay (không phải đăng xuất) thì trình duyệt đã có phiên mới mà request này không mang.
        context.locals.sessionUnknown = !isSignedOut(refresh);
        // Phiên của token này đã chết: hỏi backend thì được 401, và 401 sẽ xoá cookie của phiên mới.
        if (isDropped(refresh)) return null;
        const pending = refreshOnce(refresh, () => refreshTokens(refresh, context.clientAddress));
        // Trang cần đăng nhập thì chờ hết; trang công khai dựng như chưa đăng nhập.
        const gated =
            isUnder('/admin', path) ||
            isUnder('/notifications', path) ||
            (isUnder('/account', path) && !PUBLIC_ACCOUNT.test(path));
        const res = await (gated ? pending : within(pending, PUBLIC_REFRESH_WAIT_MS));
        if (res === null) return null;
        // Mật khẩu vừa đổi trong lúc chờ: trình duyệt đã có phiên mới, đừng đè hay xoá nó.
        // (Đăng xuất thì vẫn lưu, rồi `muteIfDropped` giấu các cookie đó khỏi response.)
        const replaced = isDropped(refresh) && !isSignedOut(refresh);
        if (res.kind === 'error') {
            if (res.status === 401 && !replaced) {
                context.locals.sessionUnknown = false;
                clearSession(context.cookies);
            }
            return null;
        }
        const secure = isSecureRequest(context.request, context.url);
        // Truyền lại profile để `merix_me` sống cùng refresh token.
        // shortcut: đổi mật khẩu đến SAU chỗ này (đang dựng trang) thì response vẫn mang cặp cũ;
        // Astro không gỡ được cookie đã đặt.
        if (!replaced) saveSession(context.cookies, secure, res.data, profile ?? undefined);
        claims = tokenClaims(res.data.accessToken);
        context.locals.sessionUnknown = claims === null;
    }
    return claims && { id: claims.id, email: claims.email, roles: claims.roles };
}

const SESSION_COOKIES = [TOKEN_COOKIE, REFRESH_COOKIE, PROFILE_COOKIE];

/**
 * Bỏ mọi `Set-Cookie` phiên khỏi response này, kể cả lệnh xoá. Astro không gỡ được cookie đã đặt,
 * nhưng nó lấy các header qua `cookies.headers()` sau khi middleware trả về.
 */
function muteSession(cookies: APIContext['cookies']): void {
    const all = cookies.headers.bind(cookies);
    cookies.headers = function* () {
        for (const header of all())
            if (!SESSION_COOKIES.some((name) => header.startsWith(`${name}=`))) yield header;
    };
}

/** Cổng đăng nhập của trang; `null` là cho đi tiếp. */
function gate(context: APIContext, path: string): Response | null {
    const bare = path.replace(/(.)\/$/, '$1');
    const admin = isUnder('/admin', bare) && bare !== '/admin/login';
    if (!admin && bare !== '/account' && bare !== '/notifications') return null;
    const { user, locale } = context.locals;
    // Đúng một trang dưới `/admin` mở cho người kiểm duyệt.
    const allowed = bare === '/admin/moderation' ? ['moderator', 'admin'] : ['admin'];
    let location: string;
    if (!user) {
        location = loginUrl(new URL(path + context.url.search, context.url), locale);
    } else if (admin && !user.roles.some((role) => allowed.includes(role))) {
        location = localePath(locale, '/account?notice=adminRequired');
    } else {
        return null;
    }
    return new Response(null, {
        status: 303,
        headers: { Location: location, 'Cache-Control': 'no-store' },
    });
}

/** Phương thức không đổi trạng thái; mọi phương thức khác đều phải mang token CSRF. */
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** 2 nam, kem subdomain. Khong `preload` — xem ghi chu o `security_headers.rs` cua backend. */
const HSTS = 'max-age=63072000; includeSubDomains';

const CSP = [
    "default-src 'self'",
    "script-src 'self'",
    // Phông Inter nạp từ Google Fonts (thiết kế §5.1): CSS ở googleapis, file phông ở gstatic.
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "img-src 'self' data:",
    "font-src 'self' https://fonts.gstatic.com",
    // Trinh duyet KHONG goi backend truc tiep: moi lan goi API deu qua SSR. Nen `connect-src`
    // chi can `'self'`, va dieu do cung co nghia BACKEND_URL khong bao gio lo ra client.
    "connect-src 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "object-src 'none'",
].join('; ');

/** `/en` → `/`, `/en/asset/VCB` → `/asset/VCB`; đường dẫn khác → null (không rewrite). */
export function localeRewriteTarget(pathname: string): string | null {
    if (pathname === '/en' || pathname === '/en/') return '/';
    return pathname.startsWith('/en/') ? pathname.slice(3) : null;
}

export const onRequest: MiddlewareHandler = async (context, next) => {
    // Giải locale TRƯỚC `next()`: trang đọc `Astro.locals.locale` lúc render, nên đặt sau khi
    // render xong thì mọi trang thấy `undefined` (ADR-035).
    context.locals.locale = resolveLocale(
        context.url,
        context.request.headers.get('accept-language'),
    );
    context.locals.theme = parseTheme(context.cookies.get(THEME_COOKIE)?.value);

    // CSRF double-submit cho form dưới `/admin` và `/account` (`/api/account/*` kiểm nguồn và kiểu
    // nội dung thay vì token). Token được cấp ở lần GET đầu tiên và đưa vào `locals` để form chèn
    // vào trường ẩn; request ghi không mang đúng token bị chặn TRƯỚC khi handler của trang chạy,
    // nên không trang nào quên được việc kiểm.
    // Astro bỏ một dấu `/` đầu khi chọn route, nên `//account` vẫn ra trang mà mọi phép so đường
    // dẫn dưới đây đều trượt; và `/en//host` rewrite thành URL khác host. Không đường dẫn thật nào
    // có `//` (`\` đã được URL đổi thành `/`): từ chối trước mọi thứ.
    // `%25` giải mã thành `%`, và `next(target)` giải mã thêm lần nữa: `/en/%2561ccount` qua mọi
    // phép so ở đây rồi vẫn ra `/account`. Không đường dẫn thật nào chứa ký tự `%`.
    if (
        context.url.pathname.includes('//') ||
        new URL(context.request.url).pathname.includes('%25')
    ) {
        return new Response('Not found.', {
            status: 404,
            headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
        });
    }
    // Mọi kiểm tra theo đường dẫn chạy trên đích rewrite, để `/en/admin/…` được bảo vệ như `/admin/…`.
    const target = localeRewriteTarget(context.url.pathname);
    const effectivePath = target ?? context.url.pathname;
    const isAccount = isUnder('/account', effectivePath);
    const isAdmin = isUnder('/admin', effectivePath);
    if (isAdmin || isAccount) {
        const existing = context.cookies.get(CSRF_COOKIE)?.value;
        if (!SAFE_METHODS.has(context.request.method)) {
            // Chặn ở đây thì cả bước kiểm CSRF lẫn trang không phải đọc một thân quá lớn.
            // Cookie hỏng thì đằng nào cũng 403, không đọc thân.
            const tooLarge =
                isWellFormedToken(existing) &&
                (await readTextLimited(context.request.clone(), MAX_FORM_BYTES)) === null;
            if (tooLarge) {
                return new Response('Request body too large.', {
                    status: 413,
                    headers: {
                        'Content-Type': 'text/plain; charset=utf-8',
                        'Cache-Control': 'no-store',
                        // Phần thân còn lại không được đọc: kết nối này không dùng lại được.
                        Connection: 'close',
                    },
                });
            }
            if (!(await requestHasValidCsrf(context.request, existing))) {
                return new Response('Request rejected: invalid CSRF token.', {
                    status: 403,
                    headers: {
                        'Content-Type': 'text/plain; charset=utf-8',
                        'Cache-Control': 'no-store',
                    },
                });
            }
            context.locals.csrfToken = existing as string;
        } else if (isWellFormedToken(existing)) {
            context.locals.csrfToken = existing;
        } else {
            const token = newCsrfToken();
            context.cookies.set(CSRF_COOKIE, token, {
                // Cố ý không HttpOnly — xem `core/api/csrf.ts`.
                httpOnly: false,
                secure: isSecureRequest(context.request, context.url),
                // `Lax` như phiên: mở liên kết từ thư không được cấp token mới, kẻo form đang mở
                // ở tab khác bị 403.
                sameSite: 'lax',
                path: '/',
            });
            context.locals.csrfToken = token;
        }
    }

    context.locals.user = null;
    context.locals.profile = null;
    context.locals.sessionUnknown = false;
    // Đăng xuất, đăng nhập lại hay đổi mật khẩu có thể đến trong lúc request này đang chờ refresh
    // hay đang dựng trang. Trình duyệt đã có trạng thái đúng từ chính lượt đó, nên response này
    // không ghi cookie phiên nào. Request tự mở phiên mới (cookie khác `saved`) thì giữ.
    let muteIfDropped = () => {};
    if (!NO_SESSION.has(effectivePath.replace(/\/$/, ''))) {
        const used = readSession(context.cookies).refresh;
        context.locals.user = await sessionUser(context, effectivePath);
        if (context.locals.user) context.locals.profile = readSession(context.cookies).profile;
        const saved = context.cookies.get(REFRESH_COOKIE)?.value;
        muteIfDropped = () => {
            // Trình duyệt có thể đã bỏ phiên bằng token cũ, hay bằng token mới mà request này vừa nhận.
            const over = [used, saved].some((token) => token && isDropped(token));
            if (over && context.cookies.get(REFRESH_COOKIE)?.value === saved)
                muteSession(context.cookies);
        };
        const redirect = gate(context, effectivePath);
        if (redirect) {
            muteIfDropped();
            return redirect;
        }
    }

    const res = await (target === null ? next() : next(target + context.url.search));
    muteIfDropped();

    // Chi gan cho HTML. Tai nguyen tinh (`/_astro/*.css`, `*.js`) khong can CSP, va gan CSP cho
    // chung lam trinh duyet phai parse mot header dai o moi file.
    const loai = res.headers.get('content-type') ?? '';
    if (!loai.includes('text/html')) return res;

    res.headers.set('content-security-policy', CSP);
    res.headers.set('x-content-type-options', 'nosniff');
    res.headers.set('x-frame-options', 'DENY');
    // `strict-origin-when-cross-origin` chu khong `no-referrer` nhu API: trang nguoi dung co lien
    // ket ra ngoai, va gui origin (khong gui duong dan) la muc vua du de khong ro ma chung tra.
    // Trang xác minh và đặt lại mang token trong URL: chỉ gửi origin, kể cả cùng nguồn. Không dùng
    // `no-referrer`: nó làm trình duyệt gửi `Origin: null` và form của chính trang bị từ chối.
    const tokenPage = /^\/account\/(verify|reset)\/?$/.test(effectivePath);
    res.headers.set(
        'referrer-policy',
        tokenPage ? 'strict-origin' : 'strict-origin-when-cross-origin',
    );
    res.headers.set(
        'permissions-policy',
        'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()',
    );
    res.headers.set('strict-transport-security', HSTS);

    // Khu vuc admin khong duoc nam trong bat ky cache nao: mot proxy giu lai trang /admin la mot
    // nguoi dung khac doc duoc danh sach job va canh bao.
    // `/account*` cũng vậy, và mọi trang dựng cho một người đã đăng nhập hay chưa hỏi được là ai.
    if (isAdmin) {
        res.headers.set('cache-control', 'no-store, no-cache, must-revalidate, private');
    } else if (isAccount || context.locals.user || context.locals.sessionUnknown) {
        res.headers.set('cache-control', 'private, no-store');
    }

    return res;
};
