/**
 * Proxy `/api/community/*` → `/api/v1/me/community/*` và `/api/v1/me/notifications/*`, mang token từ
 * cookie `HttpOnly`.
 *
 * Chỉ đúng các cặp phương thức và đường dẫn dưới đây. Kiểm duyệt và quản trị không đi qua đây: trang
 * của họ là form do máy chủ xử lý. Trả lời chỉ gồm trường hợp đồng nêu tên, lỗi chỉ gồm mã: backend có
 * trả sai thì thứ thừa cũng không tới trình duyệt.
 */
import type { APIRoute } from 'astro';
import { tokenClaims } from '@core/api/account-types';
import { readTextLimited } from '@core/api/body';
import { request as callBackend } from '@core/api/client';
import { isSameOrigin, readSession } from '@core/api/session';

const MAX_BODY_BYTES = 16 * 1024;
const TIMEOUT_MS = 6000;
const ID = '[1-9]\\d{0,17}';
const HANDLE = '[a-z][a-z0-9_]{2,23}';

interface Route {
    pattern: RegExp;
    methods: string[];
    /** Đường của backend dưới `/api/v1/me/`; `id` là phần trong ngoặc của mẫu. */
    path: (id: string) => string;
    /** Các phương thức có thân. */
    body?: string[];
    /** Trường duy nhất được trả về; thiếu thì trả 204. */
    field?: 'likeCount' | 'followerCount' | 'commentId' | 'count';
}

const ROUTES: Route[] = [
    {
        pattern: new RegExp(`^likes/(${ID})$`),
        methods: ['PUT', 'DELETE'],
        path: (id) => `community/likes/${id}`,
        field: 'likeCount',
    },
    {
        pattern: new RegExp(`^follows/(${HANDLE})$`),
        methods: ['PUT', 'DELETE'],
        path: (handle) => `community/follows/${handle}`,
        field: 'followerCount',
    },
    {
        pattern: new RegExp(`^pins/(${ID})$`),
        methods: ['PUT', 'DELETE'],
        path: (id) => `community/pins/${id}`,
    },
    {
        pattern: /^comments$/,
        methods: ['POST'],
        path: () => 'community/comments',
        body: ['POST'],
        field: 'commentId',
    },
    {
        pattern: new RegExp(`^comments/(${ID})$`),
        methods: ['PATCH', 'DELETE'],
        path: (id) => `community/comments/${id}`,
        body: ['PATCH'],
    },
    {
        pattern: /^reports$/,
        methods: ['POST'],
        path: () => 'community/reports',
        body: ['POST'],
    },
    {
        pattern: /^unread$/,
        methods: ['GET'],
        path: () => 'notifications/unread',
        field: 'count',
    },
    {
        pattern: /^notifications\/read$/,
        methods: ['PUT'],
        path: () => 'notifications/read',
        body: ['PUT'],
    },
];

const NO_STORE = { 'Cache-Control': 'no-store' };
const fail = (status: number, code: string, more?: Record<string, string>) =>
    Response.json({ code }, { status, headers: { ...NO_STORE, ...more } });

/** Giá trị đúng kiểu của `field`, hay `null`. Chặt hơn `pick` chung: `pick` không xem kiểu của giá trị. */
function fieldValue(data: unknown, field: NonNullable<Route['field']>): string | number | null {
    const value = (data as Record<string, unknown> | null)?.[field];
    if (field === 'commentId')
        return typeof value === 'string' && new RegExp(`^${ID}$`).test(value) ? value : null;
    return Number.isSafeInteger(value) && (value as number) >= 0 ? (value as number) : null;
}

export const ALL: APIRoute = async ({ url, request, cookies, locals, clientAddress }) => {
    // So trên đường dẫn chưa giải mã thêm: đoạn hợp lệ chỉ gồm chữ thường, số và `_`, nên mọi `%`,
    // `.` và `/` thừa đều trượt, dù mã hoá mấy lần.
    const path = url.pathname.replace(/^\/api\/community\//, '');
    const route = ROUTES.find((r) => r.pattern.test(path));
    if (!route) return fail(404, 'NOT_FOUND');
    const { method } = request;
    if (!route.methods.includes(method)) return fail(405, 'METHOD_NOT_ALLOWED');

    if (method !== 'GET') {
        if (!isSameOrigin(request, url)) return fail(403, 'FORBIDDEN');
        const type = request.headers.get('content-type')?.toLowerCase() ?? '';
        if (!type.startsWith('application/json')) return fail(415, 'UNSUPPORTED_MEDIA_TYPE');
    }
    // Middleware đã thử làm mới phiên trước khi tới đây.
    const { token } = readSession(cookies);
    const claims = token && tokenClaims(token);
    if (!token || !claims)
        // Mã riêng: `retryExpired` chỉ gửi lại khi chắc chắn backend chưa nhận request.
        return locals.sessionUnknown ? fail(503, 'SESSION_UNKNOWN') : fail(401, 'UNAUTHORIZED');
    // Trang dựng cho một tài khoản (hay cho khách), cookie có thể đã đổi ở thẻ khác.
    if (request.headers.get('x-merix-account') !== String(claims.id))
        return fail(401, 'ACCOUNT_MISMATCH');

    let rawBody: string | undefined;
    if (route.body?.includes(method)) {
        const text = await readTextLimited(request, MAX_BODY_BYTES);
        // Phần thân còn lại không được đọc: kết nối này không dùng lại được.
        if (text === null) return fail(413, 'REQUEST_TOO_LARGE', { Connection: 'close' });
        rawBody = text;
    }

    const id = route.pattern.exec(path)![1] ?? '';
    const result = await callBackend<unknown>(`/api/v1/me/${route.path(id)}`, {
        method: method as 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
        token,
        rawBody,
        clientIp: clientAddress,
        timeoutMs: TIMEOUT_MS,
    });
    if (result.kind === 'error') {
        const code = /^[A-Z][A-Z0-9_]{0,63}$/.test(result.code) ? result.code : 'UNKNOWN';
        return fail(
            result.status >= 400 ? result.status : 503,
            code,
            result.retryAfter === undefined
                ? undefined
                : { 'Retry-After': String(result.retryAfter) },
        );
    }
    // Một trang HTML mang mã 200 không phải là việc đã làm xong.
    if (result.unreadable) return fail(502, 'BAD_GATEWAY');
    if (!route.field) return new Response(null, { status: 204, headers: NO_STORE });
    const value = fieldValue(result.data, route.field);
    return value === null
        ? fail(502, 'BAD_GATEWAY')
        : Response.json({ [route.field]: value }, { headers: NO_STORE });
};
