/**
 * Proxy `/api/account`. Tên file bắt đầu bằng `_` để Astro không biến nó thành một route.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));
import { onRequest } from '../../middleware';
import { ALL } from './account/[...path]';

let calls: { url: string; init: RequestInit }[];
let reply: () => Response;
let lastRequest: Request;

beforeEach(() => {
    calls = [];
    reply = () => Response.json({ version: 4, updatedAt: '2026-12-29T00:00:00Z' });
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            calls.push({ url, init });
            return reply();
        }),
    );
});
afterEach(() => vi.unstubAllGlobals());

interface Call {
    method?: string;
    body?: string;
    origin?: string;
    type?: string;
    token?: string | null;
    /** Tài khoản trang nói nó thuộc về; null là không gửi. */
    account?: string | null;
    /** Middleware không hỏi được backend về phiên này. */
    unknown?: boolean;
}

const jwt = (sub: string, exp = Math.floor(Date.now() / 1000) + 900) => {
    const claims = JSON.stringify({ sub, email: 'a@b.test', roles: ['user'], exp });
    return `x.${Buffer.from(claims).toString('base64url')}.y`;
};
const TOKEN = jwt('7');

function call(path: string, options: Call = {}): Promise<Response> {
    const {
        method = 'GET',
        body,
        origin = 'http://localhost',
        type = 'application/json',
        token = TOKEN,
        account = '7',
    } = options;
    const url = new URL(`http://localhost/api/account/${path}`);
    const headers: Record<string, string> = { origin };
    if (method !== 'GET') headers['content-type'] = type;
    if (account !== null) headers['x-merix-account'] = account;
    lastRequest = new Request(url, { method, headers, body });
    return ALL({
        url,
        request: lastRequest,
        locals: { sessionUnknown: options.unknown ?? false },
        cookies: {
            get: (name: string) =>
                name === 'merix_at' && token !== null ? { value: token } : undefined,
        },
        clientAddress: '203.0.113.7',
    } as unknown as Parameters<typeof ALL>[0]) as Promise<Response>;
}

const BODY = '{"body":{"n":1e21,"s":"\\u2028"},"version":3}';
const put = (path: string, options: Call = {}) =>
    call(path, { method: 'PUT', body: BODY, ...options });

describe('/api/account', () => {
    it('forwards an allowed document write with the session token', async () => {
        const res = await put('documents/drawings/FPT');
        expect(res.status).toBe(200);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(await res.json()).toEqual({ version: 4, updatedAt: '2026-12-29T00:00:00Z' });
        expect(calls[0]!.url).toBe('http://backend.test/api/v1/me/documents/drawings/FPT');
        expect(calls[0]!.init.method).toBe('PUT');
        expect(calls[0]!.init.body).toBe(BODY);
        expect(calls[0]!.init.headers).toMatchObject({
            Authorization: `Bearer ${TOKEN}`,
            'X-Forwarded-For': '203.0.113.7',
        });
    });

    it('forwards sync, document reads and watchlist writes', async () => {
        await call('sync');
        await call('documents/workspace/default');
        await put('watchlists/w-1');
        expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([
            'GET http://backend.test/api/v1/me/sync',
            'GET http://backend.test/api/v1/me/documents/workspace/default',
            'PUT http://backend.test/api/v1/me/watchlists/w-1',
        ]);
    });

    it('forwards indicator drafts', async () => {
        const path = 'documents/customIndicators/0b0c1d2e-0000-4000-8000-000000000000';
        expect((await put(path)).status).toBe(200);
        await call(path);
        await call(`${path}?version=4`, { method: 'DELETE' });
        const url = `http://backend.test/api/v1/me/${path}`;
        expect(calls.map((c) => `${c.init.method} ${c.url}`)).toEqual([
            `PUT ${url}`,
            `GET ${url}`,
            `DELETE ${url}?version=4`,
        ]);
    });

    it('passes a 204 delete and a backend error through', async () => {
        reply = () => new Response(null, { status: 204 });
        const gone = await call('watchlists/w-1?version=2', { method: 'DELETE' });
        expect(gone.status).toBe(204);
        expect(gone.headers.get('Cache-Control')).toBe('no-store');
        expect(calls[0]!.url).toBe('http://backend.test/api/v1/me/watchlists/w-1?version=2');

        reply = () => Response.json({ code: 'VERSION_CONFLICT', message: 'x' }, { status: 409 });
        const conflict = await put('documents/workspace/default');
        expect(conflict.status).toBe(409);
        expect(await conflict.json()).toEqual({ code: 'VERSION_CONFLICT', message: 'x' });
    });

    it('answers 503 when the backend cannot be reached', async () => {
        reply = () => {
            throw new Error('down');
        };
        const res = await call('sync');
        expect(res.status).toBe(503);
        expect(await res.json()).toMatchObject({ code: 'BACKEND_UNREACHABLE' });
    });

    it.each([
        'documents/evil/x',
        'documents/workspace/.x',
        'documents/workspace/..%2F..',
        'documents/workspace/%E0%A4%A',
        'documents/workspace',
        'watchlists/a.b',
        'sync/extra',
        'dev/outbox',
        '..%2Fdev%2Foutbox',
    ])('rejects unknown kinds, dot keys and encoded slashes: %s', async (path) => {
        const res = await call(path);
        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ code: 'BAD_REQUEST' });
        expect(calls).toEqual([]);
    });

    const WRITES = [
        ['PUT', 'documents/workspace/default'],
        ['DELETE', 'documents/workspace/default?version=1'],
    ] as const;

    it.each(WRITES)('rejects a cross-origin %s', async (method, path) => {
        const res = await call(path, { method, origin: 'https://evil.test' });
        expect(res.status).toBe(403);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(await res.json()).toEqual({ code: 'FORBIDDEN' });
        expect(calls).toEqual([]);
    });

    it.each(WRITES)('rejects a non-JSON %s', async (method, path) => {
        const res = await call(path, { method, type: 'text/plain' });
        expect(res.status).toBe(415);
        expect(calls).toEqual([]);
    });

    it.each(['', '<html>', '{"version":'])(
        'a broken 2xx answer to GET or PUT is a 502, not a 204: "%s"',
        async (broken) => {
            reply = () => new Response(broken);
            for (const res of [await call('sync'), await put('documents/workspace/default')]) {
                expect(res.status).toBe(502);
                expect(await res.json()).toEqual({ code: 'BAD_GATEWAY' });
            }
        },
    );

    it('passes Retry-After through on 429', async () => {
        reply = () =>
            Response.json(
                { code: 'RATE_LIMITED', message: 'x' },
                { status: 429, headers: { 'Retry-After': '17' } },
            );
        const res = await call('sync');
        expect(res.status).toBe(429);
        expect(res.headers.get('Retry-After')).toBe('17');
    });

    it('rejects a body over 1.1 MB', async () => {
        // 'đ' dài 2 byte: ngưỡng đếm byte UTF-8, không đếm ký tự.
        const res = await put('documents/workspace/default', { body: 'đ'.repeat(550_001) });
        expect(res.status).toBe(413);
        expect(res.headers.get('connection')).toBe('close');
        expect(await res.json()).toEqual({ code: 'DOCUMENT_TOO_LARGE' });
        expect(calls).toEqual([]);
    });

    it.each(['', '?version=', '?version=-1', '?version=1.5', '?version=x'])(
        'DELETE needs an integer version: "%s"',
        async (query) => {
            const res = await call(`documents/workspace/default${query}`, { method: 'DELETE' });
            expect(res.status).toBe(400);
            expect(calls).toEqual([]);
        },
    );

    // Token không đọc được không nói gì về tài khoản: vẫn là 401 thường, trang còn hồi phục được.
    it.each([null, 'garbage'])('answers a plain 401 without a session: %s', async (token) => {
        const res = await call('sync', { token });
        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ code: 'UNAUTHORIZED' });
        expect(calls).toEqual([]);
    });

    // 401 làm đồng bộ dừng và nói phiên đã hết; 503 thì nó tự thử lại.
    it('answers 503, not 401, when the backend could not be asked about the session', async () => {
        const res = await call('sync', { token: null, unknown: true });
        expect(res.status).toBe(503);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(await res.json()).toEqual({ code: 'BACKEND_UNREACHABLE' });
        expect(calls).toEqual([]);
    });

    describe('the page must name the account of the session', () => {
        // Trang của A (7) còn mở sau khi B (8) đăng nhập ở tab khác; thiếu; sai dạng.
        it.each([null, '', '8', '07', '7.0', '7, 8', 'x', '-7', '7e0'])(
            'refuses %j before the body and the backend',
            async (account) => {
                for (const res of [
                    await call('sync', { account }),
                    await call('documents/workspace/default?version=1', {
                        method: 'DELETE',
                        account,
                    }),
                    await put('documents/workspace/default', { account }),
                ]) {
                    expect(res.status).toBe(401);
                    expect(res.headers.get('Cache-Control')).toBe('no-store');
                    expect(await res.json()).toEqual({ code: 'ACCOUNT_MISMATCH' });
                }
                expect(lastRequest.bodyUsed).toBe(false);
                expect(calls).toEqual([]);
            },
        );

        it('a refresh that changes the token but not the user keeps working', async () => {
            const jar = new Map([
                ['merix_at', jwt('7', Math.floor(Date.now() / 1000) + 5)],
                ['merix_rt', '1'.repeat(64)],
            ]);
            const fresh = jwt('7', Math.floor(Date.now() / 1000) + 901);
            const tokens = { accessToken: fresh, refreshToken: '2'.repeat(64), expiresIn: 900 };
            reply = () =>
                Response.json(calls.at(-1)!.url.endsWith('/me/sync') ? { documents: [] } : tokens);
            const url = new URL('http://localhost/api/account/sync');
            const context = {
                url,
                request: new Request(url, { headers: { 'x-merix-account': '7' } }),
                locals: {},
                cookies: {
                    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
                    set: (name: string, value: string) => void jar.set(name, value),
                    delete: (name: string) => void jar.delete(name),
                },
                clientAddress: '203.0.113.7',
            } as unknown as Parameters<typeof ALL>[0];
            const res = (await onRequest(context, async () => ALL(context))) as Response;
            expect(res.status).toBe(200);
            expect(calls).toHaveLength(2);
            expect(calls[1]!.init.headers).toMatchObject({ Authorization: `Bearer ${fresh}` });
        });
    });

    it.each([
        ['POST', 'documents/workspace/default'],
        ['PUT', 'sync'],
        ['GET', 'watchlists/w-1'],
    ])('%s is not allowed on %s', async (method, path) => {
        const res = await call(path, { method });
        expect(res.status).toBe(405);
        expect(calls).toEqual([]);
    });
});
