/**
 * Proxy `/api/tools`. Tên file bắt đầu bằng `_` để Astro không biến nó thành một route.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));
import { ALL } from './tools/[...path]';
import type { Report } from '@merix/analysis';
import type { AlertFire, AlertView, ScanStatus, TestReply } from '../../tools/types';

const TOKENLESS = { token: null, account: null };
const SCAN = '0123456789abcdef0123456789abcdef';
const status: ScanStatus = {
    scanId: SCAN,
    state: 'DONE',
    ahead: 0,
    done: 2,
    total: 2,
    reason: null,
    session: '2026-12-29',
    current: 2,
    columns: [{ name: 'RSI', format: 'number', decimals: 1, align: 'right' }],
    rows: [{ symbol: 'FPT', date: '2026-12-29', close: 95.1, volume: null, values: [28.4, null] }],
    skipped: { quiet: 1, adjusting: 0 },
    failed: 0,
};
const report: Report = {
    trades: 1,
    openProfit: null,
    totalReturn: 0.1,
    holdReturn: 0.2,
    winRate: 1,
    profitFactor: null,
    maxDrawdown: 0.05,
    cagr: null,
    sharpe: null,
    missed: { locked: 1, noTrading: 0, tooSmall: 0 },
    filledOpens: 0,
};
const test: TestReply = {
    kind: 'test',
    report,
    trades: [
        {
            entryTime: 1,
            entryPrice: 90,
            exitTime: 2,
            exitPrice: 95,
            quantity: 100,
            profit: 480,
            open: false,
        },
    ],
};
const sweep: TestReply = {
    kind: 'sweep',
    split: '2025-01-02',
    cells: [
        { params: { length: 14 }, train: report, check: report, failure: null },
        { params: { length: 20 }, train: null, check: null, failure: 'budget' },
    ],
};
const fire: AlertFire = {
    alertId: '5',
    session: '2026-12-29',
    close: 95.1,
    level: 95,
    condition: 'BELOW',
    alertLevel: 96,
};
const alert: AlertView = {
    alertId: '5',
    symbol: 'FPT',
    kind: 'INDICATOR',
    condition: 'CROSS_UP',
    level: 30,
    params: { length: 14, on: true },
    plotId: 'rsi',
    label: 'RSI',
    repeat: true,
    expiresOn: null,
    message: '',
    state: 'ACTIVE',
    stopReason: null,
    checkedSession: '2026-12-29',
    waitingForPrices: false,
    indicator: { slug: 'rsi_plus', version: '1.0.0', name: 'RSI plus' },
    lastFire: {
        session: '2026-12-29',
        close: 95.1,
        level: 31.2,
        condition: 'CROSS_UP',
        alertLevel: 30,
    },
};
/** Câu trả lời đúng hợp đồng của mỗi đường. */
function answer(url: string, method?: string): unknown {
    if (method === 'DELETE') return null;
    if (url.includes('/scans')) return status;
    if (url.includes('test')) return test;
    if (url.endsWith('/alert-fires')) return [fire];
    return method === 'GET' ? [alert] : alert;
}

let calls: { url: string; init: RequestInit }[];
let reply: (url: string, method?: string) => Response;
let lastRequest: Request;

beforeEach(() => {
    calls = [];
    reply = (url, method) => {
        const body = answer(url.replace('http://backend.test', ''), method);
        return body === null ? new Response(null, { status: 204 }) : Response.json(body);
    };
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            calls.push({ url, init });
            return reply(url, init.method);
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

interface Call {
    body?: string;
    origin?: string | null;
    type?: string;
    token?: string | null;
    /** Tài khoản trang nói nó thuộc về; null là không gửi. */
    account?: string | null;
    /** Middleware không hỏi được backend về phiên này. */
    unknown?: boolean;
    signal?: AbortSignal;
}

function call(method: string, path: string, options: Call = {}): Promise<Response> {
    const {
        origin = 'http://localhost',
        type = 'application/json',
        token = TOKEN,
        account = '7',
        signal,
    } = options;
    const body = method === 'POST' || method === 'PATCH' ? (options.body ?? '{"a":1}') : undefined;
    const url = new URL(`http://localhost/api/tools/${path}`);
    const headers: Record<string, string> = {};
    if (origin !== null) headers.origin = origin;
    if (body !== undefined) headers['content-type'] = type;
    if (account !== null) headers['x-merix-account'] = account;
    lastRequest = new Request(url, { method, headers, body, signal });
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
        expect(res.status).toBe(method === 'DELETE' ? 204 : 200);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        if (method !== 'DELETE') expect(await res.json()).toEqual(answer(target, method));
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
            for (const guest of [TOKENLESS, { token: 'garbage', account: null }]) {
                calls = [];
                expect((await call(method, path, guest)).ok).toBe(true);
                expect(sent()).toEqual([`${method} ${target}`]);
                expect(headersOf()['X-Forwarded-For']).toBe('203.0.113.7');
                expect(headersOf()).not.toHaveProperty('Authorization');
            }
        },
    );

    // Trang ghi tên một người mà phiên đã hết: quét theo hạn mức của khách thì phải nói ra.
    it('a page whose session has ended cannot start a scan but can follow and stop one', async () => {
        for (const token of [null, 'garbage']) {
            const res = await call('POST', 'scans', { token });
            expect(res.status).toBe(401);
            expect(await res.json()).toEqual({ code: 'UNAUTHORIZED' });
        }
        expect(calls).toEqual([]);
        expect((await call('GET', `scans/${SCAN}`, { token: null })).status).toBe(200);
        expect((await call('DELETE', `scans/${SCAN}`, { token: null })).status).toBe(204);
        expect(headersOf()).not.toHaveProperty('Authorization');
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

    it.each([...PRIVATE, SCANS[0]])(
        'answers 503, not 401, when the backend could not be asked about the session: %s %s',
        async (method, path) => {
            const res = await call(method, path, { token: null, unknown: true });
            expect(res.status).toBe(503);
            expect(res.headers.get('Cache-Control')).toBe('no-store');
            expect(await res.json()).toEqual({ code: 'SESSION_UNKNOWN' });
            expect(calls).toEqual([]);
        },
    );

    it.each(ALL_ROUTES)(
        'a page built for another account is refused: %s %s',
        async (method, path) => {
            // null: trang dựng lúc chưa đăng nhập, phiên có sau đó ở tab khác.
            for (const account of ['8', '07', '7, 8', '', null]) {
                const res = await call(method, path, { account });
                expect(res.status).toBe(401);
                expect(res.headers.get('Cache-Control')).toBe('no-store');
                expect(await res.json()).toEqual({ code: 'ACCOUNT_MISMATCH' });
            }
            expect(lastRequest.bodyUsed).toBe(false);
            expect(calls).toEqual([]);
        },
    );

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

    it.each([
        ['RATE_LIMITED', 429],
        ['SCAN_QUEUE_FULL', 503],
    ])('Retry-After passes through: %s', async (code, status) => {
        reply = () =>
            Response.json({ code, message: 'x' }, { status, headers: { 'Retry-After': '17' } });
        const res = await call('POST', 'scans');
        expect(res.status).toBe(status);
        expect(res.headers.get('Retry-After')).toBe('17');
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(await res.json()).toEqual({ code });
    });

    it('only a 204 says something was deleted', async () => {
        for (const path of ['alerts/5', `scans/${SCAN}`]) {
            reply = () => new Response(null, { status: 204 });
            const res = await call('DELETE', path);
            expect(res.status).toBe(204);
            expect(res.headers.get('Cache-Control')).toBe('no-store');
            for (const wrong of ['<html>', '', '{"source":"bimat"}']) {
                reply = () => new Response(wrong);
                const bad = await call('DELETE', path);
                expect(bad.status).toBe(502);
                expect(await bad.json()).toEqual({ code: 'BAD_GATEWAY' });
            }
        }
        reply = () => new Response('{"items":');
        expect((await call('GET', 'alerts')).status).toBe(502);
    });

    describe('a wrong backend answer does not leak a formula', () => {
        const SECRET = 'bimat_4821 = 0.7391';
        /** Thêm các trường lạ vào mọi đối tượng, trừ `params` vì tên ở đó do công thức đặt. */
        const pollute = (value: unknown, key = ''): unknown => {
            if (Array.isArray(value)) return value.map((item) => pollute(item));
            if (typeof value !== 'object' || value === null) return value;
            const inner = Object.entries(value).map(([k, v]) => [k, pollute(v, k)]);
            const extra = { source: SECRET, target: { source: SECRET }, equity: [0.7391] };
            return { ...Object.fromEntries(inner), ...(key !== 'params' && extra) };
        };

        it.each([
            ['POST', 'scans', status],
            ['GET', `scans/${SCAN}`, status],
            ['POST', 'tests/1', test],
            ['POST', 'draft-tests', test],
            ['POST', 'tests/1', sweep],
            ['POST', 'draft-tests', sweep],
            ['GET', 'alerts', [alert]],
            ['POST', 'alerts', alert],
            ['PATCH', 'alerts/5', alert],
            ['GET', 'alert-fires', [fire]],
        ])('%s %s answers only the fields of the contract', async (method, path, right) => {
            reply = () => Response.json(pollute(right));
            expect(await (await call(method, path)).json()).toEqual(right);
            // Chữ ở chỗ của cả câu trả lời.
            reply = () => Response.json(SECRET);
            expect((await call(method, path)).status).toBe(502);
        });

        it('rows come only with a finished scan', async () => {
            for (const state of ['QUEUED', 'RUNNING', 'FAILED']) {
                reply = () => Response.json({ ...status, state });
                const res = await call('GET', `scans/${SCAN}`);
                expect(await res.json()).toEqual({ ...status, state, rows: [] });
            }
        });

        it('a test is not a sweep, and neither is anything else', async () => {
            reply = () => Response.json({ ...sweep, report, trades: test.trades });
            expect(await (await call('POST', 'tests/1')).json()).toEqual(sweep);
            for (const kind of [undefined, 'other', 'constructor']) {
                reply = () => Response.json({ ...test, kind });
                expect((await call('POST', 'tests/1')).status).toBe(502);
            }
        });

        it('parameters are plain values', async () => {
            const params = { length: 14, hidden: { source: SECRET }, list: [SECRET] };
            reply = () => Response.json({ ...alert, params });
            const res = await call('PATCH', 'alerts/5');
            expect((await res.json()).params).toEqual({ length: 14 });
        });
    });

    describe('the position of an error', () => {
        const position = { line: 3, column: 14 };
        const at = async (method: string, path: string, body?: object) => {
            reply = () =>
                Response.json(
                    { code: 'PROTECTED_CALLS', message: 'x', position: { ...position, source: 1 } },
                    { status: 400 },
                );
            const res = await call(method, path, { body: body && JSON.stringify(body) });
            return ((await res.json()) as { position?: unknown }).position;
        };

        it('goes to a caller who sent the formula', async () => {
            expect(await at('POST', 'draft-tests', { source: 'x' })).toEqual(position);
            for (const path of ['scans', 'alerts'])
                expect(await at('POST', path, { target: { source: 'x' } })).toEqual(position);
        });

        it('never to anyone else', async () => {
            expect(await at('POST', 'tests/1', { source: 'x', target: { source: 'x' } })).toBe(
                undefined,
            );
            for (const target of [{ versionId: 1 }, { versionId: 1, source: 'x' }, null, 'x'])
                for (const path of ['scans', 'alerts'])
                    expect(await at('POST', path, { target, source: 'x' })).toBe(undefined);
            for (const [method, path] of [
                ['GET', `scans/${SCAN}`],
                ['GET', 'alerts'],
                ['PATCH', 'alerts/5'],
            ] as const)
                expect(await at(method, path, { target: { source: 'x' } })).toBe(undefined);
        });

        it('a body that is not JSON is no reason to fail', async () => {
            reply = () => Response.json({ code: 'BAD_REQUEST', position }, { status: 400 });
            const res = await call('POST', 'scans', { body: '{"target":' });
            expect(await res.json()).toEqual({ code: 'BAD_REQUEST' });
        });
    });

    it('closing the page stops a test, never a scan or an alert', async () => {
        const browser = new AbortController();
        const signals: AbortSignal[] = [];
        vi.stubGlobal(
            'fetch',
            (url: string, init: RequestInit) =>
                new Promise((ok, fail) => {
                    const signal = init.signal!;
                    signals.push(signal);
                    signal.addEventListener('abort', () => fail(signal.reason));
                    setTimeout(() => ok(Response.json(answer(url, init.method))), 50);
                }),
        );
        const { signal } = browser;
        const all = ['tests/1', 'draft-tests', 'scans', 'alerts'].map((path) =>
            call('POST', path, { signal }),
        );
        await vi.waitFor(() => expect(signals).toHaveLength(4));
        browser.abort();
        expect(signals.map((s) => s.aborted)).toEqual([true, true, false, false]);
        expect((await Promise.all(all)).map((res) => res.status)).toEqual([503, 503, 200, 200]);
    });

    // `main-service` tự dừng sau 5 giây: phải chờ lâu hơn để nhận đúng mã của nó.
    it('gives up after six seconds', async () => {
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
        await vi.advanceTimersByTimeAsync(5_900);
        expect(done).toBe(false);
        await vi.advanceTimersByTimeAsync(200);
        const res = await pending;
        expect(res.status).toBe(503);
        expect(await res.json()).toEqual({ code: 'TIMEOUT' });
    });
});
