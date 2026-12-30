import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    bundleById,
    bundleByRefs,
    myIndicators,
    ownSource,
    publishNew,
    publishVersion,
    recordUse,
    runDraft,
    runVersion,
    searchLibrary,
    updateIndicator,
} from './client';

const stub = (reply: () => Response | Promise<Response>) => {
    const fn = vi.fn(async (_url: string, _init?: RequestInit) => reply());
    vi.stubGlobal('fetch', fn);
    return fn;
};
/** Trang dựng cho tài khoản này (`data-account` của `<html>`). */
const page = (account?: string) =>
    vi.stubGlobal('document', { documentElement: { dataset: { account } } });
beforeEach(() => page('7'));
afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('library client', () => {
    describe('names the account the page was built for', () => {
        const run = { window: null, params: {} };
        const version = {
            version: '1.0.0',
            notes: '',
            source: 'x',
            derivedFromVersionId: null,
            visibility: 'OPEN' as const,
        };
        const accountCalls = () => [
            myIndicators(),
            publishNew({ ...version, slug: 'a_b', name: 'A', description: '', category: 'OTHER' }),
            publishVersion(1, version),
            updateIndicator(1, {}),
            ownSource(1),
            runDraft({ ...run, source: 'x' }),
        ];
        const named = (fetch: ReturnType<typeof stub>) =>
            fetch.mock.calls.map(([, init]) => new Headers(init?.headers).get('X-Merix-Account'));

        it('on every account call, on run and on recordUse', async () => {
            const fetch = stub(() => Response.json({}));
            await Promise.all([...accountCalls(), runVersion(1, run)]);
            recordUse(1);
            expect(named(fetch)).toEqual(Array(8).fill('7'));
            fetch.mockClear();
            await Promise.all([bundleById(1), searchLibrary({})]);
            expect(named(fetch)).toEqual([null, null]);
        });

        it('a signed-out page sends no account call, but still runs', async () => {
            const fetch = stub(() => Response.json({}));
            page(undefined);
            for (const result of await Promise.all(accountCalls()))
                expect(result).toEqual({ ok: false, status: 401, code: 'UNAUTHORIZED' });
            recordUse(1);
            expect(fetch).not.toHaveBeenCalled();
            expect(await runVersion(1, run)).toEqual({ ok: true, data: {} });
            expect(named(fetch)).toEqual([null]);
        });
    });

    describe('when the session of the page has ended', () => {
        const ended = () => Response.json({ code: 'UNAUTHORIZED' }, { status: 401 });
        const run = { window: null, params: {} };

        it('a run is sent once more, after the session had time to refresh', async () => {
            vi.useFakeTimers();
            const fetch = stub(() => Response.json({}));
            fetch.mockImplementationOnce(async () => ended());
            const result = runVersion(1, run);
            await vi.advanceTimersByTimeAsync(400);
            expect(fetch).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(200);
            expect(await result).toEqual({ ok: true, data: {} });
        });

        it('a refresh slower than the proxy waits for is tried once more too', async () => {
            vi.useFakeTimers();
            const unknown = () => Response.json({ code: 'SESSION_UNKNOWN' }, { status: 503 });
            const fetch = stub(() => Response.json({}));
            fetch.mockImplementationOnce(async () => unknown());
            const result = runVersion(1, run);
            await vi.advanceTimersByTimeAsync(600);
            expect(await result).toEqual({ ok: true, data: {} });

            stub(unknown);
            const failed = runVersion(1, run);
            await vi.advanceTimersByTimeAsync(600);
            // Câu lỗi có sẵn: "Không kết nối được máy chủ".
            expect(await failed).toEqual({ ok: false, status: 503, code: 'BACKEND_UNREACHABLE' });
        });

        it('a second refusal is final, and other refusals are not retried', async () => {
            vi.useFakeTimers();
            const fetch = stub(ended);
            const result = runVersion(1, run);
            await vi.advanceTimersByTimeAsync(5_000);
            expect(await result).toEqual({ ok: false, status: 401, code: 'UNAUTHORIZED' });
            expect(fetch).toHaveBeenCalledTimes(2);
            const other = stub(() => Response.json({ code: 'ACCOUNT_MISMATCH' }, { status: 401 }));
            expect(await runVersion(1, run)).toMatchObject({ code: 'ACCOUNT_MISMATCH' });
            expect(other).toHaveBeenCalledTimes(1);
        });
    });

    it('a refused draft keeps the position of its error', async () => {
        const position = { line: 3, column: 14 };
        stub(() => Response.json({ code: 'PROTECTED_ARGUMENT', position }, { status: 400 }));
        expect(await runDraft({ window: null, params: {}, source: 'x' })).toStrictEqual({
            ok: false,
            status: 400,
            code: 'PROTECTED_ARGUMENT',
            position,
        });
    });

    it('returns the data of a 2xx answer and builds the proxy URL', async () => {
        const fetch = stub(() => Response.json({ items: [], nextCursor: null }));
        expect(await searchLibrary({ q: 'a b', sort: 'new', category: '' })).toEqual({
            ok: true,
            data: { items: [], nextCursor: null },
        });
        await searchLibrary({ signal: 'FILTER' });
        await bundleById(7);
        await bundleByRefs(['rsi@1.0.0', 'ema@2.0.0']);
        expect(fetch.mock.calls.map((c) => c[0])).toEqual([
            '/api/library/indicators?q=a+b&sort=new',
            '/api/library/indicators?signal=FILTER',
            '/api/library/bundle?id=7',
            '/api/library/bundle?refs=rsi%401.0.0%2Cema%402.0.0',
        ]);
    });

    it('a version without signals reads as having none', async () => {
        const versions = [{ versionId: 1, signals: ['BUY'] }, { versionId: 2 }];
        stub(() => Response.json({ roots: [], versions, problems: [] }));
        for (const res of [await bundleById(1), await bundleByRefs(['a'])])
            expect(res).toMatchObject({
                ok: true,
                data: { versions: [{ signals: ['BUY'] }, { signals: [] }] },
            });
    });

    it.each([undefined, null, {}, 'x', [null], ['x']])(
        'a bundle with malformed versions is a failed result: %j',
        async (versions) => {
            stub(() => Response.json({ roots: [], versions, problems: [] }));
            for (const res of [await bundleById(1), await bundleByRefs(['a'])])
                expect(res).toEqual({ ok: false, status: 0, code: 'NETWORK' });
        },
    );

    it('sends writes as JSON', async () => {
        const fetch = stub(() => Response.json({}));
        await publishVersion(3, {
            version: '1.0.1',
            notes: '',
            source: 'x',
            derivedFromVersionId: null,
            visibility: 'PROTECTED',
        });
        await updateIndicator(3, { listed: false });
        expect(fetch.mock.calls.map((c) => [c[1]?.method, c[0], c[1]?.body])).toEqual([
            [
                'POST',
                '/api/library/mine/3/versions',
                '{"version":"1.0.1","notes":"","source":"x","derivedFromVersionId":null,"visibility":"PROTECTED"}',
            ],
            ['PATCH', '/api/library/mine/3', '{"listed":false}'],
        ]);
        expect(fetch.mock.calls[0]![1]!.headers).toEqual({
            'Content-Type': 'application/json',
            'X-Merix-Account': '7',
        });
    });

    it('keeps the backend error code', async () => {
        stub(() => Response.json({ code: 'SLUG_TAKEN', message: 'x' }, { status: 409 }));
        expect(await bundleById(1)).toEqual({ ok: false, status: 409, code: 'SLUG_TAKEN' });
        stub(() => new Response('<html>', { status: 502 }));
        expect(await bundleById(1)).toEqual({ ok: false, status: 502, code: 'UNKNOWN' });
    });

    it('network errors become NETWORK', async () => {
        const network = { ok: false, status: 0, code: 'NETWORK' };
        stub(() => Promise.reject(new TypeError('Failed to fetch')));
        expect(await bundleById(1)).toEqual(network);
        // Thân đứt giữa chừng cũng là lỗi mạng, không phải dữ liệu rỗng.
        stub(() => new Response('{"items":'));
        expect(await searchLibrary({})).toEqual(network);
    });

    const input = { window: null, params: { length: 14 } };

    it('asks the server to run a version or a draft, and reads own source', async () => {
        const fetch = stub(() => Response.json({}));
        await runVersion(5, input);
        await runDraft({ ...input, source: 'plot(close)' });
        await ownSource(5);
        expect(fetch.mock.calls.map((c) => [c[1]?.method, c[0], c[1]?.body])).toEqual([
            ['POST', '/api/library/run/5', '{"window":null,"params":{"length":14}}'],
            [
                'POST',
                '/api/library/draft-run',
                '{"window":null,"params":{"length":14},"source":"plot(close)"}',
            ],
            ['GET', '/api/library/mine/versions/5/source', undefined],
        ]);
    });

    it('a refused run keeps its code and wait', async () => {
        const refuse = (headers?: HeadersInit) => () =>
            Response.json({ code: 'RATE_LIMITED', message: 'x' }, { status: 429, headers });
        stub(refuse({ 'Retry-After': '17' }));
        const refused = { ok: false, status: 429, code: 'RATE_LIMITED' };
        expect(await runVersion(5, input)).toStrictEqual({ ...refused, retryAfter: 17 });
        stub(refuse());
        expect(await runVersion(5, input)).toStrictEqual(refused);
    });

    it('an aborted run is a NETWORK result', async () => {
        const network = { ok: false, status: 0, code: 'NETWORK' };
        const stopped = () => new DOMException('stop', 'AbortError');
        // Huỷ khi đang chờ trả lời.
        vi.stubGlobal(
            'fetch',
            (_url: string, init: RequestInit) =>
                new Promise((_ok, fail) =>
                    init.signal!.addEventListener('abort', () => fail(stopped())),
                ),
        );
        const waiting = new AbortController();
        const run = runVersion(5, input, waiting.signal);
        waiting.abort();
        expect(await run).toEqual(network);
        // Huỷ khi đang đọc thân của một phản hồi lỗi.
        const reading = new AbortController();
        vi.stubGlobal('fetch', async () => ({
            ok: false,
            status: 503,
            headers: new Headers(),
            json: async () => {
                reading.abort();
                throw stopped();
            },
        }));
        const draft = runDraft({ ...input, source: 'x' }, reading.signal);
        expect(await draft).toEqual(network);
    });

    it('a stalled bundle or publish is a NETWORK result, other writes are never cut off', async () => {
        const limit = new AbortController();
        const timeout = vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);
        const fetch = vi.fn(
            (_url: string, init: RequestInit) =>
                new Promise((_ok, fail) =>
                    init.signal?.addEventListener('abort', () => fail(new Error('stop'))),
                ),
        );
        vi.stubGlobal('fetch', fetch);
        const version = {
            version: '1.0.0',
            notes: '',
            source: 'x',
            derivedFromVersionId: null,
            visibility: 'OPEN' as const,
        };
        const waiting = [
            bundleById(1),
            bundleByRefs(['a']),
            publishVersion(1, version),
            publishNew({ ...version, slug: 'a_b', name: 'A', description: '', category: 'OTHER' }),
        ];
        void updateIndicator(1, {});
        expect(timeout.mock.calls).toEqual([[10_000], [10_000], [20_000], [20_000]]);
        expect(fetch.mock.calls[4]![1].signal).toBeUndefined();
        limit.abort();
        for (const res of await Promise.all(waiting))
            expect(res).toEqual({ ok: false, status: 0, code: 'NETWORK' });
        timeout.mockRestore();
    });

    it('recordUse never rejects', async () => {
        const fetch = stub(() => Promise.reject(new TypeError('down')));
        expect(recordUse(9)).toBeUndefined();
        await new Promise((ok) => setTimeout(ok));
        expect(fetch.mock.calls[0]![0]).toBe('/api/library/uses/9');
        expect(fetch.mock.calls[0]![1]).toMatchObject({ method: 'PUT', keepalive: true });
    });
});
