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

/** Các giá trị ẩn mà form mang theo khi được mở lúc hồ sơ còn là `saved`. */
const was = { 'was.handle': 'lan', 'was.displayName': 'Lan', 'was.bio': 'Old bio' };

let patches: unknown[];
function stub(
    reply: (patch: object) => Response | Promise<Response>,
    read: () => Response | Promise<Response> = () => Response.json(saved),
) {
    patches = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            if (init.method !== 'PATCH' && !url.endsWith('/password')) return read();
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
            theme: 'dark',
            locale: 'vi',
            user: { id: 7, email: 'lan@x.vn', roles: ['user'] },
            profile: null,
        },
    });
    const html = await res.text();
    const box = /<textarea[^>]*name="bio"[^>]*>([\s\S]*?)<\/textarea>/.exec(html);
    const hidden = Object.fromEntries(
        [...html.matchAll(/<input[^>]*name="(was\.\w+)"[^>]*value="([^"]*)"/g)].map((m) => [
            m[1]!,
            m[2]!,
        ]),
    );
    return { html, box: box?.[0] ?? '', bio: box?.[1], hidden };
}

it('staff find the way to their own area', async () => {
    const link = async (role: Account['role']) => {
        stub(
            () => Response.json(saved),
            () => Response.json({ ...saved, role }),
        );
        return /href="(\/admin[^"]*)"/.exec((await open()).html)?.[1];
    };
    expect(await link('user')).toBeUndefined();
    expect(await link('moderator')).toBe('/admin/moderation');
    expect(await link('admin')).toBe('/admin');
});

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
        await open({ ...was, ...typed });
        // Trình duyệt gửi mỗi chỗ xuống dòng thành hai ký tự, còn giới hạn 300 đếm một.
        expect(patches).toEqual([{ bio: 'one\ntwo </textarea><b>' }]);

        stub(() => Response.json({ code: 'BIO_INVALID', message: 'secret' }, { status: 400 }));
        const { html, box, bio } = await open({ ...was, ...typed, displayName: 'New name' });
        expect(bio).toBe('one\ntwo &lt;/textarea&gt;&lt;b&gt;');
        expect(html).toContain('value="New name"');
        expect(html).toContain('Tiểu sử dài tối đa 300 ký tự');
        expect(html).not.toContain('secret');
        expect(box).toContain('aria-invalid="true"');
        expect(box).toContain('aria-describedby="form-error bio-hint"');
    });

    it('an empty bio is sent, so it can be cleared', async () => {
        stub((patch) => Response.json({ ...saved, ...patch }));
        await open({ ...was, handle: 'lan', displayName: 'Lan', bio: '' });
        expect(patches).toEqual([{ bio: '' }]);
    });

    it('only what the person changed is sent, so an old tab brings nothing back', async () => {
        const elsewhere = { ...saved, handle: 'lan_moi', bio: 'Newer\nbio' };
        const oldTab = { handle: 'lan', displayName: 'New name', bio: 'Old bio' };
        const refuse = () => Response.json({ code: 'DISPLAY_NAME_INVALID' }, { status: 400 });
        stub(refuse, () => Response.json(elsewhere));
        const refused = await open({ ...was, ...oldTab });
        expect(patches).toEqual([{ displayName: 'New name' }]);
        // Gửi lại từ trang báo lỗi cũng vậy: mốc so sánh vẫn là lúc mở tab.
        expect(refused.hidden).toEqual(was);

        stub(refuse, () => Response.json(elsewhere));
        const { hidden, bio } = await open();
        expect(bio).toBe('Newer\nbio');
        expect(hidden).toEqual({
            'was.handle': 'lan_moi',
            'was.displayName': 'Lan',
            'was.bio': 'Newer\nbio',
        });
        await open({
            ...hidden,
            handle: 'LAN_MOI',
            displayName: 'Lan',
            bio: 'Newer\r\nbio',
            'was.bio': 'Newer\r\nbio',
        });
        expect(patches).toEqual([{}]);
    });

    it('a backend that has no bio yet still saves the name', async () => {
        const before = { ...saved, bio: undefined };
        stub(
            () => Response.json(before),
            () => Response.json(before),
        );
        const { hidden, bio } = await open();
        expect(bio).toBe('');
        await open({ ...hidden, handle: 'lan', displayName: 'New name', bio: '' });
        expect(patches).toEqual([{ displayName: 'New name' }]);
    });

    it.each([
        ['unreachable', () => Promise.reject(new TypeError('down')), 'Không kết nối được'],
        [
            '429',
            () => Response.json({ code: 'RATE_LIMITED' }, { status: 429 }),
            'Bạn thử quá nhiều lần',
        ],
    ])(
        'save and read both fail (%s): the typed text and one error stay',
        async (_n, fail, text) => {
            stub(fail, fail);
            const typed = { handle: 'minh', displayName: 'New name', bio: 'Long\nnew bio' };
            const { html, bio, hidden } = await open({ ...was, ...typed });
            expect(bio).toBe('Long\nnew bio');
            expect(html).toContain('value="minh"');
            expect(html).toContain('value="New name"');
            expect(hidden).toEqual(was);
            expect(html).toMatch(/id="form-error"/);
            expect(html.split(text)).toHaveLength(2);
            // Không đọc được tài khoản thì không đoán địa chỉ thư hay trang công khai.
            expect(html).not.toMatch(/name="email"|href="\/u\//);
        },
    );

    it('the save has its own error when the read fails in another way', async () => {
        stub(
            () => Response.json({ code: 'BIO_INVALID' }, { status: 400 }),
            () => Promise.reject(new TypeError('down')),
        );
        const { html, box, bio } = await open({
            ...was,
            handle: 'lan',
            displayName: 'Lan',
            bio: 'x',
        });
        expect(bio).toBe('x');
        expect(html).toContain('Tiểu sử dài tối đa 300 ký tự');
        expect(html).not.toContain('Không kết nối được');
        expect(box).toContain('aria-invalid="true"');
    });

    it.each([
        [
            'PASSWORD_WRONG',
            400,
            'mat khau moi 1',
            'Mật khẩu hiện tại không đúng.',
            'currentPassword',
        ],
        ['CONFLICT', 409, 'mat khau moi 1', 'Mật khẩu vừa được đổi ở nơi khác.', ''],
        ['mismatch', 0, 'khac', 'Hai mật khẩu không khớp.', 'confirm'],
    ])(
        'a refused password change says why when the account cannot be read: %s',
        async (code, status, confirm, text, field) => {
            stub(
                () => Response.json({ code }, { status }),
                () => Promise.reject(new TypeError('down')),
            );
            const { html, box } = await open({
                action: 'password',
                currentPassword: 'cu',
                password: 'mat khau moi 1',
                confirm,
            });
            expect(html).toContain(text);
            expect(html).not.toContain('Không kết nối được');
            expect(html).toContain('name="currentPassword"');
            if (field)
                expect(html).toMatch(new RegExp(`<input[^>]*id="${field}"[^>]*aria-invalid`));
            expect(box).toBe('');
        },
    );

    it('a display name the backend refuses is marked at its field, with the rule', async () => {
        stub(() => Response.json({ code: 'DISPLAY_NAME_INVALID' }, { status: 400 }));
        const { html } = await open({ ...was, handle: 'lan', displayName: 'Lan t.me/x', bio: '' });
        expect(html).toMatch(/<input[^>]*id="displayName"[^>]*aria-invalid="true"/);
        expect(html).toContain('trang bị chặn');
    });

    it('the answer is next to the pressed button and takes the focus', async () => {
        stub(() => Response.json(saved));
        const { html } = await open({ ...was, handle: 'lan', displayName: 'Lan', bio: '' });
        const answer = /<p[^>]*role="status"[^>]*autofocus[^>]*>\s*Đã lưu\./.exec(html);
        expect(answer).not.toBeNull();
        expect(answer!.index).toBeLessThan(html.indexOf('id="password-title"'));
        expect(answer!.index).toBeGreaterThan(html.indexOf('id="profile-title"'));
    });

    it.each([
        ['profile', { ...was, handle: 'lan', displayName: 'Lan', bio: '' }, 'Đã lưu.'],
        [
            'password',
            { currentPassword: 'cu', password: 'mat khau moi 1', confirm: 'mat khau moi 1' },
            'Đã đổi mật khẩu.',
        ],
    ])(
        'a done %s change is said even when the read after it fails',
        async (action, fields, text) => {
            stub(
                () =>
                    Response.json({
                        accessToken: 'new',
                        refreshToken: 'r',
                        expiresIn: 900,
                        ...saved,
                    }),
                () => Promise.reject(new TypeError('down')),
            );
            const { html } = await open({ action, ...fields });
            expect(html).toMatch(new RegExp(`<p[^>]*role="status"[^>]*autofocus[^>]*>\\s*${text}`));
            expect(html).toContain('Không kết nối được');
        },
    );

    it('the forms send to the page itself, without the section of the address', async () => {
        stub(() => Response.json(saved));
        const { html } = await open();
        expect(html.match(/<form[^>]*action="\/account"/g)).toHaveLength(2);
    });

    it('without a save, an account that cannot be read shows no form', async () => {
        const down = () => Promise.reject(new TypeError('down'));
        stub(down, down);
        const { html, bio } = await open();
        expect(bio).toBeUndefined();
        expect(html).toContain('Không kết nối được');
    });

    it('an error of another field is still explained, and the bio stays', async () => {
        stub(() => Response.json({ code: 'HANDLE_TAKEN' }, { status: 409 }));
        const { html, box, bio } = await open({
            ...was,
            handle: 'minh',
            displayName: 'Lan',
            bio: 'new',
        });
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
