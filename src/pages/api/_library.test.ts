/**
 * Proxy `/api/library`. Tên file bắt đầu bằng `_` để Astro không biến nó thành một route.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));
import { ALL } from './library/[...path]';

let calls: { url: string; init: RequestInit }[];
let reply: () => Response;

beforeEach(() => {
    calls = [];
    reply = () => Response.json({ items: [] });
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
    method?: string;
    body?: string;
    origin?: string;
    type?: string;
    token?: string | null;
}

function call(path: string, options: Call = {}): Promise<Response> {
    const {
        method = 'GET',
        origin = 'http://localhost',
        type = 'application/json',
        token = 'jwt',
    } = options;
    const body = method === 'GET' || method === 'PUT' ? undefined : (options.body ?? '{"a":1}');
    const url = new URL(`http://localhost/api/library/${path}`);
    const headers: Record<string, string> = { origin };
    if (body !== undefined) headers['content-type'] = type;
    return ALL({
        url,
        request: new Request(url, { method, headers, body }),
        cookies: {
            get: (name: string) =>
                name === 'merix_at' && token !== null ? { value: token } : undefined,
        },
        clientAddress: '203.0.113.7',
    } as unknown as Parameters<typeof ALL>[0]) as Promise<Response>;
}

const sent = () => calls.map((c) => `${c.init.method} ${c.url.replace('http://backend.test', '')}`);
const auth = (i = 0) => (calls[i]!.init.headers as Record<string, string>).Authorization;

describe('/api/library', () => {
    it.each(['indicators', 'bundle'])('GET %s needs no session and sends none', async (path) => {
        for (const token of [null, 'jwt']) {
            const res = await call(path, { token });
            expect(res.status).toBe(200);
            expect(res.headers.get('Cache-Control')).toBe('no-store');
        }
        expect(auth(0)).toBeUndefined();
        expect(auth(1)).toBeUndefined();
    });

    it('forwards only the listed query parameters', async () => {
        await call('indicators?q=du&category=TREND&sort=new&after=1%3A2&limit=5&evil=1');
        await call('bundle?refs=rsi%401.0.0%2Cema%402.0.0&x=1');
        await call('bundle?id=4');
        expect(sent()).toEqual([
            'GET /api/v1/indicators?q=du&category=TREND&sort=new&after=1%3A2&limit=5',
            'GET /api/v1/indicator-bundles?refs=rsi%401.0.0%2Cema%402.0.0',
            'GET /api/v1/indicator-bundles?id=4',
        ]);
        expect((calls[0]!.init.headers as Record<string, string>)['X-Forwarded-For']).toBe(
            '203.0.113.7',
        );
    });

    it('forwards each account route with the session token', async () => {
        await call('mine');
        await call('mine', { method: 'POST' });
        await call('mine/12/versions', { method: 'POST' });
        await call('mine/12', { method: 'PATCH' });
        reply = () => new Response(null, { status: 204 });
        const used = await call('uses/34', { method: 'PUT' });
        expect(used.status).toBe(204);
        expect(sent()).toEqual([
            'GET /api/v1/me/indicators',
            'POST /api/v1/me/indicators',
            'POST /api/v1/me/indicators/12/versions',
            'PATCH /api/v1/me/indicators/12',
            'PUT /api/v1/me/indicator-uses/34',
        ]);
        for (let i = 0; i < calls.length; i++) expect(auth(i)).toBe('Bearer jwt');
        expect(calls[1]!.init.body).toBe('{"a":1}');
        expect(calls[4]!.init.body).toBeUndefined();
    });

    it('run works signed out and passes the token when signed in', async () => {
        for (const token of [null, 'jwt'])
            expect((await call('run/12?x=1', { method: 'POST', token })).status).toBe(200);
        expect(sent()).toEqual(Array(2).fill('POST /api/v1/indicator-versions/12/run'));
        expect(auth(0)).toBeUndefined();
        expect(auth(1)).toBe('Bearer jwt');
        for (const { init } of calls) {
            expect(init.body).toBe('{"a":1}');
            // Khách bị đếm theo địa chỉ này.
            expect((init.headers as Record<string, string>)['X-Forwarded-For']).toBe('203.0.113.7');
        }
    });

    it('draft-run needs a session', async () => {
        expect((await call('draft-run', { method: 'POST', token: null })).status).toBe(401);
        expect(calls).toEqual([]);
        expect((await call('draft-run', { method: 'POST' })).status).toBe(200);
        expect(sent()).toEqual(['POST /api/v1/me/formula-runs']);
        expect(auth()).toBe('Bearer jwt');
    });

    it('the author reads their own source with the session', async () => {
        const path = 'mine/versions/12/source';
        expect((await call(path, { token: null })).status).toBe(401);
        expect(calls).toEqual([]);
        const res = await call(path);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(sent()).toEqual(['GET /api/v1/me/indicator-versions/12/source']);
        expect(auth()).toBe('Bearer jwt');
    });

    it.each(['run/1', 'draft-run'])('Retry-After is forwarded on %s', async (path) => {
        reply = () =>
            Response.json(
                { code: 'RATE_LIMITED' },
                { status: 429, headers: { 'Retry-After': '1' } },
            );
        const res = await call(path, { method: 'POST' });
        expect(res.status).toBe(429);
        expect(res.headers.get('Retry-After')).toBe('1');
        expect((await res.json()).code).toBe('RATE_LIMITED');
    });

    it.each([
        'admin/source-reads',
        'admin/indicator-audit',
        'source-reads',
        'run/../admin/source-reads',
        'run/..%2F..%2Fadmin%2Fsource-reads',
        'mine/versions/1%2F..%2Fsource',
        'dev/outbox',
    ])('admin source reads are not reachable: "%s"', async (path) => {
        for (const method of ['GET', 'POST'])
            expect((await call(path, { method })).status).toBe(404);
        expect(calls).toEqual([]);
    });

    it('gives the publish and hidden-formula routes 6 seconds, the rest the SSR budget', async () => {
        vi.useFakeTimers();
        const aborted: number[] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn(
                (_url: string, init: RequestInit) =>
                    new Promise((_ok, fail) => {
                        const start = Date.now();
                        init.signal!.addEventListener('abort', () => {
                            aborted.push(Date.now() - start);
                            fail(new DOMException('aborted', 'AbortError'));
                        });
                    }),
            ),
        );
        const all = [
            call('mine', { method: 'POST' }),
            call('mine/1/versions', { method: 'POST' }),
            call('run/1', { method: 'POST' }),
            call('draft-run', { method: 'POST' }),
            call('mine/versions/1/source'),
            call('mine/1', { method: 'PATCH' }),
            call('mine'),
        ];
        await vi.advanceTimersByTimeAsync(10000);
        for (const res of await Promise.all(all)) expect(res.status).toBe(503);
        expect(aborted.sort()).toEqual([3000, 3000, 6000, 6000, 6000, 6000, 6000]);
    });

    it('passes backend errors and Retry-After through', async () => {
        reply = () =>
            Response.json(
                { code: 'RATE_LIMITED', message: 'x' },
                { status: 429, headers: { 'Retry-After': '17' } },
            );
        const res = await call('mine', { method: 'POST' });
        expect(res.status).toBe(429);
        expect(res.headers.get('Retry-After')).toBe('17');
        expect(await res.json()).toEqual({ code: 'RATE_LIMITED', message: 'x' });
    });

    it('a broken 2xx answer is a 502', async () => {
        reply = () => new Response('<html>');
        const res = await call('indicators');
        expect(res.status).toBe(502);
    });

    it.each([
        'admin/indicator-removals/1',
        'indicator-removals/1',
        'indicators/rsi',
        'mine/0',
        'mine/01/versions',
        'mine/1234567890123456',
        'mine/1/versions/2',
        'mine/versions/1',
        'mine/versions/0/source',
        'run',
        'run/0',
        'run/1/2',
        'draft-run/1',
        'mine/%2E%2E',
        'mine/1%2Fversions',
        'mine/%E0%A4%A',
        'uses',
        'uses/x',
        '..%2Fdev%2Foutbox',
        '',
    ])('rejects admin and unknown paths, encoded dots and slashes: "%s"', async (path) => {
        for (const method of ['GET', 'POST', 'PATCH', 'PUT']) {
            const res = await call(path, { method });
            expect(res.status).toBe(404);
            expect(res.headers.get('Cache-Control')).toBe('no-store');
        }
        expect(calls).toEqual([]);
    });

    it.each([
        ['POST', 'indicators'],
        ['PUT', 'bundle'],
        ['DELETE', 'mine'],
        ['PATCH', 'mine'],
        ['GET', 'mine/1'],
        ['GET', 'mine/1/versions'],
        ['POST', 'uses/1'],
        ['DELETE', 'uses/1'],
        ['GET', 'run/1'],
        ['GET', 'draft-run'],
        ['POST', 'mine/versions/1/source'],
    ])('%s is not allowed on %s', async (method, path) => {
        const res = await call(path, { method });
        expect(res.status).toBe(405);
        expect(calls).toEqual([]);
    });

    const RUN = ['POST', 'run/1'] as const;
    const WRITES = [
        ['POST', 'mine'],
        ['POST', 'mine/1/versions'],
        ['PATCH', 'mine/1'],
        ['POST', 'draft-run'],
        ['PUT', 'uses/1'],
    ] as const;

    it.each([...WRITES, RUN])('rejects a cross-origin %s %s', async (method, path) => {
        const res = await call(path, { method, origin: 'https://evil.test' });
        expect(res.status).toBe(403);
        expect(calls).toEqual([]);
    });

    it.each([...WRITES.slice(0, 4), RUN])('rejects a non-JSON %s %s', async (method, path) => {
        const res = await call(path, { method, type: 'text/plain' });
        expect(res.status).toBe(415);
        expect(calls).toEqual([]);
    });

    it.each(WRITES)('%s %s without a session is 401', async (method, path) => {
        const res = await call(path, { method, token: null });
        expect(res.status).toBe(401);
        expect(calls).toEqual([]);
    });

    it('GET mine without a session is 401', async () => {
        expect((await call('mine', { token: null })).status).toBe(401);
        expect(calls).toEqual([]);
    });

    it.each(['mine', 'run/1', 'draft-run'])(
        'rejects a body over 200,000 bytes on %s',
        async (path) => {
            // 'đ' dài 2 byte: ngưỡng đếm byte UTF-8.
            const res = await call(path, { method: 'POST', body: 'đ'.repeat(100_001) });
            expect(res.status).toBe(413);
            expect(res.headers.get('connection')).toBe('close');
            expect(calls).toEqual([]);
            expect((await call(path, { method: 'POST', body: 'a'.repeat(200_000) })).status).toBe(
                200,
            );
        },
    );
});
