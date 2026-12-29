/**
 * Proxy `/api/account/*` → `/api/v1/me/*`, mang token từ cookie `HttpOnly`.
 *
 * Chỉ đúng các cặp phương thức và đường dẫn dưới đây: không bao giờ chuyển tiếp đường dẫn tuỳ ý
 * (kể cả `/api/v1/dev/*`).
 */
import type { APIRoute } from 'astro';
import { tokenClaims } from '@core/api/account-types';
import { request as callBackend } from '@core/api/client';
import { readTextLimited } from '@core/api/body';
import { isSameOrigin, readSession } from '@core/api/session';
import { DOC_KINDS } from '../../../account/units';

/** Trên trần 1 MiB của một tài liệu, chừa chỗ cho phần bọc `{"body":…,"version":n}`. */
const MAX_BODY_BYTES = 1_100_000;
// Cùng mẫu với `KEY_PATTERN` và `LIST_ID_PATTERN` của backend (id danh mục không có dấu chấm).
const KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const LIST_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

type Method = 'GET' | 'PUT' | 'DELETE';

const fail = (status: number, code: string) =>
    Response.json({ code }, { status, headers: { 'Cache-Control': 'no-store' } });

function route(pathname: string): { path: string; methods: Method[] } | null {
    let parts: string[];
    try {
        // Giải mã từng đoạn: `%2F` thành `/` trong một đoạn và bị mẫu từ chối.
        parts = pathname
            .replace(/^\/api\/account\//, '')
            .split('/')
            .map(decodeURIComponent);
    } catch {
        return null;
    }
    const [head, a = '', b = ''] = parts;
    if (head === 'sync' && parts.length === 1) return { path: '/api/v1/me/sync', methods: ['GET'] };
    if (head === 'watchlists' && parts.length === 2 && LIST_ID.test(a))
        return { path: `/api/v1/me/watchlists/${a}`, methods: ['PUT', 'DELETE'] };
    if (
        head === 'documents' &&
        parts.length === 3 &&
        (DOC_KINDS as readonly string[]).includes(a) &&
        KEY.test(b)
    )
        return { path: `/api/v1/me/documents/${a}/${b}`, methods: ['GET', 'PUT', 'DELETE'] };
    return null;
}

export const ALL: APIRoute = async ({ url, request, cookies, locals, clientAddress }) => {
    const target = route(url.pathname);
    if (!target) return fail(400, 'BAD_REQUEST');
    const method = request.method as Method;
    if (!target.methods.includes(method)) return fail(405, 'METHOD_NOT_ALLOWED');

    if (method !== 'GET') {
        if (!isSameOrigin(request, url)) return fail(403, 'FORBIDDEN');
        const type = request.headers.get('content-type')?.toLowerCase() ?? '';
        if (!type.startsWith('application/json')) return fail(415, 'UNSUPPORTED_MEDIA_TYPE');
    }
    // Middleware đã thử làm mới phiên trước khi tới đây.
    const { token } = readSession(cookies);
    const claims = token && tokenClaims(token);
    if (!token || !claims)
        // Không hỏi được backend thì chưa biết phiên còn hay hết: 503 để đồng bộ tự thử lại.
        return locals.sessionUnknown ? fail(503, 'BACKEND_UNREACHABLE') : fail(401, 'UNAUTHORIZED');
    // Trang dựng cho một tài khoản, cookie có thể đã sang tài khoản khác ở tab khác.
    if (request.headers.get('x-merix-account') !== String(claims.id))
        return fail(401, 'ACCOUNT_MISMATCH');

    let path = target.path;
    let rawBody: string | undefined;
    if (method === 'DELETE') {
        const version = url.searchParams.get('version') ?? '';
        if (!/^\d+$/.test(version)) return fail(400, 'BAD_REQUEST');
        path += `?version=${version}`;
    } else if (method === 'PUT') {
        const text = await readTextLimited(request, MAX_BODY_BYTES);
        if (text === null) {
            const res = fail(413, 'DOCUMENT_TOO_LARGE');
            // Như form: phần thân còn lại không được đọc, kết nối này không dùng lại được.
            res.headers.set('Connection', 'close');
            return res;
        }
        rawBody = text;
    }

    const result = await callBackend<unknown>(path, {
        method,
        token,
        rawBody,
        clientIp: clientAddress,
    });
    const headers: Record<string, string> = { 'Cache-Control': 'no-store' };
    if (result.kind === 'error') {
        if (result.retryAfter !== undefined) headers['Retry-After'] = String(result.retryAfter);
        return Response.json(
            { code: result.code, message: result.message },
            { status: result.status >= 400 ? result.status : 503, headers },
        );
    }
    if (result.data !== null) return Response.json(result.data, { headers });
    // `data` rỗng chỉ đúng với 204 của DELETE; ở GET và PUT đó là thân đứt giữa chừng hay không
    // phải JSON.
    return method === 'DELETE'
        ? new Response(null, { status: 204, headers })
        : fail(502, 'BAD_GATEWAY');
};
