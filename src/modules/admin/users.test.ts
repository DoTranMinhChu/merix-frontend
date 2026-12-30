/** Render thật `/admin/users` với backend giả. */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));

import Users from '../../pages/admin/users.astro';

afterEach(() => vi.unstubAllGlobals());

it('a locked account offers to leave the unlock to administrators', async () => {
    const node = { role: 'user', emailVerifiedAt: null, createdAt: '2026-12-01T02:00:00Z' };
    const edges = [
        { appUserId: 1, email: 'toi@b.test', isActive: false },
        { appUserId: 2, email: 'binh@b.test', isActive: false },
        { appUserId: 3, email: 'lan@b.test', isActive: true },
    ].map((user) => ({ cursor: '', node: { ...node, ...user } }));
    const sent: unknown[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            if (init.method !== 'PATCH')
                return Response.json({ edges, pageInfo: { hasNextPage: false } });
            sent.push([new URL(url).pathname, JSON.parse(String(init.body))]);
            return new Response(null, { status: 204 });
        }),
    );
    const request = new Request('http://localhost/admin/users', {
        method: 'POST',
        headers: { cookie: 'merix_at=token', origin: 'http://localhost' },
        body: new URLSearchParams({ action: 'takeover', userId: '2', email: 'binh@b.test' }),
    });
    Reflect.set(request, Symbol.for('astro.clientAddress'), '203.0.113.7');
    const container = await AstroContainer.create();
    const res = await container.renderToResponse(Users, {
        request,
        locals: {
            locale: 'vi',
            user: { id: 1, email: 'toi@b.test', roles: ['admin'] },
            profile: null,
            csrfToken: 'csrf',
        } as unknown as App.Locals,
    });
    const html = await res.text();
    expect(sent).toEqual([['/api/v1/admin/user-locks/2', { locked: true }]]);
    expect(/<p[^>]*role="status"[^>]*autofocus[^>]*>([^<]+)/.exec(html)?.[1]?.trim()).toBe(
        'Từ giờ chỉ quản trị viên mở khoá được binh@b.test.',
    );
    // Chỉ tài khoản đang bị khoá của người khác.
    expect([...html.matchAll(/value="takeover"/g)]).toHaveLength(1);
    expect(html).toContain('aria-label="Giữ khoá, chỉ quản trị viên mở: binh@b.test"');
});
