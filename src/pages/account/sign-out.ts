/**
 * `POST /account/sign-out` — thu hồi phiên ở backend rồi xoá cookie.
 *
 * Chỉ nhận POST: đăng xuất bằng GET thì một thẻ `<img>` ở trang bất kỳ cũng đăng xuất được người
 * dùng.
 */
import type { APIRoute } from 'astro';
import { localePath } from '@core/i18n';
import { signOutBackend } from '@core/api/account';
import {
    clearSession,
    forgetRefresh,
    isSameOrigin,
    readSession,
    rejectCrossOrigin,
} from '@core/api/session';

export const POST: APIRoute = async ({ cookies, locals, request, url, clientAddress }) => {
    if (!isSameOrigin(request, url)) return rejectCrossOrigin();

    const { refresh } = readSession(cookies);
    // Backend không với tới được vẫn đăng xuất: phiên ở trình duyệt này phải mất.
    if (refresh) {
        forgetRefresh(refresh);
        await signOutBackend(refresh, clientAddress);
    }
    clearSession(cookies);
    return new Response(null, {
        status: 303,
        headers: { Location: localePath(locals.locale, '/') },
    });
};

export const GET: APIRoute = () =>
    new Response('Sign out requires POST.', { status: 405, headers: { Allow: 'POST' } });
