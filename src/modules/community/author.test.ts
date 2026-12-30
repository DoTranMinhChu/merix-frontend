/** Render thật `/u/[handle]` với backend giả. */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));

import Author from '../../pages/u/[handle].astro';
import type { Locale } from '@core/i18n';
import { DIACRITIC } from '@core/i18n/hardcoded';
import { formatCount } from '@core/i18n/format';
import type { AuthorProfile } from '../../community/types';

const NOINDEX = '<meta name="robots" content="noindex,nofollow">';
const MEMBER = { id: 7, email: 'reader@x.vn', roles: ['user'] };

const profile = (over: Partial<AuthorProfile> = {}): AuthorProfile => ({
    handle: 'lan',
    displayName: 'Lan Anh',
    bio: 'Line one\nLine two',
    followerCount: 1234,
    viewer: null,
    ...over,
});
const card = (slug = 'rsi_plus') => ({
    indicatorId: 1,
    slug,
    name: `Name of ${slug}`,
    summary: 'Short',
    category: 'MOMENTUM',
    visibility: 'OPEN',
    author: { handle: 'lan', displayName: 'Lan Anh' },
    latestVersionId: 11,
    latestVersion: '1.1.0',
    publishedAt: '2026-12-20T00:00:00Z',
    useCount: 5,
    likeCount: 9,
    derivedFrom: null,
    signals: [],
});
const cards = (...slugs: string[]) => ({ items: slugs.map(card), nextCursor: null as unknown });
const error = (code: string, status: number) => () => Response.json({ code }, { status });

let calls: { url: string; auth: string | undefined }[];
function stub(
    author: unknown | ((auth?: string) => Response),
    list: unknown | (() => Response) = cards('rsi_plus'),
) {
    calls = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            const auth = (init.headers as Record<string, string>).Authorization;
            const path = url.replace('http://backend.test/api/v1/', '');
            // Ngày phiên trên thanh đầu trang: trang nào cũng hỏi, không phải lời gọi của trang này.
            if (path !== 'data-status') calls.push({ url: path, auth });
            const answer = path.startsWith('authors/') ? author : list;
            return typeof answer === 'function' ? answer(auth) : Response.json(answer);
        }),
    );
}
afterEach(() => vi.unstubAllGlobals());

async function page(path = '/u/lan', locale: Locale = 'vi', user: App.Locals['user'] = null) {
    const container = await AstroContainer.create();
    const request = new Request(`http://localhost${path}`, {
        headers: user ? { cookie: 'merix_at=jwt' } : {},
    });
    Reflect.set(request, Symbol.for('astro.clientAddress'), '203.0.113.7');
    const res = await container.renderToResponse(Author, {
        request,
        params: { handle: decodeURIComponent(new URL(request.url).pathname.split('/').pop()!) },
        locals: { theme: 'dark', locale, user, profile: null },
    });
    const html = (await res.text()).replace(/\s+data-astro-[\w-]+(="[^"]*")?/g, '');
    const main = /<main[\s\S]*<\/main>/.exec(html)?.[0] ?? '';
    const shown = main
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    return { res, html, main, shown };
}

describe('/u/[handle]', () => {
    it('shows name, handle, bio, followers and indicators', async () => {
        stub(profile(), cards('rsi_plus', 'other'));
        const { res, html, main, shown } = await page();
        expect(res.status).toBe(200);
        expect(calls).toEqual([
            { url: 'authors/lan', auth: undefined },
            { url: 'indicators?author=lan&sort=liked', auth: undefined },
        ]);
        for (const text of [
            'Lan Anh',
            '@lan',
            `${formatCount('vi', 1234)} người theo dõi`,
            'Name of other',
        ])
            expect(shown).toContain(text);
        expect(main).toContain('Line one\nLine two');
        expect(html).toContain('<title>Lan Anh (@lan)');
        expect(html).not.toContain(NOINDEX);
    });

    it('is English on /en and keeps the prefix', async () => {
        stub(profile(), { ...cards('rsi_plus'), nextCursor: '5:2' });
        const { main, shown } = await page('/en/u/lan', 'en');
        expect(shown).toContain('Followers: 1,234');
        expect(main).toContain('href="/en/indicator/rsi_plus"');
        expect(main).toContain('href="/en/u/lan?after=5%3A2"');
        expect(DIACRITIC.test(main)).toBe(false);
    });

    it('goes on from the cursor, and later pages are not indexed', async () => {
        stub(profile());
        const { html } = await page('/u/lan?after=5%3A2');
        expect(calls[1]!.url).toBe('indicators?author=lan&sort=liked&after=5%3A2');
        expect(html).toContain(NOINDEX);
    });

    it('never contains an email address', async () => {
        const leaky = { ...profile(), email: 'lan@secret.vn', createdAt: '2026-01-01' };
        stub(leaky, {
            items: [{ ...card(), author: { ...card().author, email: 'lan@secret.vn' } }],
            nextCursor: null,
        });
        const { html } = await page();
        expect(html).not.toContain('secret.vn');
    });

    it('markup and addresses in a bio stay text', async () => {
        const evil = '<img src=x onerror=alert(1)> https://evil.vn javascript:alert(1)';
        stub(profile({ bio: evil, displayName: '<b>Lan</b>\u202e' }));
        const { html, main } = await page();
        expect(main).toContain('&lt;img src=x onerror=alert(1)&gt; https://evil.vn');
        expect(main).not.toMatch(/<img|<b>|href="https:\/\/evil/);
        expect(main).toMatch(/<bdi>\s*&lt;b&gt;Lan&lt;\/b&gt;\u202e\s*<\/bdi>/);
        expect(html).not.toMatch(/<title>[^<]*<b>/);
    });

    it('an author without a bio has no empty box', async () => {
        stub(profile({ bio: '' }));
        expect((await page()).main).not.toContain('author-bio');
    });

    it('an author without indicators is not indexed', async () => {
        stub(profile(), cards());
        const { res, html, shown } = await page();
        expect(res.status).toBe(200);
        expect(shown).toContain('Chưa có chỉ báo nào trong thư viện.');
        expect(html).toContain(NOINDEX);
    });

    it('a locked author answers 410 and an unknown one 404', async () => {
        stub(error('AUTHOR_LOCKED', 404), cards());
        const locked = await page();
        expect(locked.res.status).toBe(410);
        expect(locked.shown).toContain('không còn hiển thị');
        stub(error('AUTHOR_NOT_FOUND', 404), cards());
        const unknown = await page('/en/u/nobody', 'en');
        expect(unknown.res.status).toBe(404);
        expect(unknown.shown).toContain('Author not found.');
        for (const { html, main } of [locked, unknown]) {
            expect(html).toContain(NOINDEX);
            expect(main).toMatch(/role="alert"/);
            expect(main).not.toMatch(/data-social|lib-item/);
        }
    });

    it('a handle that cannot exist is a 404 without asking', async () => {
        const space = ['/u/%20lan', '/u/lan%20', '/u/%0ALan', '/u/lan%0A', '/u/%EF%BB%BFLan'];
        for (const path of ['/u/a', '/u/..%2Fadmin', '/u/t%C3%AAn', '/u/%C4%90AN', ...space]) {
            stub(profile());
            expect((await page(path)).res.status).toBe(404);
            expect(calls).toEqual([]);
        }
    });

    it('capital letters lead to the one address of the page', async () => {
        stub(profile());
        const { res } = await page('/en/u/LaN?after=5%3A2', 'en');
        expect(res.status).toBe(301);
        expect(res.headers.get('location')).toBe('/en/u/lan?after=5%3A2');
        expect(calls).toEqual([]);
    });

    it.each([
        ['down', () => Promise.reject(new TypeError('down'))],
        ['a 500', error('INTERNAL', 500)],
        ['not JSON', () => new Response('<html>')],
    ])('backend %s: a 503, not an empty author', async (_name, reply) => {
        stub(reply, reply);
        const { res, shown } = await page();
        expect(res.status).toBe(503);
        expect(shown).not.toMatch(/người theo dõi|Chưa có chỉ báo/);
    });

    it('an answer without `viewer` is read as a visitor sees it', async () => {
        stub({ ...profile(), viewer: undefined });
        const { res, main } = await page();
        expect(res.status).toBe(200);
        expect(main).not.toContain('data-social');
    });

    it.each(['handle', 'displayName', 'bio', 'followerCount'])(
        'an author answer without %s is an error, not a broken page',
        async (field) => {
            stub({ ...profile(), [field]: undefined });
            const { res, html, main } = await page();
            expect(res.status).toBe(503);
            expect(html).toContain('<title>Tác giả');
            expect(html).not.toContain('{name}');
            expect(main).toContain('role="alert"');
        },
    );

    it('a list that fails is not an author without indicators', async () => {
        stub(profile(), error('INTERNAL', 500));
        const { res, shown } = await page();
        expect(res.status).toBe(503);
        expect(shown).toContain('Lan Anh');
        expect(shown).not.toContain('Chưa có chỉ báo');
    });

    it('a member can follow and report, a visitor is asked to sign in', async () => {
        stub(profile({ viewer: { following: true, self: false } }));
        const member = await page('/u/lan', 'vi', MEMBER);
        expect(calls.map((c) => c.auth)).toEqual(['Bearer jwt', undefined]);
        expect(member.main).toContain('data-path="follows/lan"');
        expect(member.shown).toContain('Bỏ theo dõi');
        expect(member.shown).toContain('Báo cáo tài khoản');
        stub(profile());
        const guest = await page();
        expect(guest.main).not.toContain('data-social');
        expect(guest.main).toContain('href="/account/sign-in?next=%2Fu%2Flan"');
    });

    it('my own page has no follow or report button', async () => {
        stub(profile({ viewer: { following: false, self: true } }));
        const { main, shown } = await page('/u/lan', 'vi', MEMBER);
        expect(main).not.toContain('data-social');
        expect(shown).not.toMatch(/Báo cáo|Theo dõi @/);
        expect(main).toMatch(/href="\/account"[^>]*>\s*Sửa hồ sơ/);
    });

    it('a session the backend refuses still reads the page as a visitor', async () => {
        stub((auth?: string) =>
            auth
                ? Response.json({ code: 'UNAUTHORIZED' }, { status: 401 })
                : Response.json(profile()),
        );
        const { res, main } = await page('/u/lan', 'vi', MEMBER);
        expect(res.status).toBe(200);
        expect(main).not.toContain('data-social');
    });
});
