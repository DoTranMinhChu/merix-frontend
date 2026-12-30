/**
 * Proxy `/api/tools/*` → lọc mã, kiểm thử ở máy chủ và cảnh báo của backend.
 *
 * Chỉ đúng các cặp phương thức và đường dẫn dưới đây: không bao giờ chuyển tiếp đường dẫn hay truy
 * vấn tuỳ ý (kể cả `/api/v1/admin/*`, `/api/v1/dev/*`). Mọi phản hồi `no-store`, và chỉ gồm các
 * trường của hợp đồng.
 */
import type { APIRoute } from 'astro';
import { tokenClaims } from '@core/api/account-types';
import { readTextLimited } from '@core/api/body';
import { request as callBackend, type ErrorPosition } from '@core/api/client';
import { isSameOrigin, readSession } from '@core/api/session';
import { pickAlerts, pickFires, pickScan, pickTest } from '@core/api/tools';

/** Công thức 64 KB dài gấp đôi khi mọi ký tự phải thoát trong JSON, cộng phần còn lại. */
const MAX_BODY_BYTES = 140_000;
/** Dài hơn hạn 5 giây của `main-service`, để nhận được mã lỗi của chính nó. */
const TIMEOUT_MS = 6000;
const ID = '([1-9]\\d{0,14})';
/** 128 bit ngẫu nhiên, viết kiểu nào cũng được: base64url (22), hex (32) hay UUID (36). */
const SCAN_ID = '([A-Za-z0-9_-]{22,36})';

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

interface Route {
    pattern: RegExp;
    /** `$1` là id trong `pattern`. */
    path: string;
    methods: Method[];
    /** Chỉ giữ các trường của hợp đồng. */
    clean: (data: unknown) => unknown;
    /** Khách cũng dùng được: không có phiên thì gửi không kèm token. */
    guest?: true;
    /** Trình duyệt bỏ request thì bỏ luôn lời gọi backend. Không dùng cho request ghi. */
    abortable?: true;
}

const ROUTES: Route[] = [
    { pattern: /^scans$/, path: 'scans', methods: ['POST'], clean: pickScan, guest: true },
    {
        pattern: new RegExp(`^scans/${SCAN_ID}$`),
        path: 'scans/$1',
        methods: ['GET', 'DELETE'],
        clean: pickScan,
        guest: true,
    },
    {
        pattern: new RegExp(`^tests/${ID}$`),
        path: 'indicator-versions/$1/test',
        methods: ['POST'],
        clean: pickTest,
        abortable: true,
    },
    {
        pattern: /^draft-tests$/,
        path: 'me/formula-tests',
        methods: ['POST'],
        clean: pickTest,
        abortable: true,
    },
    { pattern: /^alerts$/, path: 'me/alerts', methods: ['GET', 'POST'], clean: pickAlerts },
    {
        pattern: new RegExp(`^alerts/${ID}$`),
        path: 'me/alerts/$1',
        methods: ['PATCH', 'DELETE'],
        clean: pickAlerts,
    },
    { pattern: /^alert-fires$/, path: 'me/alert-fires', methods: ['GET'], clean: pickFires },
];

/**
 * Người gọi có gửi chính công thức bị lỗi không. Với `versionId`, vị trí lỗi chỉ có thể là của
 * công thức người khác.
 */
function sentSource(path: string, rawBody = ''): boolean {
    if (path === 'draft-tests') return true;
    if (path !== 'scans' && path !== 'alerts') return false;
    try {
        const { target } = JSON.parse(rawBody);
        return typeof target.source === 'string' && !('versionId' in target);
    } catch {
        return false;
    }
}

const NO_STORE = { 'Cache-Control': 'no-store' };
const fail = (
    status: number,
    code: string,
    headers?: Record<string, string>,
    position?: ErrorPosition,
) => Response.json({ code, position }, { status, headers: { ...NO_STORE, ...headers } });

export const ALL: APIRoute = async ({ url, request, cookies, locals, clientAddress }) => {
    // Astro đã giải mã đường dẫn một lần trước khi tới đây (`%61lerts` là `alerts`). Không mẫu nào
    // nhận `%`, nên phần còn mã hoá (`%2F`, mã hoá hai lần) bị từ chối, không được giải mã tiếp.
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
    const account = request.headers.get('x-merix-account');
    if (claims) {
        // Trang dựng cho một tài khoản (hay cho khách), cookie có thể đã sang tài khoản khác ở tab
        // khác. Lọc mã cũng từ chối: nó tính vào hạn mức của tài khoản.
        if (account !== String(claims.id)) return fail(401, 'ACCOUNT_MISMATCH');
    } else if (!target.guest || (method === 'POST' && account)) {
        // Trang ghi tên một người mà phiên đã hết: không lặng lẽ quét theo hạn mức của khách. Lượt
        // đang chạy thì vẫn hỏi và huỷ được, vì mã của nó là quyền.
        // Mã riêng: `retryExpired` chỉ gửi lại khi chắc chắn backend chưa nhận request.
        return locals.sessionUnknown ? fail(503, 'SESSION_UNKNOWN') : fail(401, 'UNAUTHORIZED');
    }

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
            signal: target.abortable && request.signal,
        },
    );
    if (result.kind === 'error')
        return fail(
            result.status >= 400 ? result.status : 503,
            result.code,
            result.retryAfter === undefined
                ? undefined
                : { 'Retry-After': String(result.retryAfter) },
            sentSource(path, rawBody) ? result.position : undefined,
        );
    // Đã xoá là 204, không gì khác.
    if (method === 'DELETE')
        return result.data === null && !result.unreadable
            ? new Response(null, { status: 204, headers: NO_STORE })
            : fail(502, 'BAD_GATEWAY');
    const data = target.clean(result.data);
    return data === null ? fail(502, 'BAD_GATEWAY') : Response.json(data, { headers: NO_STORE });
};
