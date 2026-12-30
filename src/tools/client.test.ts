import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createToolsClient } from './client';
import type { AlertInput, ScanRequest, TestRequest } from './types';

/** Trang dựng cho tài khoản này (`data-account` của `<html>`). */
const page = (account?: string) =>
    vi.stubGlobal('document', { documentElement: { dataset: { account } } });
beforeEach(() => page('7'));
afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

function setup(reply: () => Response | Promise<Response> = () => Response.json({})) {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => reply());
    return { fetch, tools: createToolsClient(fetch as unknown as typeof globalThis.fetch) };
}

const SCAN: ScanRequest = {
    target: { source: 'filter(close > 10)' },
    params: {},
    timeframe: '1D',
    within: 1,
};
const TEST: TestRequest = {
    window: {
        symbol: 'FPT',
        timeframe: '1D',
        from: '2021-01-04',
        to: '2026-12-29',
        priceBasis: null,
    },
    params: { length: 14 },
    rules: { capital: 100_000_000, size: 1, fee: 0.0015, tax: 0.001, slippage: 0.001 },
    from: '2021-12-29',
    grid: null,
};
const ALERT: AlertInput = {
    symbol: 'FPT',
    kind: 'PRICE',
    condition: 'CROSS',
    level: 47.05,
    priceBasis: null,
    geometry: null,
    target: null,
    params: {},
    plotId: null,
    label: '',
    repeat: false,
    expiresOn: null,
    message: '',
};

describe('tools client', () => {
    it('each call goes to its own proxy path and names the account of the page', async () => {
        const { fetch, tools } = setup();
        await tools.startScan(SCAN);
        await tools.scan('a/b');
        await tools.runTest({ versionId: 12 }, TEST);
        await tools.runTest({ source: 'buy(true)' }, TEST);
        await tools.alerts();
        await tools.createAlert(ALERT);
        await tools.updateAlert('5', { state: 'PAUSED' });
        await tools.fires();
        expect(
            fetch.mock.calls.map(([url, init]) => [
                init.method,
                url.replace('/api/tools/', ''),
                init.body && JSON.parse(init.body as string),
            ]),
        ).toEqual([
            ['POST', 'scans', SCAN],
            ['GET', 'scans/a%2Fb', undefined],
            ['POST', 'tests/12', TEST],
            ['POST', 'draft-tests', { ...TEST, source: 'buy(true)' }],
            ['GET', 'alerts', undefined],
            ['POST', 'alerts', ALERT],
            ['PATCH', 'alerts/5', { state: 'PAUSED' }],
            ['GET', 'alert-fires', undefined],
        ]);
        for (const [, init] of fetch.mock.calls)
            expect(init.headers).toEqual({
                'X-Merix-Account': '7',
                ...(init.body && { 'Content-Type': 'application/json' }),
            });
    });

    it('a guest page names no account', async () => {
        page(undefined);
        const { fetch, tools } = setup();
        expect(await tools.startScan(SCAN)).toEqual({ ok: true, data: {} });
        expect(fetch.mock.calls[0]![1].headers).toEqual({ 'Content-Type': 'application/json' });
    });

    it('deleting answers with nothing', async () => {
        const { fetch, tools } = setup(() => new Response(null, { status: 204 }));
        expect(await tools.deleteAlert('5')).toEqual({ ok: true, data: null });
        // `keepalive`: lệnh xoá còn chờ hoàn tác được gửi cả khi trang đang đóng.
        expect(fetch.mock.calls[0]).toMatchObject([
            '/api/tools/alerts/5',
            { method: 'DELETE', keepalive: true },
        ]);
        // Chỉ 204 mới là đã xoá.
        for (const wrong of ['<html>', '{}']) {
            const { tools: other } = setup(() => new Response(wrong));
            expect(await other.deleteAlert('5')).toEqual({ ok: false, status: 0, code: 'NETWORK' });
        }
    });

    describe('when the session has ended', () => {
        const refuse = (code: string) => Response.json({ code }, { status: 401 });

        it.each(['UNAUTHORIZED', 'SESSION_UNKNOWN'])(
            '%s: tries once more, because the next request may have refreshed the session',
            async (code) => {
                vi.useFakeTimers();
                const { fetch, tools } = setup();
                fetch.mockImplementationOnce(async () => refuse(code));
                const scan = tools.startScan(SCAN);
                await vi.advanceTimersByTimeAsync(400);
                expect(fetch).toHaveBeenCalledTimes(1);
                await vi.advanceTimersByTimeAsync(200);
                expect(await scan).toEqual({ ok: true, data: {} });
                expect(fetch.mock.calls[1]![1].body).toBe(JSON.stringify(SCAN));
            },
        );

        it('then asks to sign in', async () => {
            vi.useFakeTimers();
            const { fetch, tools } = setup(() => refuse('UNAUTHORIZED'));
            for (const send of [() => tools.startScan(SCAN), () => tools.alerts()]) {
                fetch.mockClear();
                const result = send();
                await vi.advanceTimersByTimeAsync(5_000);
                expect(await result).toStrictEqual({ ok: false, status: 401, code: 'signIn' });
                expect(fetch).toHaveBeenCalledTimes(2);
            }
        });

        it('a guest page is asked at once, and another account is never retried', async () => {
            const mismatch = setup(() => refuse('ACCOUNT_MISMATCH'));
            expect(await mismatch.tools.alerts()).toMatchObject({ code: 'ACCOUNT_MISMATCH' });
            expect(mismatch.fetch).toHaveBeenCalledTimes(1);
            page(undefined);
            const guest = setup(() => refuse('UNAUTHORIZED'));
            expect(await guest.tools.alerts()).toMatchObject({ code: 'signIn' });
            expect(guest.fetch).toHaveBeenCalledTimes(1);
        });
    });

    it('a refused draft keeps the position of its error', async () => {
        const position = { line: 3, column: 14 };
        const { tools } = setup(() =>
            Response.json({ code: 'PROTECTED_CALLS', position }, { status: 400 }),
        );
        expect(await tools.runTest({ source: 'x' }, TEST)).toStrictEqual({
            ok: false,
            status: 400,
            code: 'PROTECTED_CALLS',
            position,
        });
    });

    it.each([
        ['NOTHING_TO_SCAN', 400],
        ['NOTHING_TO_TEST', 400],
        ['NOT_CAUSAL', 400],
        ['RUNS_IN_BROWSER', 400],
        ['TOO_MANY_COMBINATIONS', 400],
        ['ALERT_INVALID', 400],
        ['SIGN_IN_REQUIRED', 401],
        ['ACCOUNT_MISMATCH', 401],
        ['PARAMS_LIMIT', 403],
        ['SCAN_BUSY', 409],
        ['ALERT_LIMIT', 409],
        ['ALERT_DUPLICATE', 409],
        ['BASIS_CHANGED', 409],
        ['SCAN_QUEUE_FULL', 503],
        ['RUNNER_UNAVAILABLE', 503],
    ])('each server code becomes its own reason: %s', async (code, status) => {
        const { tools } = setup(() => Response.json({ code, message: 'chi tiết' }, { status }));
        expect(await tools.startScan(SCAN)).toStrictEqual({ ok: false, status, code });
    });

    it('a refusal says how long to wait, and an answer without a code is UNKNOWN', async () => {
        const headers = { 'Retry-After': '17' };
        const limited = setup(() =>
            Response.json({ code: 'RATE_LIMITED', message: 'x' }, { status: 429, headers }),
        );
        expect(await limited.tools.startScan(SCAN)).toStrictEqual({
            ok: false,
            status: 429,
            code: 'RATE_LIMITED',
            retryAfter: 17,
        });
        const html = setup(() => new Response('<html>', { status: 502 }));
        expect(await html.tools.alerts()).toStrictEqual({
            ok: false,
            status: 502,
            code: 'UNKNOWN',
        });
    });

    it('a lost connection is offline, not a crash', async () => {
        const offline = { ok: false, status: 0, code: 'NETWORK' };
        const down = setup(() => Promise.reject(new TypeError('Failed to fetch')));
        expect(await down.tools.scan('x')).toEqual(offline);
        // Thân đứt giữa chừng cũng là lỗi mạng, không phải kết quả rỗng.
        expect(await setup(() => new Response('{"rows":')).tools.scan('x')).toEqual(offline);
    });

    it('a request that hangs is given up after 30 s', async () => {
        const timeout = vi.spyOn(AbortSignal, 'timeout');
        const { fetch, tools } = setup();
        await tools.scan('x');
        expect(timeout).toHaveBeenCalledWith(30_000);
        expect(fetch.mock.calls[0]![1].signal).toBe(timeout.mock.results[0]!.value);
        timeout.mockRestore();
    });

    it('cancelling outlives the page and never throws', async () => {
        const { fetch, tools } = setup(() => Promise.reject(new TypeError('down')));
        expect(tools.cancelScan('abc')).toBeUndefined();
        expect(fetch.mock.calls[0]).toMatchObject([
            '/api/tools/scans/abc',
            { method: 'DELETE', keepalive: true },
        ]);
        const broken = createToolsClient(() => {
            throw new TypeError('no fetch');
        });
        expect(broken.cancelScan('abc')).toBeUndefined();
        // Một promise bị từ chối mà không ai bắt sẽ làm hỏng lượt test này.
        await new Promise((ok) => setTimeout(ok));
    });
});
