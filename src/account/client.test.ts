import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { deleteDoc, deleteList, fetchSnapshot, getDoc, putDoc, putList } from './client';

const respond = (make: () => Response) => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => make());
    vi.stubGlobal('fetch', fetch);
    return fetch;
};
/** Trang dựng cho tài khoản này (`data-account` của `<html>`). */
const page = (account?: string) =>
    vi.stubGlobal('document', { documentElement: { dataset: { account } } });
beforeEach(() => page('7'));
afterEach(() => vi.unstubAllGlobals());

const DOC = { kind: 'drawings', key: 'FPT' } as const;

describe('account client', () => {
    const LIST = { name: 'A', position: 0, sort: null, symbols: [] };
    const everyCall = () => [
        fetchSnapshot(),
        getDoc(DOC),
        putDoc(DOC, '{}', 1),
        deleteDoc(DOC, 1),
        putList('w-1', LIST, 1),
        deleteList('w-1', 1),
    ];

    it('every call names the account the page was built for', async () => {
        const fetch = respond(() => Response.json({}));
        await Promise.all(everyCall());
        expect(fetch).toHaveBeenCalledTimes(6);
        for (const [, init] of fetch.mock.calls)
            expect(init.headers).toMatchObject({ 'X-Merix-Account': '7' });
    });

    it('a page without an account sends nothing', async () => {
        const fetch = respond(() => Response.json({}));
        page(undefined);
        for (const result of await Promise.all(everyCall()))
            expect(result).toEqual({ ok: false, status: 401, code: 'ACCOUNT_MISMATCH' });
        expect(fetch).not.toHaveBeenCalled();
    });

    it('small calls give up after 15 s, the snapshot after 30 s', async () => {
        const fetch = respond(() => Response.json({}));
        const timeout = vi.spyOn(AbortSignal, 'timeout');
        await Promise.all(everyCall());
        expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([
            30_000, 105_000, 15_000, 15_000, 15_000, 15_000,
        ]);
        fetch.mock.calls.forEach(([, init], i) =>
            expect(init.signal).toBe(timeout.mock.results[i]!.value),
        );
        timeout.mockRestore();
    });

    it('a large body gets time to go up, or come down, a slow line', async () => {
        respond(() => Response.json({ version: 2, body: {} }));
        const timeout = vi.spyOn(AbortSignal, 'timeout');
        await putDoc(DOC, `{"a":"${'x'.repeat(100_000)}"}`, 1);
        await putDoc(DOC, `{"a":"${'x'.repeat(1_000_000)}"}`, 1);
        await getDoc(DOC);
        const [small, large, down] = timeout.mock.calls.map(([ms]) => ms!);
        timeout.mockRestore();
        expect(small).toBe(15_000);
        // 1 MB ở 10 KB/s.
        expect(large).toBeGreaterThanOrEqual(100_000);
        expect(large).toBeLessThan(110_000);
        expect(down).toBe(105_000);
    });

    it('putDoc sends the raw JSON string untouched', async () => {
        const fetch = respond(() => Response.json({ version: 4 }));
        const body = '{"s":"\\u2028","n":1e21}';
        expect(await putDoc(DOC, body, 3, true)).toEqual({ ok: true, data: { version: 4 } });
        const [url, init] = fetch.mock.calls[0]!;
        expect(url).toBe('/api/account/documents/drawings/FPT');
        expect(init).toMatchObject({ method: 'PUT', keepalive: true });
        expect(init.body).toBe(`{"body":${body},"version":3}`);
        expect(init.headers).toMatchObject({ 'Content-Type': 'application/json' });
    });

    it('reads the snapshot and a document', async () => {
        const fetch = respond(() => Response.json({ n: 1 }));
        expect(await fetchSnapshot()).toEqual({ ok: true, data: { n: 1 } });
        await getDoc(DOC);
        expect(fetch.mock.calls.map((c) => c[0])).toEqual([
            '/api/account/sync',
            '/api/account/documents/drawings/FPT',
        ]);
    });

    it('putList sends only the fields the backend accepts', async () => {
        const fetch = respond(() => Response.json({ version: 1 }));
        const list = { id: 'w-1', name: 'A', position: 0, sort: null, symbols: ['FPT'] };
        await putList(list.id, list, 0);
        expect(fetch.mock.calls[0]![0]).toBe('/api/account/watchlists/w-1');
        expect(JSON.parse(fetch.mock.calls[0]![1].body as string)).toEqual({
            name: 'A',
            position: 0,
            sort: null,
            symbols: ['FPT'],
            version: 0,
        });
    });

    it('delete sends the version and accepts 204', async () => {
        const fetch = respond(() => new Response(null, { status: 204 }));
        expect(await deleteDoc(DOC, 2)).toEqual({ ok: true, data: null });
        const [url, init] = fetch.mock.calls[0]!;
        expect(url).toBe('/api/account/documents/drawings/FPT?version=2');
        expect(init.method).toBe('DELETE');
        expect(init.headers).toMatchObject({ 'Content-Type': 'application/json' });
    });

    it('an error keeps the status and code', async () => {
        respond(() => Response.json({ code: 'VERSION_CONFLICT' }, { status: 409 }));
        expect(await putDoc(DOC, '{}', 1)).toEqual({
            ok: false,
            status: 409,
            code: 'VERSION_CONFLICT',
        });
        respond(() => new Response('no', { status: 403 }));
        expect(await fetchSnapshot()).toEqual({ ok: false, status: 403, code: 'UNKNOWN' });
    });

    it('a 204 is a success only for DELETE', async () => {
        respond(() => new Response(null, { status: 204 }));
        const lost = { ok: false, status: 0, code: 'NETWORK' };
        const list = { name: 'A', position: 0, sort: null, symbols: [] };
        expect(await fetchSnapshot()).toEqual(lost);
        expect(await getDoc(DOC)).toEqual(lost);
        expect(await putDoc(DOC, '{}', 1)).toEqual(lost);
        expect(await putList('w-1', list, 1)).toEqual(lost);
    });

    it('a 429 carries retryAfter in seconds', async () => {
        const limited = { code: 'RATE_LIMITED' };
        respond(() => Response.json(limited, { status: 429, headers: { 'Retry-After': '17' } }));
        expect(await fetchSnapshot()).toEqual({
            ok: false,
            status: 429,
            code: 'RATE_LIMITED',
            retryAfter: 17,
        });
    });

    it('network errors become status 0', async () => {
        const lost = { ok: false, status: 0, code: 'NETWORK' };
        respond(() => {
            throw new TypeError('offline');
        });
        expect(await fetchSnapshot()).toEqual(lost);
        // Thân 200 không phải JSON (cổng đăng nhập Wi-Fi) cũng là chưa tới được máy chủ.
        respond(() => new Response('<html>'));
        expect(await fetchSnapshot()).toEqual(lost);
    });
});
