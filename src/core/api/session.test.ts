import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AstroCookies } from 'astro';
import {
    clearSession,
    isDropped,
    isSignedOut,
    loginUrl,
    markSaved,
    refreshOnce,
    resetRefreshCache,
    safeRedirectPath,
    saveSession,
    startSession,
} from './session';
import { decodeProfile } from './account-types';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));

const tokens = { accessToken: 'a', refreshToken: 'r', expiresIn: 900 };
const ok = { kind: 'ok' as const, data: tokens };

function jar(incoming: Record<string, string> = {}) {
    const set = new Map<string, { value: string; opts: Record<string, unknown> }>();
    const deleted: string[] = [];
    const cookies = {
        get: (name: string) => (name in incoming ? { value: incoming[name] } : undefined),
        set: (name: string, value: string, opts: Record<string, unknown>) =>
            void set.set(name, { value, opts }),
        delete: (name: string) => void deleted.push(name),
    } as unknown as AstroCookies;
    return { cookies, set, deleted };
}

beforeEach(resetRefreshCache);

describe('saveSession', () => {
    it('saveSession sets Lax HttpOnly cookies with a 30-day refresh', () => {
        const { cookies, set } = jar();
        saveSession(cookies, true, tokens, { handle: 'anh', displayName: 'Ánh' });
        for (const name of ['merix_at', 'merix_rt', 'merix_me']) {
            expect(set.get(name)?.opts, name).toMatchObject({
                httpOnly: true,
                secure: true,
                sameSite: 'lax',
                path: '/',
            });
        }
        expect(set.get('merix_at')?.opts.maxAge).toBe(870);
        expect(set.get('merix_rt')?.opts.maxAge).toBe(30 * 24 * 3600);
        expect(set.get('merix_me')?.opts.maxAge).toBe(30 * 24 * 3600);
        expect(decodeProfile(set.get('merix_me')?.value)?.displayName).toBe('Ánh');
    });

    it('không có profile thì không đụng merix_me', () => {
        const { cookies, set } = jar();
        saveSession(cookies, false, tokens);
        expect([...set.keys()]).toEqual(['merix_at', 'merix_rt']);
    });

    it('clearSession xoá cả ba', () => {
        const { cookies, deleted } = jar();
        clearSession(cookies);
        expect(deleted).toEqual(['merix_at', 'merix_rt', 'merix_me']);
    });
});

describe('startSession', () => {
    it.each([
        [200, ['merix_at', 'merix_rt', 'merix_me']],
        [503, ['merix_at', 'merix_rt']],
    ])('getMe trả %i', async (status, names) => {
        const me = { handle: 'anh', displayName: 'Ánh' };
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response(JSON.stringify(me), { status })),
        );
        const { cookies, set, deleted } = jar();
        await startSession(cookies, false, tokens, '203.0.113.7');
        expect([...set.keys()]).toEqual(names);
        expect(deleted).toContain('merix_me');
        vi.unstubAllGlobals();
    });

    it('phiên bị thay được bỏ và thu hồi, không làm chậm việc đăng nhập', async () => {
        const old = '1'.repeat(64);
        const calls: [string, unknown][] = [];
        vi.stubGlobal(
            'fetch',
            vi.fn((url: string, req?: RequestInit) => {
                calls.push([url, req?.body]);
                // Backend không bao giờ trả lời lệnh thu hồi: đăng nhập vẫn phải xong.
                if (url.endsWith('/logout')) return new Promise<Response>(() => {});
                return Promise.resolve(new Response('{}'));
            }),
        );
        const { cookies } = jar({ merix_rt: old });
        await startSession(cookies, false, tokens, '203.0.113.7');
        expect(isDropped(old)).toBe(true);
        // Không đánh dấu đăng xuất: request đang chờ không được xoá cookie của phiên mới.
        expect(isSignedOut(old)).toBe(false);
        expect(calls).toContainEqual([
            'http://backend.test/api/v1/auth/logout',
            JSON.stringify({ refreshToken: old }),
        ]);
        vi.unstubAllGlobals();
    });
});

describe('refreshOnce', () => {
    it('parallel refreshes share one backend call', async () => {
        const call = vi.fn(async () => ok);
        const all = await Promise.all([1, 2, 3].map(() => refreshOnce('rt', call)));
        expect(call).toHaveBeenCalledTimes(1);
        expect(all).toEqual([ok, ok, ok]);
    });

    it('a late request with the old refresh token gets the same new cookies', async () => {
        const call = vi.fn(async () => ok);
        let time = 1000;
        const now = () => time;
        await refreshOnce('rt', call, now);
        // Trình duyệt đã trình token mới (`tokens.refreshToken`): bằng chứng là nó đã lưu.
        markSaved('r', now);
        time += 5000;
        expect(await refreshOnce('rt', call, now)).toBe(ok);
        expect(call).toHaveBeenCalledTimes(1);
        time += 26000;
        await refreshOnce('rt', call, now);
        expect(call).toHaveBeenCalledTimes(2);
    });

    it('cặp chưa response nào lưu được giữ 10 phút', async () => {
        const call = vi.fn(async () => ok);
        let time = 1000;
        const now = () => time;
        await refreshOnce('rt', call, now);
        time += 9 * 60_000;
        await refreshOnce('rt', call, now);
        expect(call).toHaveBeenCalledTimes(1);
        time += 61_000;
        await refreshOnce('rt', call, now);
        expect(call).toHaveBeenCalledTimes(2);
    });

    it.each([0, 429, 503])('lỗi %i không được giữ lại', async (status) => {
        const error = { kind: 'error' as const, status, code: 'X', message: '' };
        const call = vi.fn(async () => error);
        await refreshOnce('rt', call);
        await refreshOnce('rt', call);
        expect(call).toHaveBeenCalledTimes(2);
    });

    it('lỗi 401 được giữ lại', async () => {
        const call = vi.fn(async () => ({
            kind: 'error' as const,
            status: 401,
            code: 'UNAUTHORIZED',
            message: '',
        }));
        await refreshOnce('rt', call);
        await refreshOnce('rt', call);
        expect(call).toHaveBeenCalledTimes(1);
    });
});

describe('đường dẫn', () => {
    it('loginUrl points to the account sign-in page', () => {
        expect(loginUrl(new URL('http://x/admin?tab=1'))).toBe(
            '/account/sign-in?next=%2Fadmin%3Ftab%3D1',
        );
        expect(loginUrl(new URL('http://x/en/account'), 'en')).toBe(
            '/en/account/sign-in?next=%2Fen%2Faccount',
        );
        // Trang sau rewrite không còn tiền tố, locale vẫn giữ.
        expect(loginUrl(new URL('http://x/admin'), 'en')).toBe(
            '/en/account/sign-in?next=%2Fen%2Fadmin',
        );
    });

    it('safeRedirectPath mặc định về /account và chặn tab', () => {
        expect(safeRedirectPath(null)).toBe('/account');
        expect(safeRedirectPath('/\t/site-gia/')).toBe('/account');
        // Header `Location` chỉ nhận ASCII; phần ASCII giữ nguyên, kể cả `%` đã mã hoá.
        expect(safeRedirectPath('/ế')).toBe('/%E1%BA%BF');
        expect(safeRedirectPath('/.//a?q=%2F+b&t=😀')).toBe('/.//a?q=%2F+b&t=%F0%9F%98%80');
    });
});
