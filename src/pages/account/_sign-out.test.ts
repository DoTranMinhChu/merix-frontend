import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GET, POST } from './sign-out';
import { refreshOnce, resetRefreshCache } from '@core/api/session';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));

const ORIGIN = 'http://localhost:4321';
const RT = 'a'.repeat(64);
const NEXT = 'b'.repeat(64);

function ctx(origin = ORIGIN) {
    const deleted: string[] = [];
    const url = new URL('/account/sign-out', ORIGIN);
    return {
        deleted,
        url,
        request: new Request(url, { method: 'POST', headers: { origin } }),
        locals: { locale: 'en' },
        clientAddress: '203.0.113.7',
        cookies: {
            get: (name: string) => (name === 'merix_rt' ? { value: NEXT } : undefined),
            delete: (name: string) => void deleted.push(name),
        },
    };
}

const post = (c: ReturnType<typeof ctx>) => POST(c as never) as Promise<Response>;
const fetchSpy = vi.fn(async () => new Response(null, { status: 204 }));

beforeEach(() => {
    resetRefreshCache();
    fetchSpy.mockClear();
    vi.stubGlobal('fetch', fetchSpy);
});
afterEach(() => vi.unstubAllGlobals());

describe('POST /account/sign-out', () => {
    it('thu hồi phiên, xoá cookie và về trang chủ', async () => {
        const c = ctx();
        const res = await post(c);
        expect(res.status).toBe(303);
        expect(res.headers.get('location')).toBe('/en/');
        expect(fetchSpy).toHaveBeenCalledTimes(1);
        expect(c.deleted).toEqual(['merix_at', 'merix_rt', 'merix_me']);
    });

    it('khác nguồn thì 403, không đụng gì', async () => {
        const c = ctx('https://site-gia.example');
        expect((await post(c)).status).toBe(403);
        expect(fetchSpy).not.toHaveBeenCalled();
        expect(c.deleted).toEqual([]);
    });

    it('backend sập vẫn đăng xuất', async () => {
        fetchSpy.mockRejectedValueOnce(new TypeError('down'));
        const c = ctx();
        expect((await post(c)).status).toBe(303);
        expect(c.deleted).toContain('merix_rt');
    });

    it('backend không bao giờ trả lời thì sau 3 giây vẫn đăng xuất', async () => {
        vi.useFakeTimers();
        try {
            vi.stubGlobal(
                'fetch',
                (_url: string, { signal }: RequestInit) =>
                    new Promise((_ok, fail) =>
                        signal!.addEventListener('abort', () => fail(signal!.reason)),
                    ),
            );
            const c = ctx();
            const done = post(c);
            await vi.advanceTimersByTimeAsync(3000);
            expect((await done).status).toBe(303);
            expect(c.deleted).toEqual(['merix_at', 'merix_rt', 'merix_me']);
        } finally {
            vi.useRealTimers();
        }
    });

    it('bỏ cặp token đang nhớ, để request song song không đặt lại cookie', async () => {
        const call = vi.fn(async () => ({
            kind: 'ok' as const,
            data: { accessToken: 'x', refreshToken: NEXT, expiresIn: 900 },
        }));
        await refreshOnce(RT, call);
        await post(ctx());
        await refreshOnce(RT, call);
        expect(call).toHaveBeenCalledTimes(2);
    });

    it('GET trả 405', async () => {
        expect(((await GET({} as never)) as Response).status).toBe(405);
    });
});
