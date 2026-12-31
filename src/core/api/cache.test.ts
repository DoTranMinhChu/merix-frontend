import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));
import { cachedApiGet, clearApiCache } from './cache';

let calls: string[];
let fail: boolean;

beforeEach(() => {
    calls = [];
    fail = false;
    clearApiCache();
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) => {
            calls.push(url);
            return fail
                ? new Response(JSON.stringify({ code: 'X' }), { status: 500 })
                : new Response(JSON.stringify({ n: calls.length }), { status: 200 });
        }),
    );
});
afterEach(() => vi.unstubAllGlobals());

describe('cachedApiGet', () => {
    it('returns the cached value within the TTL', async () => {
        const a = await cachedApiGet('/p', { timeoutMs: 100 });
        const b = await cachedApiGet('/p', { timeoutMs: 100 });
        expect(calls).toHaveLength(1);
        expect(b).toEqual(a);
    });

    it('does not cache an error', async () => {
        fail = true;
        const a = await cachedApiGet('/p', { timeoutMs: 100 });
        expect(a.kind).toBe('error');
        fail = false;
        const b = await cachedApiGet('/p', { timeoutMs: 100 });
        expect(b.kind).toBe('ok');
        expect(calls).toHaveLength(2);
    });

    it('an unreadable 2xx is an error and is asked again', async () => {
        vi.stubGlobal('fetch', async () => new Response('<html>maintenance</html>'));
        expect((await cachedApiGet('/p', { timeoutMs: 100 })).kind).toBe('error');
        vi.stubGlobal('fetch', async () => Response.json({ n: 1 }));
        expect((await cachedApiGet('/p', { timeoutMs: 100 })).kind).toBe('ok');
    });

    it('evicts the oldest entry when full', async () => {
        for (let i = 0; i < 500; i++) await cachedApiGet(`/p${i}`, { timeoutMs: 100 });
        await cachedApiGet('/p0', { timeoutMs: 100 }); // still cached
        expect(calls).toHaveLength(500);
        await cachedApiGet('/new', { timeoutMs: 100 }); // 501st: evicts /p0 only
        await cachedApiGet('/p1', { timeoutMs: 100 }); // still cached
        expect(calls).toHaveLength(501);
        await cachedApiGet('/p0', { timeoutMs: 100 }); // refetched
        expect(calls).toHaveLength(502);
    });

    it('visitor queries never evict the entries of the pages', async () => {
        await cachedApiGet('/page', { timeoutMs: 100 });
        for (let i = 0; i <= 500; i++)
            await cachedApiGet(`/search${i}`, { timeoutMs: 100, fromVisitor: true });
        await cachedApiGet('/page', { timeoutMs: 100 });
        expect(calls.filter((url) => url.endsWith('/page'))).toHaveLength(1);
        // Kho của khách vẫn có trần của nó.
        await cachedApiGet('/search0', { timeoutMs: 100, fromVisitor: true });
        expect(calls.filter((url) => url.endsWith('/search0'))).toHaveLength(2);
    });

    describe('while the backend fails', () => {
        beforeEach(() => vi.useFakeTimers());
        afterEach(() => vi.useRealTimers());
        const get = (ms: number) => {
            vi.advanceTimersByTime(ms);
            return cachedApiGet('/p', { timeoutMs: 100 });
        };
        const answer = (status: number) =>
            vi.stubGlobal('fetch', async (url: string) => {
                calls.push(url);
                if (status === 0) throw new TypeError('down');
                return Response.json({ n: calls.length }, { status });
            });

        it.each([0, 429, 500, 503])('%i: the expired entry is returned', async (status) => {
            const good = await get(0);
            answer(status);
            expect(await get(61_000)).toBe(good);
            expect(calls).toHaveLength(2);
            // Mười giây đầu không hỏi lại, sau đó hỏi lại.
            expect(await get(9_000)).toBe(good);
            expect(calls).toHaveLength(2);
            answer(200);
            expect(await get(2_000)).toEqual({ kind: 'ok', data: { n: 3 } });
        });

        it('an entry older than six hours is not', async () => {
            await get(0);
            answer(503);
            expect((await get(6 * 3_600_000)).kind).toBe('error');
        });

        it('an answer about the path itself is passed on', async () => {
            await get(0);
            answer(404);
            expect(await get(61_000)).toMatchObject({ kind: 'error', status: 404 });
        });
    });

    it('concurrent misses share one backend call', async () => {
        const [a, b, c] = await Promise.all([
            cachedApiGet('/p', { timeoutMs: 100 }),
            cachedApiGet('/p', { timeoutMs: 100 }),
            cachedApiGet('/p', { timeoutMs: 100 }),
        ]);
        expect(calls).toHaveLength(1);
        expect(b).toEqual(a);
        expect(c).toEqual(a);
    });

    it('does not keep a failed in-flight call', async () => {
        fail = true;
        await cachedApiGet('/p', { timeoutMs: 100 });
        fail = false;
        expect((await cachedApiGet('/p', { timeoutMs: 100 })).kind).toBe('ok');
        expect(calls).toHaveLength(2);
    });
});
