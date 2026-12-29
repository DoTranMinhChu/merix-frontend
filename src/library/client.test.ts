import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    bundleById,
    bundleByRefs,
    publishVersion,
    recordUse,
    searchLibrary,
    updateIndicator,
} from './client';

const stub = (reply: () => Response | Promise<Response>) => {
    const fn = vi.fn(async (_url: string, _init?: RequestInit) => reply());
    vi.stubGlobal('fetch', fn);
    return fn;
};
afterEach(() => vi.unstubAllGlobals());

describe('library client', () => {
    it('returns the data of a 2xx answer and builds the proxy URL', async () => {
        const fetch = stub(() => Response.json({ items: [], nextCursor: null }));
        expect(await searchLibrary({ q: 'a b', sort: 'new', category: '' })).toEqual({
            ok: true,
            data: { items: [], nextCursor: null },
        });
        await bundleById(7);
        await bundleByRefs(['rsi@1.0.0', 'ema@2.0.0']);
        expect(fetch.mock.calls.map((c) => c[0])).toEqual([
            '/api/library/indicators?q=a+b&sort=new',
            '/api/library/bundle?id=7',
            '/api/library/bundle?refs=rsi%401.0.0%2Cema%402.0.0',
        ]);
    });

    it('sends writes as JSON', async () => {
        const fetch = stub(() => Response.json({}));
        await publishVersion(3, {
            version: '1.0.1',
            notes: '',
            source: 'x',
            derivedFromVersionId: null,
        });
        await updateIndicator(3, { listed: false });
        expect(fetch.mock.calls.map((c) => [c[1]?.method, c[0], c[1]?.body])).toEqual([
            [
                'POST',
                '/api/library/mine/3/versions',
                '{"version":"1.0.1","notes":"","source":"x","derivedFromVersionId":null}',
            ],
            ['PATCH', '/api/library/mine/3', '{"listed":false}'],
        ]);
        expect(fetch.mock.calls[0]![1]!.headers).toEqual({ 'Content-Type': 'application/json' });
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

    it('recordUse never rejects', async () => {
        const fetch = stub(() => Promise.reject(new TypeError('down')));
        expect(recordUse(9)).toBeUndefined();
        await new Promise((ok) => setTimeout(ok));
        expect(fetch.mock.calls[0]![0]).toBe('/api/library/uses/9');
        expect(fetch.mock.calls[0]![1]).toMatchObject({ method: 'PUT', keepalive: true });
    });
});
