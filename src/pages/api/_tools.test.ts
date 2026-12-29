/**
 * Proxy `/api/tools`. Tên file bắt đầu bằng `_` để Astro không biến nó thành một route.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));
import { ALL } from './tools/[...path]';

let calls: { url: string; init: RequestInit }[];
let reply: () => Response;
let lastRequest: Request;

beforeEach(() => {
    calls = [];
    reply = () => Response.json({ ok: 1 });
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

const jwt = (sub: string) => {
    const claims = { sub, email: 'a@b.test', roles: ['user'], exp: Date.now() / 1000 + 900 };
    return `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
};
const TOKEN = jwt('7');
const SCAN = '0123456789abcdef0123456789abcdef';

interface Call {
    body?: string;
    origin?: string | null;
    type?: string;
    token?: string | null;
    /** Tài khoản trang nói nó thuộc về; null là không gửi. */
    account?: string | null;
}

function call(method: string, path: string, options: Call = {}): Promise<Response> {
    const {
        origin = 'http://localhost',
        type = 'application/json',
        token = TOKEN,
        account = '7',
    } = options;
    const body = method === 'POST' || method === 'PATCH' ? (options.body ?? '{"a":1}') : undefined;
    const url = new URL(`http://localhost/api/tools/${path}`);
    const headers: Record<string, string> = {};
    if (origin !== null) headers.origin = origin;
    if (body !== undefined) headers['content-type'] = type;
    if (account !== null) headers['x-merix-account'] = account;
    lastRequest = new Request(url, { method, headers, body });
    return ALL({
        url,
        request: lastRequest,
        cookies: {
            get: (name: string) =>
                name === 'merix_at' && token !== null ? { value: token } : undefined,
        },
        clientAddress: '203.0.113.7',
    } as unknown as Parameters<typeof ALL>[0]) as Promise<Response>;
}

const GUEST = { token: null, account: null };
const sent = () => calls.map((c) => `${c.init.method} ${c.url.replace('http://backend.test', '')}`);
const headersOf = (i = 0) => calls[i]!.init.headers as Record<string, string>;

const SCANS = [
    ['POST', 'scans', '/api/v1/scans'],
    ['GET', `scans/${SCAN}`, `/api/v1/scans/${SCAN}`],
    ['DELETE', `scans/${SCAN}`, `/api/v1/scans/${SCAN}`],
] as const;
const PRIVATE = [
    ['POST', 'tests/12', '/api/v1/indicator-versions/12/test'],
    ['POST', 'draft-tests', '/api/v1/me/formula-tests'],
    ['GET', 'alerts', '/api/v1/me/alerts'],
    ['POST', 'alerts', '/api/v1/me/alerts'],
    ['PATCH', 'alerts/5', '/api/v1/me/alerts/5'],
    ['DELETE', 'alerts/5', '/api/v1/me/alerts/5'],
    ['GET', 'alert-fires', '/api/v1/me/alert-fires'],
] as const;
const ALL_ROUTES = [...SCANS, ...PRIVATE];
const WRITES = ALL_ROUTES.filter(([method]) => method !== 'GET');

describe('/api/tools', () => {
    it.each(ALL_ROUTES)('%s %s carries the session token', async (method, path, target) => {
        const res = await call(method, `${path}?evil=1`);
        expect(res.status).toBe(200);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(await res.json()).toEqual({ ok: 1 });
        expect(sent()).toEqual([`${method} ${target}`]);
        expect(headersOf()).toMatchObject({
            Authorization: `Bearer ${TOKEN}`,
            'X-Forwarded-For': '203.0.113.7',
        });
        const hasBody = method === 'POST' || method === 'PATCH';
        expect(calls[0]!.init.body).toBe(hasBody ? '{"a":1}' : undefined);
    });

    it.each(SCANS)(
        'a guest scan carries the visitor address and no account: %s %s',
        async (method, path, target) => {
            // Trang còn ghi tài khoản 7 nhưng phiên đã hết, hay cookie không đọc được: như khách.
            for (const guest of [GUEST, { token: null }, { token: 'garbage', account: null }]) {
                calls = [];
                expect((await call(method, path, guest)).status).toBe(200);
                expect(sent()).toEqual([`${method} ${target}`]);
                expect(headersOf()['X-Forwarded-For']).toBe('203.0.113.7');
                expect(headersOf()).not.toHaveProperty('Authorization');
            }
        },
    );

    it('a page built before signing in scans with the session', async () => {
        expect((await call('POST', 'scans', { account: null })).status).toBe(200);
        expect(headersOf().Authorization).toBe(`Bearer ${TOKEN}`);
    });

    it.each(PRIVATE)('alerts without a session answer 401: %s %s', async (method, path) => {
        for (const token of [null, 'garbage']) {
            const res = await call(method, path, { token });
            expect(res.status).toBe(401);
            expect(res.headers.get('Cache-Control')).toBe('no-store');
            expect(await res.json()).toEqual({ code: 'UNAUTHORIZED' });
        }
        expect(calls).toEqual([]);
    });

    it.each(ALL_ROUTES)(
        'a page built for another account is refused: %s %s',
        async (method, path) => {
            for (const account of ['8', '07', '7, 8', '']) {
                const res = await call(method, path, { account });
                expect(res.status).toBe(401);
                expect(res.headers.get('Cache-Control')).toBe('no-store');
                expect(await res.json()).toEqual({ code: 'ACCOUNT_MISMATCH' });
            }
            expect(lastRequest.bodyUsed).toBe(false);
            expect(calls).toEqual([]);
        },
    );

    it.each(PRIVATE)('%s %s needs the page to name its account', async (method, path) => {
        const res = await call(method, path, { account: null });
        expect(await res.json()).toEqual({ code: 'ACCOUNT_MISMATCH' });
        expect(calls).toEqual([]);
    });

    it.each(WRITES)('another origin is refused: %s %s', async (method, path) => {
        for (const origin of ['https://evil.test', null]) {
            const res = await call(method, path, { origin });
            expect(res.status).toBe(403);
            expect(await res.json()).toEqual({ code: 'FORBIDDEN' });
        }
        expect(calls).toEqual([]);
    });

    it.each(WRITES.filter(([method]) => method !== 'DELETE'))(
        'a body that is not JSON is refused: %s %s',
        async (method, path) => {
            expect((await call(method, path, { type: 'text/plain' })).status).toBe(415);
            expect(calls).toEqual([]);
        },
    );

    it.each([
        '',
        'admin/source-reads',
        'admin/indicator-audit',
        'dev/outbox',
        '../v1/admin/jobs',
        '..%2Fadmin%2Fjobs',
        '..%2Fdev%2Foutbox',
        '%2E%2E/dev/outbox',
        '%252E%252E%252Fdev%252Foutbox',
        'scans/',
        'scans//',
        'scans/..',
        'scans/%2E%2E',
        'scans/short',
        `scans/${SCAN}/`,
        `scans/${SCAN}/rows`,
        `scans/${SCAN}%2F..%2F..%2Fadmin`,
        `scans/${SCAN}%252Frows`,
        `scans/${SCAN}%0A`,
        `scans/${SCAN}.json`,
        `scans/${'a'.repeat(37)}`,
        'scans%2Fabc',
        'tests',
        'tests/0',
        'tests/01',
        'tests/x',
        'tests/1234567890123456',
        'tests/1/2',
        'tests/1%2F..%2F2',
        'draft-tests/1',
        'alerts/',
        'alerts/0',
        'alerts/x',
        'alerts/5/fires',
        'alerts/5%2F..%2F6',
        'alert-fires/1',
        'me/alerts',
        'indicator-versions/1/test',
    ])('an unknown path never reaches the backend: "%s"', async (path) => {
        for (const method of ['GET', 'POST', 'PATCH', 'PUT', 'DELETE']) {
            const res = await call(method, path);
            expect(res.status).toBe(404);
            expect(res.headers.get('Cache-Control')).toBe('no-store');
        }
        expect(calls).toEqual([]);
    });

    it.each([
        ['GET', 'scans'],
        ['POST', `scans/${SCAN}`],
        ['PATCH', `scans/${SCAN}`],
        ['GET', 'tests/1'],
        ['GET', 'draft-tests'],
        ['DELETE', 'alerts'],
        ['PUT', 'alerts/5'],
        ['GET', 'alerts/5'],
        ['POST', 'alert-fires'],
    ])('%s is not allowed on %s', async (method, path) => {
        expect((await call(method, path)).status).toBe(405);
        expect(calls).toEqual([]);
    });

    it('a body over the limit is refused', async () => {
        for (const path of ['scans', 'tests/1', 'draft-tests', 'alerts']) {
            // 'đ' dài 2 byte: ngưỡng đếm byte UTF-8, không đếm ký tự.
            const res = await call('POST', path, { body: 'đ'.repeat(70_001) });
            expect(res.status).toBe(413);
            expect(res.headers.get('connection')).toBe('close');
            expect(await res.json()).toEqual({ code: 'SOURCE_TOO_LARGE' });
        }
        expect(calls).toEqual([]);
        expect((await call('POST', 'scans', { body: 'a'.repeat(140_000) })).status).toBe(200);
    });

    it('Retry-After passes through', async () => {
        reply = () =>
            Response.json(
                { code: 'RATE_LIMITED', message: 'x' },
                { status: 429, headers: { 'Retry-After': '17' } },
            );
        const res = await call('POST', 'scans');
        expect(res.status).toBe(429);
        expect(res.headers.get('Retry-After')).toBe('17');
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(await res.json()).toEqual({ code: 'RATE_LIMITED' });
    });

    it('a deleted alert or scan is a 204, any other empty answer a 502', async () => {
        reply = () => new Response(null, { status: 204 });
        for (const path of ['alerts/5', `scans/${SCAN}`]) {
            const res = await call('DELETE', path);
            expect(res.status).toBe(204);
            expect(res.headers.get('Cache-Control')).toBe('no-store');
        }
        reply = () => new Response('{"items":');
        const res = await call('GET', 'alerts');
        expect(res.status).toBe(502);
        expect(await res.json()).toEqual({ code: 'BAD_GATEWAY' });
    });

    it('gives up after five seconds', async () => {
        vi.useFakeTimers();
        vi.stubGlobal(
            'fetch',
            (_url: string, init: RequestInit) =>
                new Promise((_ok, fail) =>
                    init.signal!.addEventListener('abort', () =>
                        fail(new DOMException('aborted', 'AbortError')),
                    ),
                ),
        );
        let done = false;
        const pending = call('POST', 'scans').finally(() => (done = true));
        await vi.advanceTimersByTimeAsync(4_900);
        expect(done).toBe(false);
        await vi.advanceTimersByTimeAsync(200);
        const res = await pending;
        expect(res.status).toBe(503);
        expect(await res.json()).toEqual({ code: 'TIMEOUT' });
    });
});
