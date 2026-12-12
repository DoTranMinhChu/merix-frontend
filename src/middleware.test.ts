/**
 * Middleware: CSRF double-submit cho POST dưới `/admin`.
 *
 * Gọi thẳng `onRequest` với một context giả, nên test này đi qua đúng đường mà request thật đi.
 */
import { describe, expect, it } from 'vitest';
import { localeRewriteTarget, onRequest } from './middleware';
import { CSRF_COOKIE, CSRF_FIELD, csrfMatches, newCsrfToken } from '@core/api/csrf';

const ORIGIN = 'http://localhost:4321';

interface Ctx {
    url: URL;
    request: Request;
    locals: Record<string, unknown>;
    cookies: {
        get(name: string): { value: string } | undefined;
        set(name: string, value: string, opts: Record<string, unknown>): void;
    };
    sent: { name: string; value: string; opts: Record<string, unknown> }[];
}

function ctx(
    path: string,
    init: {
        method?: string;
        body?: string;
        cookie?: string;
        headers?: Record<string, string>;
    } = {},
): Ctx {
    const sent: Ctx['sent'] = [];
    const headers = new Headers({ origin: ORIGIN, ...init.headers });
    if (init.body !== undefined) headers.set('content-type', 'application/x-www-form-urlencoded');
    return {
        url: new URL(path, ORIGIN),
        request: new Request(new URL(path, ORIGIN), {
            method: init.method ?? 'GET',
            headers,
            body: init.body,
        }),
        locals: {},
        cookies: {
            get: (name) =>
                name === CSRF_COOKIE && init.cookie !== undefined
                    ? { value: init.cookie }
                    : undefined,
            set: (name, value, opts) => void sent.push({ name, value, opts }),
        },
        sent,
    };
}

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

    it('cũng chặn POST tới /admin/logout và /admin/login', async () => {
        for (const path of ['/admin/logout', '/admin/login']) {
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

    it('GET /admin cấp cookie không HttpOnly, SameSite=Strict, và đưa token vào locals', async () => {
        const c = ctx('/admin');
        await run(c);
        expect(c.sent).toHaveLength(1);
        const [cookie] = c.sent;
        expect(cookie.name).toBe(CSRF_COOKIE);
        expect(cookie.opts.httpOnly).toBe(false);
        expect(cookie.opts.sameSite).toBe('strict');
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

describe('csrfMatches', () => {
    it('rỗng không khớp rỗng', () => {
        expect(csrfMatches('', '')).toBe(false);
        expect(csrfMatches(undefined, null)).toBe(false);
    });
});
