/**
 * Proxy `/api/library`. Tên file bắt đầu bằng `_` để Astro không biến nó thành một route.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));
import { ALL } from './library/[...path]';
import type { IndicatorBundle, IndicatorPage, VersionRef } from '../../library/types';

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
    /** Tài khoản trang nói nó thuộc về; null là không gửi. */
    account?: string | null;
    /** Middleware không hỏi được backend về phiên này. */
    unknown?: boolean;
    signal?: AbortSignal;
}

const jwt = (sub: string) => {
    const claims = JSON.stringify({ sub, email: 'a@b.test', roles: ['user'], exp: 4e9 });
    return `x.${Buffer.from(claims).toString('base64url')}.y`;
};
const TOKEN = jwt('7');

function call(path: string, options: Call = {}): Promise<Response> {
    const {
        method = 'GET',
        origin = 'http://localhost',
        type = 'application/json',
        token = TOKEN,
        account = '7',
        signal,
    } = options;
    const body = method === 'GET' || method === 'PUT' ? undefined : (options.body ?? '{"a":1}');
    const url = new URL(`http://localhost/api/library/${path}`);
    const headers: Record<string, string> = { origin };
    if (body !== undefined) headers['content-type'] = type;
    if (account !== null) headers['x-merix-account'] = account;
    return ALL({
        url,
        request: new Request(url, { method, headers, body, signal }),
        locals: { sessionUnknown: options.unknown ?? false },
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
        for (const token of [null, TOKEN]) {
            const res = await call(path, { token, account: null });
            expect(res.status).toBe(200);
            expect(res.headers.get('Cache-Control')).toBe('no-store');
        }
        expect(auth(0)).toBeUndefined();
        expect(auth(1)).toBeUndefined();
    });

    it('the versions of one indicator need no session, and nothing else of it is passed on', async () => {
        const version = { versionId: 3, version: '1.1.0', visibility: 'PROTECTED' };
        reply = () =>
            Response.json({
                card: { slug: 'my_line' },
                selected: { versionId: 3, source: 'bimat' },
                versions: [{ ...version, notes: 'bimat', source: 'bimat' }],
            });
        const res = await call('indicators/my_line', { token: null, account: null });
        expect(await res.json()).toEqual({ versions: [version] });
        expect(sent()).toEqual(['GET /api/v1/indicators/my_line']);
        for (const slug of ['My_line', 'ab', '1abc', 'a-b', 'a%2Fb', 'abc/def', '../admin', 'abc.'])
            expect((await call(`indicators/${slug}`)).status, slug).toBe(404);
        expect((await call('indicators/my_line', { method: 'PATCH' })).status).toBe(405);
        expect(calls).toHaveLength(1);
    });

    it('answers 503, not 401, when the backend could not be asked about the session', async () => {
        for (const [method, path] of [
            ['GET', 'mine'],
            ['PUT', 'uses/34'],
            ['POST', 'run/34'],
        ]) {
            const res = await call(path!, { method, token: null, unknown: true });
            expect(res.status, path).toBe(503);
            expect(await res.json()).toEqual({ code: 'SESSION_UNKNOWN' });
        }
        expect(calls).toEqual([]);
        // Phần công khai không cần phiên.
        const open = await call('indicators', { token: null, account: null, unknown: true });
        expect(open.status).toBe(200);
    });

    it('forwards only the listed query parameters', async () => {
        await call('indicators?q=du&category=TREND&sort=new&author=lan&after=1%3A2&limit=5&evil=1');
        await call('bundle?refs=rsi%401.0.0%2Cema%402.0.0&x=1');
        await call('bundle?id=4');
        expect(sent()).toEqual([
            'GET /api/v1/indicators?q=du&category=TREND&sort=new&author=lan&after=1%3A2&limit=5',
            'GET /api/v1/indicator-bundles?refs=rsi%401.0.0%2Cema%402.0.0',
            'GET /api/v1/indicator-bundles?id=4',
        ]);
        expect((calls[0]!.init.headers as Record<string, string>)['X-Forwarded-For']).toBe(
            '203.0.113.7',
        );
    });

    it('forwards one of the three signals of the contract and refuses anything else', async () => {
        const signals = ['FILTER', 'COLUMN', 'BUY'];
        for (const signal of signals)
            expect((await call(`indicators?signal=${signal}`)).status).toBe(200);
        expect(sent()).toEqual(signals.map((s) => `GET /api/v1/indicators?signal=${s}`));
        for (const signal of ['', 'SELL', 'buy', 'BUY,COLUMN', 'BUY%26sort%3Dnew', 'constructor']) {
            const res = await call(`indicators?signal=${signal}`);
            expect(res.status).toBe(400);
            expect(await res.json()).toEqual({ code: 'BAD_REQUEST' });
        }
        expect(calls).toHaveLength(3);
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
        for (let i = 0; i < calls.length; i++) expect(auth(i)).toBe(`Bearer ${TOKEN}`);
        expect(calls[1]!.init.body).toBe('{"a":1}');
        expect(calls[4]!.init.body).toBeUndefined();
    });

    it('run works signed out and passes the token when signed in', async () => {
        const run = (options: Call) => call('run/12?x=1', { method: 'POST', ...options });
        expect((await run({ token: null, account: null })).status).toBe(200);
        expect((await run({})).status).toBe(200);
        // Cookie hỏng không phải là một phiên: chạy như khách.
        expect((await run({ token: 'rac', account: null })).status).toBe(200);
        expect(sent()).toEqual(Array(3).fill('POST /api/v1/indicator-versions/12/run'));
        expect([0, 1, 2].map(auth)).toEqual([undefined, `Bearer ${TOKEN}`, undefined]);
        for (const { init } of calls) {
            expect(init.body).toBe('{"a":1}');
            // Khách bị đếm theo địa chỉ này.
            expect((init.headers as Record<string, string>)['X-Forwarded-For']).toBe('203.0.113.7');
        }
    });

    // Trang ghi tên một người mà phiên đã hết: không lặng lẽ chạy theo hạn mức của khách.
    it('run is refused when the session of the page has ended', async () => {
        for (const token of [null, 'rac']) {
            const res = await call('run/12', { method: 'POST', token });
            expect(res.status).toBe(401);
            expect(await res.json()).toEqual({ code: 'UNAUTHORIZED' });
        }
        expect(calls).toEqual([]);
    });

    it('draft-run needs a session', async () => {
        expect((await call('draft-run', { method: 'POST', token: null })).status).toBe(401);
        expect(calls).toEqual([]);
        expect((await call('draft-run', { method: 'POST' })).status).toBe(200);
        expect(sent()).toEqual(['POST /api/v1/me/formula-runs']);
        expect(auth()).toBe(`Bearer ${TOKEN}`);
    });

    it('the author reads their own source with the session', async () => {
        const path = 'mine/versions/12/source';
        expect((await call(path, { token: null })).status).toBe(401);
        expect(calls).toEqual([]);
        reply = () => Response.json({ source: 'bimat_4821 = 0.7391' });
        const res = await call(path);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(await res.json()).toEqual({ source: 'bimat_4821 = 0.7391' });
        expect(sent()).toEqual(['GET /api/v1/me/indicator-versions/12/source']);
        expect(auth()).toBe(`Bearer ${TOKEN}`);
    });

    // Trang dựng cho một tài khoản, cookie có thể đã sang tài khoản khác ở tab khác.
    it.each([
        ['GET', 'mine'],
        ['POST', 'mine'],
        ['POST', 'mine/1/versions'],
        ['PATCH', 'mine/1'],
        ['GET', 'mine/versions/1/source'],
        ['POST', 'draft-run'],
        ['POST', 'run/1'],
        ['PUT', 'uses/1'],
    ])('%s %s is refused when the session is of another account', async (method, path) => {
        for (const account of ['8', '', '07', null]) {
            const res = await call(path, { method, account });
            expect(res.status).toBe(401);
            expect(await res.json()).toEqual({ code: 'ACCOUNT_MISMATCH' });
        }
        expect(calls).toEqual([]);
    });

    describe('a wrong backend answer does not leak a formula', () => {
        const SECRET = 'bimat_4821 = 0.7391';

        it('bundles keep the source of open versions only', async () => {
            const open = { versionId: 1, visibility: 'OPEN', source: 'plot(close)' };
            const linked = { versionId: 9, slug: 'goc', source: SECRET };
            reply = () =>
                Response.json({
                    roots: [{ ref: '1', versionId: 1, source: SECRET }],
                    versions: [
                        { ...open, derivedFrom: linked, latest: { version: '1.0.0' } },
                        { versionId: 2, visibility: 'PROTECTED', source: SECRET, imports: [] },
                        { versionId: 3, source: SECRET, imports: [linked] },
                        { versionId: 4, visibility: ['OPEN'], source: SECRET },
                    ],
                    problems: [],
                });
            const text = await (await call('bundle?id=1')).text();
            expect(text).not.toContain('bimat_4821');
            expect(JSON.parse(text)).toEqual({
                roots: [{ ref: '1', versionId: 1 }],
                versions: [
                    {
                        ...open,
                        derivedFrom: { versionId: 9, slug: 'goc' },
                        latest: { version: '1.0.0' },
                    },
                    { versionId: 2, visibility: 'PROTECTED', source: null, imports: [] },
                    { versionId: 3, source: null, imports: [{ versionId: 9 }] },
                    { versionId: 4, visibility: ['OPEN'], source: null },
                ],
                problems: [],
            });
        });

        const style = {
            color: '#fff',
            width: 1,
            opacity: null,
            lineStyle: 'solid',
            baseline: null,
            offset: null,
            trackPrice: false,
        };
        const named = { title: 'A', pane: 'main' };
        const result = {
            times: [1, 2],
            causal: true,
            output: {
                plots: [
                    {
                        ...named,
                        plotId: 'a',
                        kind: 'line',
                        values: [1, null],
                        style,
                        colors: ['#fff', null],
                    },
                ],
                levels: [{ ...named, level: 30, style }],
                fills: [
                    {
                        ...named,
                        lower: [1, 2],
                        upper: [3, null],
                        color: null,
                        opacity: 1,
                        offset: 2,
                    },
                ],
                shapes: [
                    {
                        ...named,
                        shape: 'circle',
                        location: 'top',
                        size: 'tiny',
                        color: null,
                        points: [{ index: 1, price: null, text: 'x' }],
                    },
                ],
                filter: null,
                buy: [true, false],
                sell: null,
                columns: [
                    {
                        columnId: 'c',
                        name: 'C',
                        format: 'number',
                        decimals: 2,
                        colorScale: 'none',
                        align: 'left',
                        values: [1],
                    },
                ],
                truncated: false,
            },
        };
        /** Thêm một trường lạ vào mọi đối tượng, ở mọi tầng. */
        const pollute = (value: unknown): unknown =>
            Array.isArray(value)
                ? value.map(pollute)
                : typeof value === 'object' && value !== null
                  ? {
                        ...Object.fromEntries(
                            Object.entries(value).map(([key, v]) => [key, pollute(v)]),
                        ),
                        source: SECRET,
                    }
                  : value;

        const author = { handle: 'anh', displayName: 'Anh' };
        const origin: VersionRef = {
            versionId: 9,
            slug: 'goc',
            name: 'Gốc',
            version: '1.0.0',
            author,
            authorLocked: true,
            state: 'LISTED',
        };
        const list: IndicatorPage = {
            items: [
                {
                    indicatorId: 1,
                    slug: 'rsi_plus',
                    name: 'RSI plus',
                    summary: 'x',
                    category: 'TREND',
                    visibility: 'PROTECTED',
                    author,
                    latestVersionId: 2,
                    latestVersion: '1.0.0',
                    publishedAt: '2026-12-20T00:00:00Z',
                    useCount: 3,
                    likeCount: 4,
                    derivedFrom: origin,
                    signals: ['FILTER'],
                },
            ],
            nextCursor: '1:2',
        };
        const bundle: IndicatorBundle = {
            roots: [{ ref: 'rsi_plus@1.0.0', versionId: 2 }],
            versions: [
                {
                    versionId: 2,
                    slug: 'rsi_plus',
                    name: 'RSI plus',
                    version: '1.0.0',
                    author,
                    visibility: 'PROTECTED',
                    source: null,
                    runsOnServer: true,
                    signals: ['FILTER', 'BUY'],
                    overlay: false,
                    inputs: [
                        {
                            name: 'length',
                            type: { kind: 'int' },
                            defaultValue: 14,
                            title: 'Độ dài',
                            min: 1,
                            max: 200,
                            step: 1,
                        },
                    ],
                    imports: [{ alias: 'g', versionId: 9 }],
                    latest: { versionId: 2, version: '1.0.0' },
                    derivedFrom: origin,
                },
            ],
            problems: [{ ref: 'x@1.0.0', code: 'INDICATOR_REMOVED' }],
        };

        it.each([
            ['indicators', list],
            ['bundle?id=2', bundle],
        ])('%s answers only the fields of the contract', async (path, right) => {
            const extra = (value: unknown): unknown =>
                Array.isArray(value)
                    ? value.map(extra)
                    : typeof value === 'object' && value !== null
                      ? {
                            ir: SECRET,
                            sealedSource: { ciphertext: SECRET },
                            span: [3, 14],
                            ...Object.fromEntries(
                                Object.entries(value).map(([key, v]) => [key, extra(v)]),
                            ),
                        }
                      : value;
            reply = () => Response.json(extra(pollute(right)));
            expect(await (await call(path)).json()).toEqual(right);
            reply = () => Response.json(SECRET);
            expect((await call(path)).status).toBe(502);
        });

        it.each(['run/1', 'draft-run'])(
            '%s answers only the fields of the contract',
            async (path) => {
                reply = () =>
                    Response.json({
                        ...(pollute(result) as object),
                        elapsedMs: 12,
                        stats: { steps: 9 },
                    });
                const res = await call(path, { method: 'POST' });
                expect(await res.json()).toEqual(result);
                // Đối tượng nằm ở chỗ của một giá trị đơn, hay chữ ở chỗ của một đối tượng.
                reply = () =>
                    Response.json({ times: [{ source: SECRET }], causal: true, output: SECRET });
                expect(await (await call(path, { method: 'POST' })).json()).toEqual({
                    times: [null],
                    causal: true,
                    output: null,
                });
                reply = () => Response.json(SECRET);
                expect((await call(path, { method: 'POST' })).status).toBe(502);
            },
        );

        it.each([
            ['GET', 'indicators'],
            ['GET', 'bundle'],
            ['GET', 'mine'],
            ['POST', 'mine'],
            ['POST', 'mine/1/versions'],
            ['PATCH', 'mine/1'],
            ['GET', 'mine/versions/1/source'],
            ['POST', 'draft-run'],
            ['POST', 'run/1'],
            ['PUT', 'uses/1'],
        ])('errors of %s %s carry no message', async (method, path) => {
            reply = () =>
                Response.json(
                    { code: 'RUN_FAILED', message: `line 3: ${SECRET}`, source: SECRET },
                    { status: 400 },
                );
            const res = await call(path, { method });
            expect(res.status).toBe(400);
            expect(await res.json()).toEqual({ code: 'RUN_FAILED' });
        });
    });

    describe('the position of an error', () => {
        const refuse = (position: unknown) => () =>
            Response.json({ code: 'PROTECTED_ARGUMENT', message: 'x', position }, { status: 400 });
        const draft = async () => (await call('draft-run', { method: 'POST' })).json();

        it('is forwarded as two numbers and nothing else', async () => {
            reply = refuse({ line: 3, column: 14, source: 'bimat' });
            expect(await draft()).toEqual({
                code: 'PROTECTED_ARGUMENT',
                position: { line: 3, column: 14 },
            });
        });

        it.each(
            [
                null,
                'line 3',
                [3, 14],
                {},
                { line: 3 },
                { line: 0, column: 1 },
                { line: 3, column: -1 },
                { line: 1.5, column: 1 },
                { line: '3', column: 1 },
                { line: 1e300, column: 1 },
            ].map((position) => ({ position })),
        )('is dropped when it is not two positive whole numbers: %j', async ({ position }) => {
            reply = refuse(position);
            expect(await draft()).toEqual({ code: 'PROTECTED_ARGUMENT' });
        });

        it.each(['mine', 'mine/1/versions'])('is forwarded when publishing: %s', async (path) => {
            reply = refuse({ line: 3, column: 14 });
            const res = await call(path, { method: 'POST' });
            expect(await res.json()).toMatchObject({ position: { line: 3, column: 14 } });
        });

        // Ở đây người gọi không gửi mã nào: vị trí chỉ có thể là của công thức người khác.
        it.each([
            ['POST', 'run/1'],
            ['GET', 'indicators'],
            ['GET', 'bundle'],
            ['GET', 'mine'],
            ['PATCH', 'mine/1'],
            ['GET', 'mine/versions/1/source'],
            ['PUT', 'uses/1'],
        ])('stays out of the answer to %s %s', async (method, path) => {
            reply = refuse({ line: 3, column: 14 });
            const res = await call(path, { method });
            expect(await res.json()).toEqual({ code: 'PROTECTED_ARGUMENT' });
        });
    });

    it('a browser abort stops a run, never a write', async () => {
        const browser = new AbortController();
        const signals: AbortSignal[] = [];
        vi.stubGlobal(
            'fetch',
            (_url: string, init: RequestInit) =>
                new Promise((ok, fail) => {
                    const signal = init.signal!;
                    signals.push(signal);
                    signal.addEventListener('abort', () => fail(signal.reason));
                    setTimeout(() => ok(Response.json({})), 50);
                }),
        );
        const { signal } = browser;
        const post = { method: 'POST', signal };
        const all = [call('run/1', post), call('draft-run', post), call('mine', post)];
        await vi.waitFor(() => expect(signals).toHaveLength(3));
        browser.abort();
        expect(signals.map((s) => s.aborted)).toEqual([true, true, false]);
        expect((await Promise.all(all)).map((res) => res.status)).toEqual([503, 503, 200]);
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
        expect(await res.json()).toEqual({ code: 'RATE_LIMITED' });
    });

    it('a broken 2xx answer is a 502', async () => {
        reply = () => new Response('<html>');
        const res = await call('indicators');
        expect(res.status).toBe(502);
    });

    it.each([
        'admin/source-reads',
        'source-reads',
        'indicators/rsi/versions',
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

    it.each([
        ['mine', 'SOURCE_TOO_LARGE'],
        ['draft-run', 'SOURCE_TOO_LARGE'],
        ['run/1', 'REQUEST_TOO_LARGE'],
    ])('rejects a body over 200,000 bytes on %s as %s', async (path, code) => {
        // 'đ' dài 2 byte: ngưỡng đếm byte UTF-8.
        const res = await call(path, { method: 'POST', body: 'đ'.repeat(100_001) });
        expect(res.status).toBe(413);
        expect(res.headers.get('connection')).toBe('close');
        expect(await res.json()).toEqual({ code });
        expect(calls).toEqual([]);
        expect((await call(path, { method: 'POST', body: 'a'.repeat(200_000) })).status).toBe(200);
    });
});
