/**
 * Proxy `/api/library/*` → thư viện chỉ báo của backend.
 *
 * Chỉ đúng các cặp phương thức và đường dẫn dưới đây: không bao giờ chuyển tiếp đường dẫn tuỳ ý
 * (kể cả `/api/v1/admin/*`). Mọi phản hồi `no-store`: bundle mang `latest` và trạng thái gỡ.
 *
 * Lớp chặn thứ hai cho công thức ẩn, phòng khi backend trả sai: danh sách, bundle và kết quả chạy
 * chỉ gồm các trường của hợp đồng, bundle bỏ mã của bản không mở, lỗi không kèm `message`.
 */
import type { APIRoute } from 'astro';
import { tokenClaims } from '@core/api/account-types';
import { request as callBackend, SSR_BUDGET_MS } from '@core/api/client';
import type { Signal } from '@merix/formula';
import { pickBundle, pickPage, pickRun, pickVersions } from '@core/api/library';
import { readTextLimited } from '@core/api/body';
import { isSameOrigin, readSession } from '@core/api/session';

const MAX_BODY_BYTES = 200_000;
/** Đăng, chạy và đọc mã ẩn: phải dài hơn hạn 5 giây của `main-service`. */
const SLOW_TIMEOUT_MS = 6000;
const ID = '[1-9]\\d{0,14}';
/** Mã định danh của một chỉ báo, như `slugError`. */
const SLUG = '[a-z][a-z0-9_]{2,39}';
/** Ba giá trị của hợp đồng; `SELL` không nằm trong đó. */
const SIGNALS: readonly string[] = ['FILTER', 'COLUMN', 'BUY'] satisfies Signal[];

type Method = 'GET' | 'POST' | 'PATCH' | 'PUT';

interface Route {
    pattern: RegExp;
    method: Method;
    path: (id: string) => string;
    /** Không cần phiên và không gửi token. */
    open?: true;
    /** Trang của khách cũng dùng được, khi đó không gửi token. */
    guest?: true;
    /** Thân mang mã nguồn của người gọi: chỉ khi đó vị trí của lỗi mới được trả về. */
    sendsSource?: true;
    /** Tham số truy vấn được chuyển tiếp. */
    query?: string[];
    timeoutMs?: number;
    /** Lọc dữ liệu trước khi trả cho trình duyệt. */
    clean?: (data: unknown) => unknown;
    /** Trình duyệt bỏ request thì bỏ luôn lời gọi backend. Không dùng cho request ghi. */
    abortable?: true;
}

const route = (pattern: string, method: Method, path: Route['path'], more?: Partial<Route>) => ({
    ...more,
    pattern: new RegExp(`^${pattern}$`),
    method,
    path,
});

const ROUTES: Route[] = [
    route('indicators', 'GET', () => 'indicators', {
        open: true,
        query: ['q', 'category', 'signal', 'sort', 'author', 'after', 'limit'],
        clean: pickPage,
    }),
    route(`indicators/(${SLUG})`, 'GET', (slug) => `indicators/${slug}`, {
        open: true,
        clean: pickVersions,
    }),
    route('bundle', 'GET', () => 'indicator-bundles', {
        open: true,
        query: ['id', 'refs'],
        clean: pickBundle,
    }),
    route('mine', 'GET', () => 'me/indicators'),
    route('mine', 'POST', () => 'me/indicators', { timeoutMs: SLOW_TIMEOUT_MS, sendsSource: true }),
    route(`mine/(${ID})/versions`, 'POST', (id) => `me/indicators/${id}/versions`, {
        timeoutMs: SLOW_TIMEOUT_MS,
        sendsSource: true,
    }),
    route(`mine/versions/(${ID})/source`, 'GET', (id) => `me/indicator-versions/${id}/source`, {
        timeoutMs: SLOW_TIMEOUT_MS,
    }),
    route('draft-run', 'POST', () => 'me/formula-runs', {
        timeoutMs: SLOW_TIMEOUT_MS,
        sendsSource: true,
        clean: pickRun,
        abortable: true,
    }),
    route(`run/(${ID})`, 'POST', (id) => `indicator-versions/${id}/run`, {
        guest: true,
        timeoutMs: SLOW_TIMEOUT_MS,
        clean: pickRun,
        abortable: true,
    }),
    route(`mine/(${ID})`, 'PATCH', (id) => `me/indicators/${id}`),
    route(`uses/(${ID})`, 'PUT', (id) => `me/indicator-uses/${id}`),
];

const NO_STORE = { 'Cache-Control': 'no-store' };
const fail = (status: number, code: string) =>
    Response.json({ code }, { status, headers: NO_STORE });

export const ALL: APIRoute = async ({ url, request, cookies, locals, clientAddress }) => {
    // So trên đường dẫn thô: mọi đoạn hợp lệ chỉ gồm chữ thường và số, không cần giải mã.
    const path = url.pathname.replace(/^\/api\/library\//, '');
    const matches = ROUTES.filter((r) => r.pattern.test(path));
    if (!matches.length) return fail(404, 'NOT_FOUND');
    const target = matches.find((r) => r.method === request.method);
    if (!target) return fail(405, 'METHOD_NOT_ALLOWED');

    const write = target.method !== 'GET';
    const hasBody = write && target.method !== 'PUT';
    if (write && !isSameOrigin(request, url)) return fail(403, 'FORBIDDEN');
    const type = request.headers.get('content-type')?.toLowerCase() ?? '';
    if (hasBody && !type.startsWith('application/json')) return fail(415, 'UNSUPPORTED_MEDIA_TYPE');

    let token: string | undefined;
    if (!target.open) {
        // Middleware đã thử làm mới phiên trước khi tới đây.
        const session = readSession(cookies).token;
        const claims = session && tokenClaims(session);
        const account = request.headers.get('x-merix-account');
        if (session && claims) {
            // Trang dựng cho một tài khoản, cookie có thể đã sang tài khoản khác ở tab khác. Cả
            // `run` cũng từ chối: nó tính vào hạn mức của tài khoản.
            if (account !== String(claims.id)) return fail(401, 'ACCOUNT_MISMATCH');
            token = session;
            // Trang ghi tên một người mà phiên đã hết: không lặng lẽ chạy theo hạn mức của khách.
        } else if (!target.guest || account)
            // Mã riêng: `retryExpired` chỉ gửi lại khi chắc chắn backend chưa nhận request.
            return locals.sessionUnknown ? fail(503, 'SESSION_UNKNOWN') : fail(401, 'UNAUTHORIZED');
    }

    let rawBody: string | undefined;
    if (hasBody) {
        const text = await readTextLimited(request, MAX_BODY_BYTES);
        if (text === null) {
            // `run` không mang mã nguồn.
            const res = fail(413, target.guest ? 'REQUEST_TOO_LARGE' : 'SOURCE_TOO_LARGE');
            // Phần thân còn lại không được đọc: kết nối này không dùng lại được.
            res.headers.set('Connection', 'close');
            return res;
        }
        rawBody = text;
    }

    const params = new URLSearchParams();
    for (const name of target.query ?? []) {
        const value = url.searchParams.get(name);
        if (value !== null) params.set(name, value);
    }
    // Bỏ qua một giá trị lạ thì danh sách không lọc trông như đã lọc.
    const signal = params.get('signal');
    if (signal !== null && !SIGNALS.includes(signal)) return fail(400, 'BAD_REQUEST');
    const query = params.size ? `?${params}` : '';
    const id = target.pattern.exec(path)![1] ?? '';

    const result = await callBackend<unknown>(`/api/v1/${target.path(id)}${query}`, {
        method: target.method,
        token,
        rawBody,
        clientIp: clientAddress,
        timeoutMs: target.timeoutMs ?? SSR_BUDGET_MS.core,
        signal: target.abortable && request.signal,
    });
    if (result.kind === 'error') {
        const headers: Record<string, string> = { ...NO_STORE };
        if (result.retryAfter !== undefined) headers['Retry-After'] = String(result.retryAfter);
        // Không gửi mã nào thì vị trí chỉ có thể là của công thức người khác.
        const position = target.sendsSource && result.position;
        return Response.json(
            { code: result.code, position },
            { status: result.status >= 400 ? result.status : 503, headers },
        );
    }
    const data = target.clean ? target.clean(result.data) : result.data;
    if (data !== null) return Response.json(data, { headers: NO_STORE });
    // Chỉ `uses` trả 204; ở chỗ khác `data` rỗng là thân đứt giữa chừng hay không phải JSON.
    return target.method === 'PUT'
        ? new Response(null, { status: 204, headers: NO_STORE })
        : fail(502, 'BAD_GATEWAY');
};
