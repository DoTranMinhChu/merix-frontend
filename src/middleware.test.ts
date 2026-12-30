/**
 * Middleware: CSRF double-submit cho POST dưới `/admin`.
 *
 * Gọi thẳng `onRequest` với một context giả, nên test này đi qua đúng đường mà request thật đi.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { localeRewriteTarget, onRequest } from './middleware';
import { CSRF_COOKIE, CSRF_FIELD, csrfMatches, newCsrfToken } from '@core/api/csrf';
import { dropRefresh, forgetRefresh, resetRefreshCache } from '@core/api/session';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));

const ORIGIN = 'http://localhost:4321';

const jwt = (roles: string[], ttl = 900) =>
    `x.${Buffer.from(
        JSON.stringify({
            sub: '7',
            email: 'a@b.test',
            roles,
            exp: Math.floor(Date.now() / 1000) + ttl,
        }),
    ).toString('base64url')}.y`;

interface Ctx {
    url: URL;
    request: Request;
    locals: Record<string, unknown>;
    cookies: {
        get(name: string): { value: string } | undefined;
        set(name: string, value: string, opts: Record<string, unknown>): void;
        delete(name: string): void;
        /** Như `AstroCookies.headers()`: các `Set-Cookie` mà response sẽ mang. */
        headers(): Iterable<string>;
    };
    sent: { name: string; value: string; opts: Record<string, unknown> }[];
    deleted: string[];
    clientAddress: string;
}

function ctx(
    path: string,
    init: {
        method?: string;
        body?: string;
        cookie?: string;
        headers?: Record<string, string>;
        /** Cookie phiên; mặc định là một admin đang đăng nhập. */
        jar?: Record<string, string>;
    } = {},
): Ctx {
    const sent: Ctx['sent'] = [];
    const deleted: string[] = [];
    const jar = new Map(Object.entries(init.jar ?? { merix_at: jwt(['admin']) }));
    if (init.cookie !== undefined) jar.set(CSRF_COOKIE, init.cookie);
    const headers = new Headers({ origin: ORIGIN, ...init.headers });
    if (init.body !== undefined) headers.set('content-type', 'application/x-www-form-urlencoded');
    return {
        // Nối chuỗi: `new URL('//a', ORIGIN)` sẽ coi `a` là host.
        url: new URL(ORIGIN + path),
        request: new Request(new URL(ORIGIN + path), {
            method: init.method ?? 'GET',
            headers,
            body: init.body,
        }),
        locals: {},
        cookies: {
            get: (name) => {
                const value = jar.get(name);
                return value === undefined ? undefined : { value };
            },
            set: (name, value, opts) => {
                jar.set(name, value);
                sent.push({ name, value, opts });
            },
            delete: (name) => {
                jar.delete(name);
                deleted.push(name);
            },
            *headers() {
                for (const { name } of sent) yield `${name}=x`;
                for (const name of deleted) yield `${name}=deleted`;
            },
        },
        sent,
        deleted,
        clientAddress: '203.0.113.7',
    };
}

/** Tên các cookie mà response gửi về trình duyệt. */
const written = (c: Ctx) => [...c.cookies.headers()].map((h) => h.split('=')[0]);

async function run(c: Ctx) {
    let reached = false;
    const res = await onRequest(c as never, async () => {
        reached = true;
        return new Response('<html></html>', { headers: { 'content-type': 'text/html' } });
    });
    return { res: res as Response, reached };
}

describe('CSRF cho POST dưới /admin', () => {
    it('rejects_admin_post_without_matching_csrf_token', async () => {
        const good = newCsrfToken();
        const other = newCsrfToken();
        const cases: { name: string; body: string; cookie?: string }[] = [
            { name: 'không có cookie', body: `${CSRF_FIELD}=${good}` },
            { name: 'không có trường', body: 'action=ack', cookie: good },
            { name: 'trường rỗng', body: `${CSRF_FIELD}=`, cookie: good },
            { name: 'trường khác cookie', body: `${CSRF_FIELD}=${other}`, cookie: good },
            { name: 'cookie rác khớp trường', body: `${CSRF_FIELD}=abc`, cookie: 'abc' },
        ];
        for (const c of cases) {
            const { res, reached } = await run(
                ctx('/admin', { method: 'POST', body: c.body, cookie: c.cookie }),
            );
            expect(res.status, c.name).toBe(403);
            expect(reached, `${c.name}: handler không được chạy`).toBe(false);
        }
    });

    it('cũng chặn POST tới /account/sign-out và /admin/login', async () => {
        for (const path of ['/account/sign-out', '/admin/login']) {
            const { res } = await run(ctx(path, { method: 'POST', body: 'x=1' }));
            expect(res.status, path).toBe(403);
        }
    });

    it('cho qua POST có token khớp, và trang vẫn đọc được form', async () => {
        const token = newCsrfToken();
        const c = ctx('/admin', {
            method: 'POST',
            body: `${CSRF_FIELD}=${token}&action=ack`,
            cookie: token,
        });
        const { res, reached } = await run(c);
        expect(reached).toBe(true);
        expect(res.status).toBe(200);
        // Middleware đọc trên bản clone: body gốc vẫn còn.
        expect((await c.request.formData()).get('action')).toBe('ack');
    });

    it('không đụng tới POST ngoài /admin', async () => {
        const { reached } = await run(ctx('/api/other', { method: 'POST', body: 'x=1' }));
        expect(reached).toBe(true);
    });

    it('GET /admin cấp cookie không HttpOnly, SameSite=Lax, và đưa token vào locals', async () => {
        const c = ctx('/admin');
        await run(c);
        expect(c.sent).toHaveLength(1);
        const [cookie] = c.sent;
        expect(cookie.name).toBe(CSRF_COOKIE);
        expect(cookie.opts.httpOnly).toBe(false);
        expect(cookie.opts.sameSite).toBe('lax');
        expect(c.locals.csrfToken).toBe(cookie.value);
        expect(cookie.value).toMatch(/^[0-9a-f]{64}$/);
    });

    it('GET giữ token đang có thay vì cấp lại', async () => {
        const token = newCsrfToken();
        const c = ctx('/admin/sources', { cookie: token });
        await run(c);
        expect(c.sent).toHaveLength(0);
        expect(c.locals.csrfToken).toBe(token);
    });
});

describe('CSRF cho mọi phương thức ghi', () => {
    it.each(['PUT', 'PATCH', 'DELETE'])('chặn %s không có token', async (method) => {
        const { res, reached } = await run(ctx('/admin/x', { method, body: 'x=1' }));
        expect(res.status).toBe(403);
        expect(reached).toBe(false);
    });

    it.each(['PUT', 'PATCH', 'DELETE'])('cho qua %s có token khớp', async (method) => {
        const token = newCsrfToken();
        const { reached } = await run(
            ctx('/admin/x', { method, body: `${CSRF_FIELD}=${token}`, cookie: token }),
        );
        expect(reached).toBe(true);
    });

    it.each(['HEAD', 'OPTIONS'])('không kiểm %s', async (method) => {
        const { reached } = await run(ctx('/admin/x', { method }));
        expect(reached).toBe(true);
    });

    it('nhận token từ header mà không cần đọc body', async () => {
        const token = newCsrfToken();
        const c = ctx('/admin/x', {
            method: 'DELETE',
            cookie: token,
            headers: { 'x-csrf-token': token },
        });
        const { reached } = await run(c);
        expect(reached).toBe(true);
        expect(c.request.bodyUsed).toBe(false);
    });

    it('header sai bị chặn dù form đúng', async () => {
        const token = newCsrfToken();
        const { res } = await run(
            ctx('/admin/x', {
                method: 'POST',
                body: `${CSRF_FIELD}=${token}`,
                cookie: token,
                headers: { 'x-csrf-token': newCsrfToken() },
            }),
        );
        expect(res.status).toBe(403);
    });

    it('cookie hỏng thì chặn mà không đọc body', async () => {
        const c = ctx('/admin/x', { method: 'POST', body: 'a=1', cookie: 'abc' });
        c.request.clone = () => {
            throw new Error('body bị đọc');
        };
        const { res } = await run(c);
        expect(res.status).toBe(403);
    });
});

describe('cờ secure sau proxy TLS', () => {
    it('X-Forwarded-Proto: https bật secure dù url là http', async () => {
        const c = ctx('/admin', { headers: { 'x-forwarded-proto': 'https' } });
        await run(c);
        expect(c.sent[0].opts.secure).toBe(true);
    });

    it('X-Forwarded-Proto: http tắt secure', async () => {
        const c = ctx('/admin', { headers: { 'x-forwarded-proto': 'http' } });
        await run(c);
        expect(c.sent[0].opts.secure).toBe(false);
    });

    it('không có header thì theo url.protocol', async () => {
        const c = ctx('/admin');
        await run(c);
        expect(c.sent[0].opts.secure).toBe(false);
    });
});

describe('localeRewriteTarget', () => {
    it('localeRewriteTarget maps /en paths and leaves others', () => {
        expect(localeRewriteTarget('/en')).toBe('/');
        expect(localeRewriteTarget('/en/')).toBe('/');
        expect(localeRewriteTarget('/en/asset/VCB')).toBe('/asset/VCB');
        expect(localeRewriteTarget('/')).toBeNull();
        expect(localeRewriteTarget('/asset/VCB')).toBeNull();
        expect(localeRewriteTarget('/english')).toBeNull();
        // Hàm thuần không lọc; `onRequest` mới là chỗ chặn (test dưới).
        expect(localeRewriteTarget('/en//evil.test/admin')).toBe('//evil.test/admin');
    });

    it.each(['GET', 'POST'])('rejects %s to a protocol-relative rewrite target', async (method) => {
        const { res, reached } = await run(ctx('/en//evil.test/admin', { method }));
        expect(res.status).toBe(404);
        expect(res.headers.get('cache-control')).toContain('no-store');
        expect(reached).toBe(false);
    });
});

describe('nền của trang', () => {
    it.each([
        ['light', 'light'],
        ['dark', 'dark'],
        ['Light', 'dark'],
        ['"><script>', 'dark'],
        [undefined, 'dark'],
    ])('cookie %j thì locals.theme là %s', async (cookie, theme) => {
        const c = ctx('/', { jar: cookie === undefined ? {} : { merix_theme: cookie } });
        await run(c);
        expect(c.locals.theme).toBe(theme);
    });
});

describe('/en/admin gets the /admin protections', () => {
    it('rejects a POST without a CSRF token', async () => {
        const { res, reached } = await run(ctx('/en/admin/login', { method: 'POST', body: 'x=1' }));
        expect(res.status).toBe(403);
        expect(reached).toBe(false);
    });

    it('sets no-store on a GET and issues the CSRF cookie', async () => {
        const c = ctx('/en/admin');
        const { res } = await run(c);
        expect(res.headers.get('cache-control')).toContain('no-store');
        expect(c.sent).toHaveLength(1);
    });
});

describe('cách viết đường dẫn: POST không token không bao giờ tới trang', () => {
    const spellings = ['account/sign-in', 'admin/users'].flatMap((page) =>
        ['a', '%61', '%2561', '%25%36%31'].flatMap((a) =>
            ['/', '/en/', '//', '/en//', '/./', '/en/./', '/en/%2e/'].map(
                (prefix) => prefix + page.replace('a', a),
            ),
        ),
    );

    it.each(spellings)('%s', async (path) => {
        const c = ctx(path, { method: 'POST', body: 'x=1' });
        // Như Astro: `context.url` đã giải mã một lần, `request.url` còn nguyên.
        c.url.pathname = decodeURI(c.url.pathname);
        const { res, reached } = await run(c);
        expect(reached).toBe(false);
        expect([403, 404]).toContain(res.status);
    });
});

describe('csrfMatches', () => {
    it('rỗng không khớp rỗng', () => {
        expect(csrfMatches('', '')).toBe(false);
        expect(csrfMatches(undefined, null)).toBe(false);
    });
});

describe('phiên đăng nhập', () => {
    const rt1 = '1'.repeat(64);
    const rt2 = '2'.repeat(64);
    let calls: { url: string; xff: string | null; body: unknown }[];
    let reply: () => Response;
    const fresh = () => ({
        accessToken: jwt(['user']),
        refreshToken: rt2,
        expiresIn: 900,
    });

    beforeEach(() => {
        calls = [];
        resetRefreshCache();
        reply = () => new Response(JSON.stringify(fresh()), { status: 200 });
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string, req?: RequestInit) => {
                calls.push({
                    url,
                    xff: new Headers(req?.headers).get('x-forwarded-for'),
                    body: JSON.parse(String(req?.body ?? 'null')),
                });
                return reply();
            }),
        );
    });
    afterEach(() => vi.unstubAllGlobals());

    const location = (res: Response) => res.headers.get('location');

    it('an expired access cookie with a refresh cookie refreshes once and sets locals.user', async () => {
        const jar = { merix_at: jwt(['user'], 30), merix_rt: rt1 };
        const both = [ctx('/', { jar }), ctx('/', { jar })];
        await Promise.all(both.map(run));
        expect(calls).toEqual([
            {
                url: 'http://backend.test/api/v1/auth/refresh',
                xff: '203.0.113.7',
                body: { refreshToken: rt1 },
            },
        ]);
        for (const c of both) {
            expect(c.locals.user).toEqual({ id: 7, email: 'a@b.test', roles: ['user'] });
            expect(c.cookies.get('merix_rt')?.value).toBe(rt2);
        }
    });

    it('a refused refresh clears every session cookie', async () => {
        reply = () => new Response('{"code":"UNAUTHORIZED"}', { status: 401 });
        const c = ctx('/', { jar: { merix_rt: rt1, merix_me: 'x' } });
        await run(c);
        expect(c.deleted).toEqual(['merix_at', 'merix_rt', 'merix_me']);
        expect(c.locals.user).toBeNull();
    });

    it('a backend outage keeps the cookies and treats the request as signed out', async () => {
        reply = () => {
            throw new TypeError('down');
        };
        const c = ctx('/', { jar: { merix_rt: rt1 } });
        const { reached } = await run(c);
        expect(reached).toBe(true);
        expect(c.deleted).toEqual([]);
        expect(c.locals.user).toBeNull();
        expect(c.locals.sessionUnknown).toBe(true);
    });

    it.each([429, 503])('refresh bị %i: giữ cookie, phiên là chưa rõ', async (status) => {
        reply = () => new Response('{}', { status });
        const c = ctx('/', { jar: { merix_rt: rt1 } });
        const { res } = await run(c);
        expect(c.deleted).toEqual([]);
        expect(c.locals.sessionUnknown).toBe(true);
        // Trang dựng cho một người chưa rõ là ai: không cache nào được giữ.
        expect(res.headers.get('cache-control')).toBe('private, no-store');
    });

    it('chỉ khi không có câu trả lời: khách, phiên bị từ chối và phiên còn tốt đều rõ', async () => {
        const known = async (jar: Record<string, string>) => {
            const c = ctx('/', { jar });
            await run(c);
            return c.locals.sessionUnknown;
        };
        expect(await known({})).toBe(false);
        expect(await known({ merix_rt: 'x' })).toBe(false);
        expect(await known({ merix_at: jwt(['user']), merix_rt: rt1 })).toBe(false);
        expect(await known({ merix_rt: rt1 })).toBe(false);
        reply = () => new Response('{"code":"UNAUTHORIZED"}', { status: 401 });
        expect(await known({ merix_rt: rt2 })).toBe(false);
    });

    it('phiên vừa được thay ở lượt khác là chưa rõ, còn vừa đăng xuất là đã rõ', async () => {
        const replaced = ctx('/api/account/sync', { jar: { merix_rt: rt1 } });
        dropRefresh(rt1);
        await run(replaced);
        expect(replaced.locals.sessionUnknown).toBe(true);
        const out = ctx('/api/account/sync', { jar: { merix_rt: rt2 } });
        forgetRefresh(rt2);
        await run(out);
        expect(out.locals.sessionUnknown).toBe(false);
    });

    it.each(['<html>bảo trì</html>', 'null', '{"accessToken":"a"}', '{"accessToken":'])(
        'refresh trả 200 mà thân là %s: không lỗi 500, và lượt sau hỏi lại',
        async (body) => {
            const good = reply;
            reply = () => new Response(body, { status: 200 });
            for (const path of ['/', '/account/sign-in']) {
                const c = ctx(path, { jar: { merix_rt: rt1 } });
                expect((await run(c)).reached).toBe(true);
                expect(c.locals.sessionUnknown).toBe(true);
                expect(c.deleted).toEqual([]);
            }
            reply = good;
            const c = ctx('/', { jar: { merix_rt: rt1 } });
            await run(c);
            expect(calls).toHaveLength(3);
            expect(c.locals.user).not.toBeNull();
        },
    );

    it('merix_rt sai dạng bị xoá, không gọi backend', async () => {
        const c = ctx('/', { jar: { merix_rt: 'x'.repeat(64) } });
        await run(c);
        expect(calls).toEqual([]);
        expect(c.deleted).toEqual(['merix_rt']);
    });

    it('trang công khai chờ refresh tối đa 3 giây, lượt sau nhận cặp token mới', async () => {
        vi.useFakeTimers();
        try {
            let release = () => {};
            vi.stubGlobal(
                'fetch',
                vi.fn(
                    () =>
                        new Promise<Response>((ok) => {
                            release = () => ok(new Response(JSON.stringify(fresh())));
                        }),
                ),
            );
            const slow = ctx('/', { jar: { merix_rt: rt1 } });
            const first = run(slow);
            await vi.advanceTimersByTimeAsync(3000);
            expect((await first).reached).toBe(true);
            expect(slow.locals.user).toBeNull();
            expect(slow.locals.sessionUnknown).toBe(true);
            expect(slow.deleted).toEqual([]);
            release();
            await vi.advanceTimersByTimeAsync(0);
            const next = ctx('/', { jar: { merix_rt: rt1 } });
            await run(next);
            expect(next.cookies.get('merix_rt')?.value).toBe(rt2);
        } finally {
            vi.useRealTimers();
        }
    });

    it('a moderator reaches only the moderation page', async () => {
        const visit = (path: string, roles: string[]) =>
            run(ctx(path, { jar: { merix_at: jwt(roles) } }));
        for (const path of ['/admin/moderation', '/admin/moderation/', '/en/admin/moderation']) {
            for (const role of ['moderator', 'admin']) {
                const { res, reached } = await visit(path, [role]);
                expect(reached, `${role} ${path}`).toBe(true);
                expect(res.headers.get('cache-control')).toContain('no-store');
            }
            const { res, reached } = await visit(path, ['user']);
            expect(reached, path).toBe(false);
            expect(location(res)).toMatch(/\/account\?notice=adminRequired$/);
        }
        for (const path of [
            '/admin',
            '/admin/',
            '/admin/users',
            '/admin/protected',
            '/en/admin/users',
            '/admin/moderation/x',
            '/admin/moderation%2f..%2fusers',
            '/admin/moderation-x',
            '/admin/Moderation',
        ]) {
            const { res, reached } = await visit(path, ['moderator']);
            expect(reached, path).toBe(false);
            expect(location(res)).toMatch(/\/account\?notice=adminRequired$/);
        }
    });

    it('a moderator still needs the CSRF token to decide', async () => {
        const { res, reached } = await run(
            ctx('/admin/moderation', {
                method: 'POST',
                body: 'action=HIDE',
                jar: { merix_at: jwt(['moderator']) },
            }),
        );
        expect(res.status).toBe(403);
        expect(reached).toBe(false);
    });

    it('a signed-out visitor of notifications goes to sign-in and back', async () => {
        for (const [path, sign] of [
            ['/notifications', '/account/sign-in?next=%2Fnotifications'],
            ['/en/notifications', '/en/account/sign-in?next=%2Fen%2Fnotifications'],
        ] as const) {
            const { res, reached } = await run(ctx(path, { jar: {} }));
            expect(reached).toBe(false);
            expect(res.status).toBe(303);
            expect(location(res)).toBe(sign);
        }
        const signedIn = await run(ctx('/notifications', { jar: { merix_at: jwt(['user']) } }));
        expect(signedIn.reached).toBe(true);
        expect(signedIn.res.headers.get('cache-control')).toBe('private, no-store');
    });

    it('/notifications waits for a slow refresh instead of asking to sign in', async () => {
        vi.useFakeTimers();
        try {
            const release = holdRefresh();
            const pending = run(ctx('/notifications', { jar: { merix_rt: rt1 } }));
            await vi.advanceTimersByTimeAsync(5000);
            release();
            expect((await pending).reached).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    it('/admin as a user redirects to /account?notice=adminRequired', async () => {
        const { res, reached } = await run(ctx('/admin', { jar: { merix_at: jwt(['user']) } }));
        expect(reached).toBe(false);
        expect(res.status).toBe(303);
        expect(location(res)).toBe('/account?notice=adminRequired');
    });

    it('/admin signed out redirects to sign-in with next', async () => {
        const { res, reached } = await run(ctx('/admin/sources?a=1', { jar: {} }));
        expect(reached).toBe(false);
        expect(res.status).toBe(303);
        expect(location(res)).toBe('/account/sign-in?next=%2Fadmin%2Fsources%3Fa%3D1');
        const en = await run(ctx('/en/admin', { jar: {} }));
        expect(location(en.res)).toBe('/en/account/sign-in?next=%2Fen%2Fadmin');
    });

    it('/admin/login không bị cổng admin chặn', async () => {
        expect((await run(ctx('/admin/login', { jar: {} }))).reached).toBe(true);
    });

    it('/account signed out redirects to sign-in', async () => {
        const { res } = await run(ctx('/account', { jar: {} }));
        expect(location(res)).toBe('/account/sign-in?next=%2Faccount');
        const en = await run(ctx('/en/account', { jar: {} }));
        expect(location(en.res)).toBe('/en/account/sign-in?next=%2Fen%2Faccount');
    });

    it('/account/sign-in signed out is served', async () => {
        const c = ctx('/account/sign-in', { jar: {} });
        const { res, reached } = await run(c);
        expect(reached).toBe(true);
        expect(res.headers.get('cache-control')).toContain('no-store');
        expect(c.locals.csrfToken).toMatch(/^[0-9a-f]{64}$/);
    });

    it('POST /account/sign-in without a CSRF token is 403', async () => {
        const { res, reached } = await run(
            ctx('/account/sign-in', { method: 'POST', body: 'x=1', jar: {} }),
        );
        expect(res.status).toBe(403);
        expect(reached).toBe(false);
    });

    /** `fetch` chỉ trả lời khi gọi hàm trả về. */
    function holdRefresh() {
        let release = () => {};
        vi.stubGlobal(
            'fetch',
            vi.fn(
                () =>
                    new Promise<Response>((ok) => {
                        release = () => ok(new Response(JSON.stringify(fresh())));
                    }),
            ),
        );
        return () => release();
    }

    it('đăng xuất khi đang chờ refresh thì request đó không lưu lại phiên', async () => {
        const release = holdRefresh();
        const c = ctx('/account', { jar: { merix_rt: rt1 } });
        const pending = run(c);
        forgetRefresh(rt1);
        release();
        await pending;
        expect(written(c)).toEqual([CSRF_COOKIE]);
    });

    it.each([rt1, rt2])(
        'đăng xuất trong lúc trang đang dựng thì response không ghi cookie (%s)',
        async (out) => {
            const c = ctx('/', { jar: { merix_rt: rt1 } });
            await onRequest(c as never, async () => {
                forgetRefresh(out);
                return new Response('{}');
            });
            expect(written(c)).toEqual([]);
        },
    );

    // Trình duyệt đã có cookie của người 8: response cũ của người 7 không được ghi gì, kể cả xoá.
    it.each([
        ['người khác đăng nhập', dropRefresh],
        ['đăng xuất', forgetRefresh],
        ['đổi mật khẩu', dropRefresh],
    ])('request chậm đã refresh, rồi %s: không Set-Cookie phiên nào', async (_, interrupt) => {
        const c = ctx('/api/account/sync', {
            jar: { merix_rt: rt1, merix_me: 'x', merix_csrf: 'y' },
        });
        await onRequest(c as never, async () => {
            interrupt(rt1);
            // Route tự ghi cookie phiên (ví dụ tên hiển thị) cũng không được gửi đi.
            c.cookies.set('merix_me', 'z', {});
            c.cookies.set(CSRF_COOKIE, 'z', {});
            return new Response('{}');
        });
        expect(written(c)).toEqual([CSRF_COOKIE]);
    });

    it('phiên mới mở trong chính request không bị xoá theo phiên cũ', async () => {
        const c = ctx('/account/sign-in', { jar: { merix_rt: rt1 } });
        await onRequest(c as never, async () => {
            forgetRefresh(rt1);
            c.cookies.set('merix_rt', '3'.repeat(64), {});
            return new Response('{}');
        });
        expect(c.cookies.get('merix_rt')?.value).toBe('3'.repeat(64));
        expect(written(c)).toContain('merix_rt');
    });

    it.each([
        '/account/sign-in',
        '/en/account/sign-up',
        '/account/forgot',
        '/account/verify',
        '/account/reset/',
    ])('%s chỉ chờ refresh 3 giây', async (path) => {
        vi.useFakeTimers();
        try {
            holdRefresh();
            let done = false;
            void run(ctx(path, { jar: { merix_rt: rt1 } })).then(() => (done = true));
            await vi.advanceTimersByTimeAsync(3000);
            expect(done).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });

    // Token cũ cũng thu hồi được cả phiên, nên đăng xuất không cần làm mới trước.
    it.each(['/account/sign-out', '/en/account/sign-out/'])('%s không refresh', async (path) => {
        const token = newCsrfToken();
        const c = ctx(path, {
            method: 'POST',
            body: `${CSRF_FIELD}=${token}`,
            cookie: token,
            jar: { merix_rt: rt1 },
        });
        expect((await run(c)).reached).toBe(true);
        expect(calls).toEqual([]);
    });

    it.each(['/account/sign-in', '/en/admin/sources'])(
        'form quá 64 KB tới %s bị 413',
        async (path) => {
            const token = newCsrfToken();
            const { res, reached } = await run(
                ctx(path, {
                    method: 'POST',
                    body: `${CSRF_FIELD}=${token}&x=${'a'.repeat(64 * 1024)}`,
                    cookie: token,
                    jar: {},
                }),
            );
            expect(res.status).toBe(413);
            expect(res.headers.get('connection')).toBe('close');
            expect(reached).toBe(false);
        },
    );

    it.each([
        '//account',
        '/account//sign-in',
        '/en//account',
        '//en/admin/users',
        '//admin/users',
        '/\\account/sign-in',
        '//api/account/sync',
    ])('%s không được phục vụ', async (path) => {
        for (const method of ['GET', 'POST']) {
            const { res, reached } = await run(ctx(path, { method, jar: { merix_rt: rt1 } }));
            expect(res.status, method).toBe(404);
            expect(reached, method).toBe(false);
        }
        expect(calls).toEqual([]);
    });

    it('request chậm không refresh thì không xoá cookie của lần đăng nhập mới', async () => {
        const c = ctx('/api/account/sync', { jar: { merix_at: jwt(['user']), merix_rt: rt1 } });
        await onRequest(c as never, async () => {
            forgetRefresh(rt1);
            return new Response('{}');
        });
        expect(c.deleted).toEqual([]);
    });

    it('cặp mới chỉ tính là đã lưu khi trình duyệt trình token mới', async () => {
        vi.useFakeTimers();
        try {
            const after = async (rt: string) => {
                await run(ctx('/', { jar: { merix_rt: rt1 } }));
                await vi.advanceTimersByTimeAsync(5 * 60_000);
                await run(ctx('/', { jar: { merix_rt: rt1 } }));
                expect(calls).toHaveLength(1);
                await run(ctx('/', { jar: { merix_at: jwt(['user']), merix_rt: rt } }));
                await vi.advanceTimersByTimeAsync(31_000);
                await run(ctx('/', { jar: { merix_rt: rt1 } }));
            };
            await after(rt2);
            expect(calls).toHaveLength(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it.each([200, 401])(
        'đổi mật khẩu khi request khác đang chờ refresh (%i) không đụng cookie mới',
        async (status) => {
            let release = () => {};
            vi.stubGlobal(
                'fetch',
                vi.fn(
                    () =>
                        new Promise<Response>((ok) => {
                            release = () => ok(new Response(JSON.stringify(fresh()), { status }));
                        }),
                ),
            );
            const c = ctx('/account', { jar: { merix_rt: rt1 } });
            const pending = run(c);
            dropRefresh(rt1);
            release();
            await pending;
            // Không `Set-Cookie` nào cho phiên: cookie mới của trình duyệt còn nguyên.
            expect(c.sent.map((s) => s.name)).not.toContain('merix_rt');
            expect(c.deleted).toEqual([]);
        },
    );

    it('token đã bị thay không được đem đi refresh, cũng không xoá cookie', async () => {
        dropRefresh(rt1);
        const c = ctx('/', { jar: { merix_rt: rt1 } });
        await run(c);
        expect(calls).toEqual([]);
        expect(c.deleted).toEqual([]);
    });

    it('token vừa đăng xuất không được đem đi refresh', async () => {
        forgetRefresh(rt1);
        const c = ctx('/', { jar: { merix_rt: rt1 } });
        await run(c);
        expect(calls).toEqual([]);
        expect(c.sent).toEqual([]);
        expect(c.locals.user).toBeNull();
    });

    // `no-referrer` sẽ làm trình duyệt gửi `Origin: null` cho chính form của trang.
    it.each(['/account/verify', '/account/reset', '/en/account/reset', '/en/account/verify/'])(
        '%s không để token lọt qua Referer',
        async (path) => {
            const { res } = await run(ctx(`${path}?token=abc`, { jar: {} }));
            expect(res.headers.get('referrer-policy')).toBe('strict-origin');
        },
    );

    it('signed-in HTML is private and not stored', async () => {
        const c = ctx('/', {
            jar: {
                merix_at: jwt(['user']),
                merix_me: Buffer.from('{"handle":"anh","displayName":"A"}').toString('base64url'),
            },
        });
        const { res } = await run(c);
        expect(res.headers.get('cache-control')).toBe('private, no-store');
        expect(c.locals.profile).toEqual({ handle: 'anh', displayName: 'A' });
        const anonymous = await run(ctx('/', { jar: {} }));
        expect(anonymous.res.headers.get('cache-control')).toBeNull();
    });

    it.each(['/api/market', '/healthz'])('%s never refreshes', async (path) => {
        await run(ctx(path, { jar: { merix_rt: rt1 } }));
        expect(calls).toEqual([]);
    });
});
