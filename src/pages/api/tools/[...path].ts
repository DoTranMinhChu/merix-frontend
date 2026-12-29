/**
 * Proxy `/api/tools/*` → lọc mã, kiểm thử ở máy chủ và cảnh báo của backend.
 *
 * Chỉ đúng các cặp phương thức và đường dẫn dưới đây: không bao giờ chuyển tiếp đường dẫn hay truy
 * vấn tuỳ ý (kể cả `/api/v1/admin/*`, `/api/v1/dev/*`). Mọi phản hồi `no-store`.
 */
import type { APIRoute } from 'astro';
import { tokenClaims } from '@core/api/account-types';
import { readTextLimited } from '@core/api/body';
import { request as callBackend } from '@core/api/client';
import { isSameOrigin, readSession } from '@core/api/session';

/** Công thức 64 KB dài gấp đôi khi mọi ký tự phải thoát trong JSON, cộng phần còn lại. */
const MAX_BODY_BYTES = 140_000;
const TIMEOUT_MS = 5000;
const ID = '([1-9]\\d{0,14})';
/** 128 bit ngẫu nhiên, viết kiểu nào cũng được: base64url (22), hex (32) hay UUID (36). */
const SCAN_ID = '([A-Za-z0-9_-]{22,36})';

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

interface Route {
    pattern: RegExp;
    /** `$1` là id trong `pattern`. */
    path: string;
    methods: Method[];
    /** Khách cũng dùng được: không có phiên thì gửi không kèm token. */
    guest?: true;
}

const ROUTES: Route[] = [
    { pattern: /^scans$/, path: 'scans', methods: ['POST'], guest: true },
    {
        pattern: new RegExp(`^scans/${SCAN_ID}$`),
        path: 'scans/$1',
        methods: ['GET', 'DELETE'],
        guest: true,
    },
    {
        pattern: new RegExp(`^tests/${ID}$`),
        path: 'indicator-versions/$1/test',
        methods: ['POST'],
    },
    { pattern: /^draft-tests$/, path: 'me/formula-tests', methods: ['POST'] },
    { pattern: /^alerts$/, path: 'me/alerts', methods: ['GET', 'POST'] },
    {
        pattern: new RegExp(`^alerts/${ID}$`),
        path: 'me/alerts/$1',
        methods: ['PATCH', 'DELETE'],
    },
    { pattern: /^alert-fires$/, path: 'me/alert-fires', methods: ['GET'] },
];

const NO_STORE = { 'Cache-Control': 'no-store' };
const fail = (status: number, code: string, headers?: Record<string, string>) =>
    Response.json({ code }, { status, headers: { ...NO_STORE, ...headers } });

export const ALL: APIRoute = async ({ url, request, cookies, clientAddress }) => {
    // So trên đường dẫn thô: không mẫu nào nhận `%`, nên mọi dạng mã hoá đều bị từ chối.
    const path = url.pathname.replace(/^\/api\/tools\//, '');
    const target = ROUTES.find((r) => r.pattern.test(path));
    if (!target) return fail(404, 'NOT_FOUND');
    const method = request.method as Method;
    if (!target.methods.includes(method)) return fail(405, 'METHOD_NOT_ALLOWED');

    const hasBody = method === 'POST' || method === 'PATCH';
    if (method !== 'GET' && !isSameOrigin(request, url)) return fail(403, 'FORBIDDEN');
    const type = request.headers.get('content-type')?.toLowerCase() ?? '';
    if (hasBody && !type.startsWith('application/json')) return fail(415, 'UNSUPPORTED_MEDIA_TYPE');

    // Middleware đã thử làm mới phiên trước khi tới đây.
    const { token } = readSession(cookies);
    const claims = token && tokenClaims(token);
    if (claims) {
        // Trang dựng cho một tài khoản, cookie có thể đã sang tài khoản khác ở tab khác. Trang dựng
        // lúc chưa đăng nhập không ghi tài khoản nào: vẫn lọc mã được, bằng phiên hiện có.
        const account = request.headers.get('x-merix-account');
        if (account !== String(claims.id) && !(target.guest && account === null))
            return fail(401, 'ACCOUNT_MISMATCH');
    } else if (!target.guest) return fail(401, 'UNAUTHORIZED');

    let rawBody: string | undefined;
    if (hasBody) {
        const text = await readTextLimited(request, MAX_BODY_BYTES);
        // Phần thân còn lại không được đọc: kết nối này không dùng lại được.
        if (text === null) return fail(413, 'SOURCE_TOO_LARGE', { Connection: 'close' });
        rawBody = text;
    }

    const result = await callBackend<unknown>(
        `/api/v1/${path.replace(target.pattern, target.path)}`,
        {
            method,
            token: claims ? token! : undefined,
            rawBody,
            // Backend đếm hạn mức của khách theo địa chỉ này.
            clientIp: clientAddress,
            timeoutMs: TIMEOUT_MS,
        },
    );
    if (result.kind === 'error')
        return fail(
            result.status >= 400 ? result.status : 503,
            result.code,
            result.retryAfter === undefined
                ? undefined
                : { 'Retry-After': String(result.retryAfter) },
        );
    if (result.data !== null) return Response.json(result.data, { headers: NO_STORE });
    // `data` rỗng chỉ đúng với 204 của DELETE; ở chỗ khác là thân đứt giữa chừng hay không phải JSON.
    return method === 'DELETE'
        ? new Response(null, { status: 204, headers: NO_STORE })
        : fail(502, 'BAD_GATEWAY');
};
