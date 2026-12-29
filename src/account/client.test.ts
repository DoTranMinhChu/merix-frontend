import { afterEach, describe, expect, it, vi } from 'vitest';
import { deleteDoc, fetchSnapshot, getDoc, putDoc, putList } from './client';

const respond = (make: () => Response) => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => make());
    vi.stubGlobal('fetch', fetch);
    return fetch;
};
afterEach(() => vi.unstubAllGlobals());

const DOC = { kind: 'drawings', key: 'FPT' } as const;

describe('account client', () => {
    it('putDoc sends the raw JSON string untouched', async () => {
        const fetch = respond(() => Response.json({ version: 4 }));
        const body = '{"s":"\\u2028","n":1e21}';
        expect(await putDoc(DOC, body, 3, true)).toEqual({ ok: true, data: { version: 4 } });
        const [url, init] = fetch.mock.calls[0]!;
        expect(url).toBe('/api/account/documents/drawings/FPT');
        expect(init).toMatchObject({ method: 'PUT', keepalive: true });
        expect(init.body).toBe(`{"body":${body},"version":3}`);
        expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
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
        expect(init.headers).toEqual({ 'Content-Type': 'application/json' });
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
