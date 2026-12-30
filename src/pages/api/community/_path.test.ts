/** Proxy `/api/community`. Tên file bắt đầu bằng `_` để Astro không biến nó thành một route. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));
import { ALL } from './[...path]';

let calls: { url: string; init: RequestInit }[];
let reply: () => Response;

beforeEach(() => {
    calls = [];
    reply = () => new Response(null, { status: 204 });
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            calls.push({ url, init });
            return reply();
        }),
    );
});
afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

interface Call {
    body?: string;
    origin?: string;
    type?: string;
    token?: string | null;
    /** Tài khoản trang nói nó thuộc về; null là không gửi (trang dựng cho khách). */
    account?: string | null;
    /** Middleware chưa hỏi được backend về phiên. */
    unknown?: boolean;
}

const jwt = (sub: string) => {
    const claims = JSON.stringify({ sub, email: 'a@b.test', roles: ['user'], exp: 4e9 });
    return `x.${Buffer.from(claims).toString('base64url')}.y`;
};
const TOKEN = jwt('7');

function call(method: string, path: string, options: Call = {}): Promise<Response> {
    const {
        body,
        origin = 'http://localhost',
        type = 'application/json',
        token = TOKEN,
        account = '7',
    } = options;
    const url = new URL(`http://localhost/api/community/${path}`);
    const headers: Record<string, string> = { origin };
    if (method !== 'GET') headers['content-type'] = type;
    if (account !== null) headers['x-merix-account'] = account;
    return ALL({
        url,
        request: new Request(url, { method, headers, body }),
        cookies: {
            get: (name: string) =>
                name === 'merix_at' && token !== null ? { value: token } : undefined,
        },
        locals: { sessionUnknown: options.unknown ?? false },
        clientAddress: '203.0.113.7',
    } as unknown as Parameters<typeof ALL>[0]) as Promise<Response>;
}

const sent = () => calls.map((c) => `${c.init.method} ${c.url.replace('http://backend.test', '')}`);

/** Mọi cặp được phép: phương thức, đường của trình duyệt, đường của backend, có thân không. */
const ROUTES = [
    ['PUT', 'likes/12', 'likes/12', false],
    ['DELETE', 'likes/12', 'likes/12', false],
    ['PUT', 'follows/lan_9', 'follows/lan_9', false],
    ['DELETE', 'follows/lan_9', 'follows/lan_9', false],
    ['PUT', 'pins/5', 'pins/5', false],
    ['DELETE', 'pins/5', 'pins/5', false],
    ['POST', 'comments', 'comments', true],
    ['PATCH', 'comments/5', 'comments/5', true],
    ['DELETE', 'comments/5', 'comments/5', false],
    ['POST', 'reports', 'reports', true],
    ['GET', 'unread', '../notifications/unread', false],
    ['PUT', 'notifications/read', '../notifications/read', true],
] as const;
const WRITES = ROUTES.filter(([method]) => method !== 'GET');

describe('/api/community', () => {
    it.each(ROUTES)('%s %s goes to me/community/%s', async (method, path, target, hasBody) => {
        reply = () =>
            Response.json({ likeCount: 1, followerCount: 2, commentId: '3', count: 4, body: 'x' });
        const res = await call(method, `${path}?a=1`, { body: hasBody ? '{"a":1}' : undefined });
        expect(res.status).toBeLessThan(300);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        const backend = new URL(target, 'http://x/api/v1/me/community/').pathname;
        expect(sent()).toEqual([`${method} ${backend}`]);
        expect(calls[0]!.init.body).toBe(hasBody ? '{"a":1}' : undefined);
        expect(calls[0]!.init.headers).toMatchObject({
            Authorization: `Bearer ${TOKEN}`,
            'X-Forwarded-For': '203.0.113.7',
        });
    });

    it.each([
        ['PUT', 'likes/12', { likeCount: 1 }],
        ['DELETE', 'follows/lan', { followerCount: 2 }],
        ['POST', 'comments', { commentId: '3' }],
        ['GET', 'unread', { count: 4 }],
    ])('%s %s returns only what the contract names', async (method, path, expected) => {
        reply = () =>
            Response.json({
                likeCount: 1,
                followerCount: 2,
                commentId: '3',
                count: 4,
                email: 'lan@x.vn',
                viewer: { email: 'lan@x.vn' },
                message: 'secret',
            });
        const res = await call(method, path, { body: method === 'POST' ? '{}' : undefined });
        expect(await res.json()).toEqual(expected);
    });

    it.each([
        ['PUT', 'pins/5'],
        ['PATCH', 'comments/5'],
        ['DELETE', 'comments/5'],
        ['POST', 'reports'],
        ['PUT', 'notifications/read'],
    ])('%s %s answers 204 whatever the backend adds', async (method, path) => {
        reply = () => Response.json({ reporter: 'lan', message: 'secret' });
        const body = method === 'DELETE' ? undefined : '{}';
        const res = await call(method, path, { body });
        expect(res.status).toBe(204);
        expect(await res.text()).toBe('');
    });

    it.each([
        ['PUT', 'likes/12', { likeCount: { email: 'lan@x.vn' } }],
        ['PUT', 'likes/12', { likeCount: '1' }],
        ['PUT', 'likes/12', { likeCount: -1 }],
        ['GET', 'unread', {}],
        ['GET', 'unread', null],
        ['GET', 'unread', [{ count: 1 }]],
        ['POST', 'comments', { commentId: '3"><img>' }],
        ['POST', 'comments', { commentId: 3 }],
    ])('%s %s with a wrong answer is a 502', async (method, path, data) => {
        reply = () => Response.json(data);
        const res = await call(method, path, { body: method === 'POST' ? '{}' : undefined });
        expect(res.status).toBe(502);
        expect(await res.json()).toEqual({ code: 'BAD_GATEWAY' });
    });

    it.each(ROUTES)('an answer that is not JSON is a 502: %s %s', async (method, path) => {
        reply = () => new Response('<html>');
        const res = await call(method, path);
        expect(res.status).toBe(502);
        expect(await res.json()).toEqual({ code: 'BAD_GATEWAY' });
    });

    it.each(WRITES)('refuses another origin: %s %s', async (method, path) => {
        for (const origin of ['https://evil.test', 'null', 'http://localhost:1']) {
            const res = await call(method, path, { origin });
            expect(res.status).toBe(403);
        }
        expect(calls).toEqual([]);
    });

    it.each(WRITES)('refuses a form type: %s %s', async (method, path) => {
        for (const type of ['text/plain', 'application/x-www-form-urlencoded'])
            expect((await call(method, path, { type })).status).toBe(415);
        expect(calls).toEqual([]);
    });

    it.each([
        '',
        'likes',
        'likes/',
        'likes/0',
        'likes/01',
        'likes/x',
        'likes/1/2',
        'likes/12/',
        'likes/1234567890123456789012',
        'likes/%2e%2e',
        'likes/%2E%2E%2Fadmin',
        'likes/1%2f2',
        'likes/1%2F..%2F..%2Fmoderation%2Fqueue',
        'likes/%252e%252e',
        'likes/1%252f2',
        'likes/1%3Fa=1',
        'likes/1%23',
        'likes/1%5C2',
        'likes/1%00',
        'likes/%E0%A4%A',
        'follows/',
        'follows/LAN',
        'follows/a',
        'follows/lan.x',
        'follows/lan%2f..',
        'follows/..%2f..%2fnotifications',
        'follows/%C4%91an',
        'comments/',
        'comments/5/x',
        'reports/1',
        'notifications',
        'notifications/unread',
        'unread/1',
        'queue',
        'moderation',
        'moderation/queue',
        'moderation/decisions',
        'moderation/blocked-domains/t.me',
        '..%2f..%2fmoderation%2fqueue',
        '%2e%2e/%2e%2e/moderation/queue',
        'admin/users',
        '..%2f..%2fadmin%2fusers',
        'dev/outbox',
        '..%2f..%2fdev%2foutbox',
        'api/v1/moderation/queue',
    ])('refuses an unknown path and every moderation path: "%s"', async (path) => {
        for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) {
            const res = await call(method, path);
            expect(res.status).toBe(404);
            expect(res.headers.get('Cache-Control')).toBe('no-store');
        }
        expect(calls).toEqual([]);
    });

    it.each([
        ['GET', 'likes/1'],
        ['POST', 'likes/1'],
        ['PATCH', 'follows/lan'],
        ['POST', 'pins/1'],
        ['GET', 'comments'],
        ['PUT', 'comments/1'],
        ['GET', 'reports'],
        ['POST', 'unread'],
        ['GET', 'notifications/read'],
        ['HEAD', 'unread'],
    ])('%s is not allowed on %s', async (method, path) => {
        expect((await call(method, path)).status).toBe(405);
        expect(calls).toEqual([]);
    });

    it.each(ROUTES)('%s %s without a session is 401', async (method, path) => {
        for (const token of [null, 'rubbish']) {
            const res = await call(method, path, { token });
            expect(res.status).toBe(401);
            expect(await res.json()).toEqual({ code: 'UNAUTHORIZED' });
        }
        expect(calls).toEqual([]);
    });

    it.each(ROUTES)('%s %s is 503 while the session is not known', async (method, path) => {
        const res = await call(method, path, { token: null, unknown: true });
        expect(res.status).toBe(503);
        expect(await res.json()).toEqual({ code: 'SESSION_UNKNOWN' });
        expect(calls).toEqual([]);
    });

    it.each(ROUTES)('a page built for another account is refused: %s %s', async (method, path) => {
        // `null`: trang dựng lúc chưa đăng nhập.
        for (const account of ['8', '', '07', null]) {
            const res = await call(method, path, { account });
            expect(res.status).toBe(401);
            expect(await res.json()).toEqual({ code: 'ACCOUNT_MISMATCH' });
        }
        expect(calls).toEqual([]);
    });

    it('refuses a body over 16 KB', async () => {
        // 'đ' dài 2 byte: ngưỡng đếm byte UTF-8.
        const res = await call('POST', 'comments', { body: 'đ'.repeat(8193) });
        expect(res.status).toBe(413);
        expect(await res.json()).toEqual({ code: 'REQUEST_TOO_LARGE' });
        expect(res.headers.get('connection')).toBe('close');
        expect(calls).toEqual([]);
        await call('POST', 'reports', { body: 'a'.repeat(16 * 1024) });
        expect(calls).toHaveLength(1);
    });

    it.each([429, 503])('passes Retry-After on %i, never the message', async (status) => {
        reply = () =>
            Response.json(
                { code: 'RATE_LIMITED', message: 'user lan@x.vn', detail: { a: 1 } },
                { status, headers: { 'Retry-After': '17' } },
            );
        const res = await call('PUT', 'likes/1');
        expect(res.status).toBe(status);
        expect(res.headers.get('Retry-After')).toBe('17');
        expect(await res.json()).toEqual({ code: 'RATE_LIMITED' });
    });

    it.each([{ a: 'lan@x.vn' }, 'lan@x.vn is locked', 'x'.repeat(5000), 7, null])(
        'a code that is not a code is not passed on: %s',
        async (code) => {
            reply = () => Response.json({ code }, { status: 400 });
            const res = await call('PUT', 'likes/1');
            expect(res.status).toBe(400);
            expect(await res.json()).toEqual({ code: 'UNKNOWN' });
        },
    );

    it('waits 6 seconds, then says the backend is slow', async () => {
        vi.useFakeTimers();
        let aborted = 0;
        vi.stubGlobal(
            'fetch',
            vi.fn(
                (_url: string, init: RequestInit) =>
                    new Promise((_ok, fail) => {
                        const start = Date.now();
                        init.signal!.addEventListener('abort', () => {
                            aborted = Date.now() - start;
                            fail(new DOMException('aborted', 'AbortError'));
                        });
                    }),
            ),
        );
        const pending = call('POST', 'comments', { body: '{}' });
        await vi.advanceTimersByTimeAsync(20_000);
        const res = await pending;
        expect(aborted).toBe(6000);
        expect(res.status).toBe(503);
        expect(await res.json()).toEqual({ code: 'TIMEOUT' });
    });
});
