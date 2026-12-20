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
import { resolveLocale } from '@core/i18n';
import { isSecureRequest } from '@core/api/session';
import { CSRF_COOKIE, isWellFormedToken, newCsrfToken, requestHasValidCsrf } from '@core/api/csrf';

/** `/admin` và mọi đường dẫn con, nhưng không phải `/administrator`. */
function isAdminPath(pathname: string): boolean {
    return pathname === '/admin' || pathname.startsWith('/admin/');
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

    // CSRF double-submit cho khu vực admin. Token được cấp ở lần GET đầu tiên và đưa vào
    // `locals` để form chèn vào trường ẩn; request ghi không mang đúng token bị chặn TRƯỚC khi handler
    // của trang chạy, nên không trang admin nào quên được việc kiểm.
    // Mọi kiểm tra theo đường dẫn chạy trên đích rewrite, để `/en/admin/…` được bảo vệ như `/admin/…`.
    const target = localeRewriteTarget(context.url.pathname);
    // `/en//evil.test/admin` rewrite thành `//evil.test/admin`, một URL khác host: chặn trước mọi thứ.
    if (target && /^\/[/\\]/.test(target)) {
        return new Response('Not found.', {
            status: 404,
            headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
        });
    }
    const effectivePath = target ?? context.url.pathname;
    if (isAdminPath(effectivePath)) {
        const existing = context.cookies.get(CSRF_COOKIE)?.value;
        if (!SAFE_METHODS.has(context.request.method)) {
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
                sameSite: 'strict',
                path: '/',
            });
            context.locals.csrfToken = token;
        }
    }

    const res = await (target === null ? next() : next(target + context.url.search));

    // Chi gan cho HTML. Tai nguyen tinh (`/_astro/*.css`, `*.js`) khong can CSP, va gan CSP cho
    // chung lam trinh duyet phai parse mot header dai o moi file.
    const loai = res.headers.get('content-type') ?? '';
    if (!loai.includes('text/html')) return res;

    res.headers.set('content-security-policy', CSP);
    res.headers.set('x-content-type-options', 'nosniff');
    res.headers.set('x-frame-options', 'DENY');
    // `strict-origin-when-cross-origin` chu khong `no-referrer` nhu API: trang nguoi dung co lien
    // ket ra ngoai, va gui origin (khong gui duong dan) la muc vua du de khong ro ma chung tra.
    res.headers.set('referrer-policy', 'strict-origin-when-cross-origin');
    res.headers.set(
        'permissions-policy',
        'accelerometer=(), camera=(), geolocation=(), gyroscope=(), magnetometer=(), microphone=(), payment=(), usb=()',
    );
    res.headers.set('strict-transport-security', HSTS);

    // Khu vuc admin khong duoc nam trong bat ky cache nao: mot proxy giu lai trang /admin la mot
    // nguoi dung khac doc duoc danh sach job va canh bao.
    if (isAdminPath(effectivePath)) {
        res.headers.set('cache-control', 'no-store, no-cache, must-revalidate, private');
    }

    return res;
};
