/** Lưu hồ sơ ở `/account`, trang render thật với backend giả. */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));

import AccountPage from '../../pages/account/index.astro';
import { decodeProfile, encodeProfile, type Account } from '@core/api/account';

const saved: Account = {
    id: 7,
    email: 'lan@x.vn',
    handle: 'lan',
    displayName: 'Lan',
    bio: 'Old bio',
    role: 'user',
    createdAt: '2026-12-01T00:00:00Z',
};

let patches: unknown[];
function stub(reply: (patch: object) => Response) {
    patches = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (_url: string, init: RequestInit) => {
            if (init.method !== 'PATCH') return Response.json(saved);
            const patch = JSON.parse(String(init.body)) as object;
            patches.push(patch);
            return reply(patch);
        }),
    );
}
afterEach(() => vi.unstubAllGlobals());

async function open(fields?: Record<string, string>) {
    const container = await AstroContainer.create();
    const request = new Request('http://localhost/account', {
        method: fields ? 'POST' : 'GET',
        headers: { cookie: 'merix_at=jwt', origin: 'http://localhost' },
        ...(fields && { body: new URLSearchParams({ action: 'profile', ...fields }) }),
    });
    Reflect.set(request, Symbol.for('astro.clientAddress'), '203.0.113.7');
    const res = await container.renderToResponse(AccountPage, {
        request,
        locals: {
            locale: 'vi',
            user: { id: 7, email: 'lan@x.vn', roles: ['user'] },
            profile: null,
        },
    });
    const html = await res.text();
    const box = /<textarea[^>]*name="bio"[^>]*>([\s\S]*?)<\/textarea>/.exec(html);
    return { html, box: box?.[0] ?? '', bio: box?.[1] };
}

describe('the bio on /account', () => {
    it('shows the saved bio, its limit and the public page', async () => {
        stub(() => Response.json(saved));
        const { html, box, bio } = await open();
        expect(bio).toBe('Old bio');
        expect(box).toContain('maxlength="300"');
        expect(box).toContain('aria-describedby="bio-hint"');
        expect(box).not.toContain('required');
        expect(html).toContain('href="/u/lan"');
    });

    it('saving the profile sends the bio and keeps what was typed on an error', async () => {
        const typed = { handle: 'lan', displayName: 'Lan', bio: ' one\r\ntwo </textarea><b> ' };
        stub((patch) => Response.json({ ...saved, ...patch }));
        await open(typed);
        // Trình duyệt gửi mỗi chỗ xuống dòng thành hai ký tự, còn giới hạn 300 đếm một.
        expect(patches).toEqual([
            { handle: 'lan', displayName: 'Lan', bio: 'one\ntwo </textarea><b>' },
        ]);

        stub(() => Response.json({ code: 'BIO_INVALID', message: 'secret' }, { status: 400 }));
        const { html, box, bio } = await open({ ...typed, displayName: 'New name' });
        expect(bio).toBe('one\ntwo &lt;/textarea&gt;&lt;b&gt;');
        expect(html).toContain('value="New name"');
        expect(html).toContain('Tiểu sử dài tối đa 300 ký tự');
        expect(html).not.toContain('secret');
        expect(box).toContain('aria-invalid="true"');
        expect(box).toContain('aria-describedby="form-error bio-hint"');
    });

    it('an empty bio is sent, so it can be cleared', async () => {
        stub((patch) => Response.json({ ...saved, ...patch }));
        await open({ handle: 'lan', displayName: 'Lan', bio: '' });
        expect(patches).toEqual([{ handle: 'lan', displayName: 'Lan', bio: '' }]);
    });

    it('an error of another field is still explained, and the bio stays', async () => {
        stub(() => Response.json({ code: 'HANDLE_TAKEN' }, { status: 409 }));
        const { html, box, bio } = await open({ handle: 'minh', displayName: 'Lan', bio: 'new' });
        expect(bio).toBe('new');
        expect(html).toContain('value="minh"');
        expect(html).toContain('id="form-error"');
        expect(box).not.toContain('aria-invalid');
        // Liên kết vẫn là tên đang có, không phải tên vừa bị từ chối.
        expect(html).toContain('href="/u/lan"');
    });

    it('the profile cookie does not carry the bio', () => {
        expect(decodeProfile(encodeProfile(saved))).toEqual({ handle: 'lan', displayName: 'Lan' });
        expect(Buffer.from(encodeProfile(saved), 'base64url').toString()).not.toContain('bio');
    });
});
