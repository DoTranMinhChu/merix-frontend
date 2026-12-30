/**
 * Mọi lời gọi admin mang IP trình duyệt làm `X-Forwarded-For`: thiếu nó thì backend đếm rate limit
 * theo IP của SSR, và một người thử mật khẩu là khoá trang admin của mọi người.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));
import { adminGet, adminPatch, adminPost } from './admin';
import { signIn } from './account';
import { request } from './client';

let headers: Headers[];

beforeEach(() => {
    headers = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (_url: string, init?: RequestInit) => {
            headers.push(new Headers(init?.headers));
            return new Response(JSON.stringify({}), { status: 200 });
        }),
    );
});
afterEach(() => vi.unstubAllGlobals());

describe('admin calls forward the browser IP', () => {
    const caller = { token: 't', clientIp: '203.0.113.7' };

    it.each([
        ['adminGet', () => adminGet('/p', caller)],
        ['adminPost', () => adminPost('/p', caller, {})],
        ['adminPatch', () => adminPatch('/p', caller, {})],
        ['signIn', () => signIn('a@b.test', 'pw', '203.0.113.7')],
    ])('%s sends X-Forwarded-For', async (_name, call) => {
        await call();
        expect(headers).toHaveLength(1);
        expect(headers[0].get('X-Forwarded-For')).toBe('203.0.113.7');
    });

    it('adminGet still sends the bearer token', async () => {
        await adminGet('/p', caller);
        expect(headers[0].get('Authorization')).toBe('Bearer t');
    });

    it('ADMIN_REQUIRED reads as FORBIDDEN, the code that has a sentence', async () => {
        const refused = () =>
            Response.json({ code: 'ADMIN_REQUIRED', message: 'x' }, { status: 403 });
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => refused()),
        );
        for (const call of [
            adminGet('/p', caller),
            adminPost('/p', caller, {}),
            adminPatch('/p', caller, {}),
        ])
            expect(await call).toMatchObject({ kind: 'error', status: 403, code: 'FORBIDDEN' });
    });
});

it('204 thành ok với data null, và rawBody được gửi nguyên chuỗi', async () => {
    const fetchSpy = vi.fn(
        async (_url: string, _init?: RequestInit) => new Response(null, { status: 204 }),
    );
    vi.stubGlobal('fetch', fetchSpy);
    const res = await request('/p', { method: 'PUT', rawBody: '{ "a":1 }' });
    expect(res).toEqual({ kind: 'ok', data: null });
    expect(fetchSpy.mock.calls[0][1]?.body).toBe('{ "a":1 }');
    expect(new Headers(fetchSpy.mock.calls[0][1]?.headers).get('Content-Type')).toBe(
        'application/json',
    );
});
