/** Render thật ba thành phần chung và chuông của thanh trên. */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));

import PublicLayout from '@layouts/PublicLayout.astro';
import SiteTopBar from '@modules/workspace/SiteTopBar.astro';
import type { Locale } from '@core/i18n';
import { DIACRITIC } from '@core/i18n/hardcoded';
import FollowButton from './FollowButton.astro';
import ReportForm from './ReportForm.astro';
import RichText from './RichText.astro';

async function render(
    Component: Parameters<AstroContainer['renderToString']>[0],
    props: Record<string, unknown>,
    { path = '/indicator/rsi', locale = 'vi' as Locale, user = null as App.Locals['user'] } = {},
): Promise<string> {
    const container = await AstroContainer.create();
    const request = new Request(`http://localhost${path}`);
    Reflect.set(request, Symbol.for('astro.clientAddress'), '203.0.113.7');
    const html = await container.renderToString(Component, {
        props,
        request,
        locals: { theme: 'dark', locale, user, profile: null },
    });
    return html.replace(/\s+data-astro-[\w-]+(="[^"]*")?/g, '');
}
const shown = (html: string) =>
    html
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
const attribute = (html: string, name: string) =>
    new RegExp(`${name}="([^"]*)"`).exec(html)?.[1]?.replaceAll('&#34;', '"');

describe('RichText', () => {
    it('shows text as text and only real addresses as links', async () => {
        const body =
            'a\n<img src=x onerror=alert(1)> javascript:alert(1) https://x.vn/a?b=1&c=2, b';
        const html = await render(RichText, { body });
        expect(html).toContain('&lt;img src=x onerror=alert(1)&gt; javascript:alert(1) <a ');
        expect(html.match(/<a /g)).toHaveLength(1);
        expect(attribute(html, 'href')).toBe('https://x.vn/a?b=1&c=2');
        expect(attribute(html, 'rel')).toBe('nofollow ugc noopener noreferrer');
        expect(attribute(html, 'target')).toBe('_blank');
        // Không thêm khoảng trắng nào giữa chữ và liên kết; ở hai đầu thì `pre-line` tự bỏ.
        const kept = html
            .replace(/^[\s\S]*<p[^>]*>|<\/p>[\s\S]*$/g, '')
            .replace(/<\/?a[^>]*>/g, '')
            .replaceAll('&lt;', '<')
            .replaceAll('&gt;', '>')
            .replaceAll('&amp;', '&');
        expect(kept.trim()).toBe(body);
    });
});

describe('FollowButton', () => {
    it('follows, or stops following', async () => {
        const off = await render(FollowButton, { handle: 'lan', following: false, signedIn: true });
        expect(off).toMatch(/<button[^>]* data-social[^>]*>/);
        expect(attribute(off, 'data-method')).toBe('PUT');
        expect(attribute(off, 'data-path')).toBe('follows/lan');
        expect(shown(off)).toBe('Theo dõi @lan');
        const on = await render(FollowButton, { handle: 'lan', following: true, signedIn: true });
        expect(attribute(on, 'data-method')).toBe('DELETE');
        expect(shown(on)).toBe('Bỏ theo dõi @lan');
    });

    it('a visitor gets a sign-in link back to this page', async () => {
        const html = await render(
            FollowButton,
            { handle: 'lan', following: false, signedIn: false },
            { path: '/en/u/lan?a=1', locale: 'en' },
        );
        expect(html).not.toContain('<button');
        expect(attribute(html, 'href')).toBe('/en/account/sign-in?next=%2Fen%2Fu%2Flan%3Fa%3D1');
        expect(DIACRITIC.test(html)).toBe(false);
    });
});

describe('ReportForm', () => {
    const props = { kind: 'COMMENT', target: '34', signedIn: true };

    it('is closed, has six rules, a note and one button', async () => {
        const html = await render(ReportForm, props);
        expect(html).toMatch(/<details(?![^>]* open)[^>]*>/);
        expect(html.match(/<option value="[A-Z]+"/g)).toHaveLength(6);
        expect(html).toMatch(/<select[^>]*name="rule"[^>]* required/);
        expect(html).toMatch(/<textarea[^>]*name="note"[^>]* maxlength="500"/);
        expect(html.match(/<button/g)).toHaveLength(1);
        expect(attribute(html, 'data-method')).toBe('POST');
        expect(attribute(html, 'data-path')).toBe('reports');
        expect(JSON.parse(attribute(html, 'data-body')!)).toEqual({
            kind: 'COMMENT',
            target: '34',
        });
        expect(attribute(html, 'data-done')).toBe('Đã gửi báo cáo. Người kiểm duyệt sẽ xem.');
    });

    it.each(['INDICATOR', 'COMMENT', 'USER'])('names what is reported: %s', async (kind) => {
        const vietnamese = await render(ReportForm, { ...props, kind });
        const english = await render(ReportForm, { ...props, kind }, { locale: 'en' });
        const summary = (html: string) => shown(/<summary[\s\S]*<\/summary>/.exec(html)![0]);
        expect(summary(vietnamese)).toMatch(/^Báo cáo .+/);
        expect(summary(english)).toMatch(/^Report .+/);
        expect(DIACRITIC.test(english)).toBe(false);
    });

    it('a visitor gets a sign-in link, no form', async () => {
        const html = await render(ReportForm, { ...props, signedIn: false });
        expect(html).not.toContain('<form');
        expect(attribute(html, 'href')).toBe('/account/sign-in?next=%2Findicator%2Frsi');
    });
});

describe('the three parts together', () => {
    it('no part puts its button inside a form of another', async () => {
        const report = await render(ReportForm, { kind: 'USER', target: 'lan', signedIn: true });
        const follow = await render(FollowButton, {
            handle: 'lan',
            following: false,
            signedIn: true,
        });
        const text = await render(RichText, { body: 'x' });
        expect(report.match(/<form/g)).toHaveLength(1);
        expect(report).not.toContain('follows/');
        expect(follow + text).not.toContain('<form');
        // Nằm nhờ trong form khác thì vẫn không gửi form đó.
        expect(follow).toMatch(/<button[^>]* type="button"/);
        expect(text).not.toContain('<button');
    });

    it('buttons are locked until the script takes over, so nothing typed is lost', async () => {
        for (const html of [
            await render(ReportForm, { kind: 'USER', target: 'lan', signedIn: true }),
            await render(FollowButton, { handle: 'lan', following: true, signedIn: true }),
        ])
            expect(html).toMatch(/<button[^>]* disabled/);
    });

    it('no file here writes HTML from a string', () => {
        const here = dirname(fileURLToPath(import.meta.url));
        const community = resolve(here, '../../community');
        const files = [here, community].flatMap((dir) =>
            readdirSync(dir)
                .filter((name) => /\.(astro|ts)$/.test(name) && !name.endsWith('.test.ts'))
                .map((name) => join(dir, name)),
        );
        expect(files.length).toBeGreaterThan(6);
        for (const file of files)
            expect(readFileSync(file, 'utf8'), file).not.toMatch(
                /set:html|innerHTML|outerHTML|insertAdjacentHTML/,
            );
    });
});

describe('when the script for the buttons does not load', () => {
    const user = { id: 7, email: 'lan@x.vn', roles: ['user'] };

    it('a signed-in page has a hidden sentence with a link that reloads it', async () => {
        const path = '/en/indicator/rsi?thread=9';
        const html = await render(PublicLayout, { title: 'x' }, { user, locale: 'en', path });
        const note = /<p[^>]*data-social-failed[\s\S]*?<\/p>/.exec(html)![0];
        expect(note).toMatch(/^<p[^>]* hidden/);
        expect(note).toContain('role="alert"');
        expect(attribute(note, 'href')).toBe(path);
        expect(shown(note)).toMatch(/Reload/);
        expect(DIACRITIC.test(note)).toBe(false);
        expect(await render(PublicLayout, { title: 'x' })).not.toContain('data-social-failed');
    });
});

it('user text cannot turn the text around it', () => {
    const css = readFileSync(new URL('./community.css', import.meta.url), 'utf8');
    expect(css).toMatch(/\.rich-text,\s*\.rich-text a \{\s*unicode-bidi: isolate;/);
});

describe('the bell in the top bar', () => {
    const user = { id: 7, email: 'lan@x.vn', roles: ['user'] };

    it('a signed-in reader has a named link to the notifications', async () => {
        const html = await render(SiteTopBar, { dataThrough: null }, { user });
        const bell = /<a[^>]*data-bell[\s\S]*?<\/a>/.exec(html)![0];
        expect(attribute(bell, 'href')).toBe('/notifications');
        expect(attribute(bell, 'aria-label')).toBe('Thông báo');
        expect(attribute(bell, 'data-bell')).toBe('Thông báo: {n} chưa đọc');
        expect(bell).toMatch(/<span[^>]*data-count[^>]* hidden/);
        const english = await render(
            SiteTopBar,
            { dataThrough: null },
            { user, locale: 'en', path: '/en' },
        );
        expect(english).toContain('href="/en/notifications"');
        expect(english).toContain('aria-label="Notifications"');
    });

    it('a visitor has none', async () => {
        expect(await render(SiteTopBar, { dataThrough: null })).not.toContain('data-bell');
    });
});
