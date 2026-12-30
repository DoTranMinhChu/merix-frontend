/** Render thật `/admin/protected` với backend giả. */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));

import Protected from '../../pages/admin/protected.astro';
import { checkReason, type AuditEntry } from '@core/api/protected';
import { usePageTranslations } from '@core/i18n/page';
import { actionLabel, actorLabel, detailLines } from './ledger';

const NAME = `bimat_${Math.random().toString(36).slice(2, 10)}`;
const SOURCE = `indicator("x")\n${NAME} = close * 0.7391\n<script>alert(1)</script>\nplot(${NAME} > 1 ? close & open : 0)`;
const REASON = 'Có người báo công thức sao chép của họ.';

const entry = (over: Partial<AuditEntry> = {}): AuditEntry => ({
    sequence: 8,
    at: '2026-12-29T02:00:00Z',
    actor: 'quantri',
    action: 'SOURCE_READ',
    slug: 'song_lon',
    version: '1.0.0',
    versionId: 12,
    detail: { reason: 'Kiểm tra <b>báo cáo</b> số 12 của bạn đọc' },
    ...over,
});
const ledger = { items: [entry()], intact: true, nextBefore: null as number | null };
const answer = { slug: 'song_lon', version: '1.0.0', author: 'binh', source: SOURCE };

interface Setup {
    read?: { status: number; body: unknown; headers?: Record<string, string> };
    audit?: unknown;
    path?: string;
    locale?: 'vi' | 'en';
}
let calls: { url: string; body: unknown }[] = [];
afterEach(() => vi.unstubAllGlobals());

async function page(form: Record<string, string> | null, setup: Setup = {}) {
    calls = [];
    const read = setup.read ?? { status: 200, body: answer };
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init?: RequestInit) => {
            calls.push({
                url: url.replace('http://backend.test', ''),
                body: init?.body ? JSON.parse(String(init.body)) : undefined,
            });
            return url.endsWith('/source-reads')
                ? Response.json(read.body, { status: read.status, headers: read.headers })
                : Response.json(setup.audit ?? ledger);
        }),
    );
    const request = new Request(`http://localhost${setup.path ?? '/admin/protected'}`, {
        method: form ? 'POST' : 'GET',
        headers: { cookie: 'merix_at=token', origin: 'http://localhost' },
        body: form && new URLSearchParams(form),
    });
    Reflect.set(request, Symbol.for('astro.clientAddress'), '203.0.113.7');
    const container = await AstroContainer.create();
    const res = await container.renderToResponse(Protected, {
        request,
        locals: {
            locale: setup.locale ?? 'vi',
            user: { id: 1, email: 'a@b.test', roles: ['admin'] },
            profile: null,
            csrfToken: 'csrf',
        } as unknown as App.Locals,
    });
    const html = (await res.text()).replace(/\s+data-astro-[\w-]+(="[^"]*")?/g, '');
    return { res, html };
}
const reads = () => calls.filter((c) => c.url.endsWith('/source-reads'));
const leaked = (text: string) => text.includes(NAME) || text.includes('0.7391');
/** Tên các ô vừa bị đánh dấu sai vừa trỏ tới dòng báo lỗi. */
const marked = (html: string) =>
    (html.match(/<(?:input|textarea)[^>]*>/g) ?? [])
        .filter((tag) => tag.includes('aria-invalid="true"') && tag.includes('"form-error '))
        .map((tag) => /name="(\w+)"/.exec(tag)?.[1]);

describe('/admin/protected', () => {
    it('the source is rendered as text', async () => {
        const { res, html } = await page({ versionId: '12', reason: `  ${REASON}\r\n` });
        expect(reads()).toEqual([
            { url: '/api/v1/admin/source-reads', body: { versionId: 12, reason: REASON } },
        ]);
        const shown = /<pre[^>]*>([\s\S]*?)<\/pre>/.exec(html)?.[1] ?? '';
        expect(shown).toContain(`${NAME} = close * 0.7391\n&lt;script&gt;alert(1)&lt;/script&gt;`);
        expect(html).not.toContain('<script>alert(1)');
        expect(html).toContain('song_lon');
        expect(html).toContain('@binh');
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        expect(html).toContain('content="noindex, nofollow"');
        // Đọc xong thì ô nhập trống: gửi lại phải là một lý do mới.
        expect(html).not.toContain(REASON);
        expect(html.indexOf('<pre')).toBeLessThan(html.indexOf('name="versionId"'));
        expect(html).toContain('data-submit-once="Đang đọc…"');
    });

    it('a GET never shows source', async () => {
        const { res, html } = await page(null, {
            path: `/admin/protected?versionId=12&reason=${encodeURIComponent(REASON)}`,
        });
        expect(res.status).toBe(200);
        expect(reads()).toEqual([]);
        expect(html).not.toContain('<pre');
        expect(leaked(html)).toBe(false);
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        // Liên kết trong sổ điền sẵn mã số, không điền lý do.
        expect(html).toContain('value="12"');
        expect(html).not.toContain(REASON);
        const odd = await page(null, { path: '/admin/protected?versionId=12abc' });
        expect(odd.html).not.toContain('12abc');
    });

    it('a short reason keeps what was typed', async () => {
        const { html } = await page({ versionId: '12', reason: 'ngắn </textarea><i>' });
        expect(reads()).toEqual([]);
        expect(html).toContain('role="alert"');
        expect(html).toContain('ít nhất 20 ký tự');
        expect(html).toContain('value="12"');
        expect(html).toContain('>ngắn &lt;/textarea&gt;&lt;i&gt;</textarea>');
        expect(marked(html)).toEqual(['reason']);
    });

    it('a broken chain is announced in words', async () => {
        const broken = await page(null, { audit: { ...ledger, intact: false } });
        expect(broken.html).toMatch(/role="alert"[^>]*color-notup[^>]*>[^<]*Sổ ghi không còn khớp/);
        const whole = await page(null);
        expect(whole.html).not.toContain('role="alert"');
        expect(whole.html).toContain('Không thấy dòng nào');
        const empty = await page(null, { audit: { ...ledger, items: [] } });
        expect(empty.html).not.toContain('Không thấy dòng nào');
        // Câu trả lời thiếu `intact` không được coi là sổ còn nguyên.
        const unknown = await page(null, { audit: { items: [entry()], nextBefore: null } });
        expect(unknown.html).toContain('role="alert"');
        expect(unknown.html).not.toContain('Không thấy dòng nào');
    });

    it('no source reaches the URL', async () => {
        const { res, html } = await page(
            { versionId: '12', reason: REASON },
            { path: '/admin/protected?before=40' },
        );
        expect(res.status).toBe(200);
        expect([...res.headers].some(([, value]) => leaked(value))).toBe(false);
        expect(calls.some((c) => leaked(c.url))).toBe(false);
        const targets = [...html.matchAll(/(?:href|action|src|value)="([^"]*)"/g)].map((m) => m[1]);
        expect(targets.length).toBeGreaterThan(3);
        expect(targets.some(leaked)).toBe(false);
        // Đúng một chỗ trên trang có mã nguồn: ô `<pre>`.
        expect(leaked(html.replace(/<pre[\s\S]*?<\/pre>/, ''))).toBe(false);
        expect(html).toContain('action="/admin/protected"');
    });

    it('refuses a version number that is not a positive whole number', async () => {
        for (const versionId of ['', '0', '-3', '1.5', 'abc', '99999999999999999999']) {
            const { html } = await page({ versionId, reason: REASON });
            expect(reads(), versionId).toEqual([]);
            expect(html).toContain(REASON);
            expect(html).toContain('role="alert"');
            expect(marked(html), versionId).toEqual(['versionId']);
        }
    });

    it('says why a read was refused and keeps the form', async () => {
        const refused = async (
            status: number,
            code: string,
            headers?: Record<string, string>,
            locale?: 'en',
        ) => {
            const { html } = await page(
                { versionId: '12', reason: REASON },
                { read: { status, body: { code, message: 'raw words' }, headers }, locale },
            );
            expect(html).not.toContain('raw words');
            expect(html).not.toContain('<pre');
            expect(html).toContain(REASON);
            return /role="alert"[^>]*>([^<]*)</.exec(html)?.[1].trim();
        };
        expect(await refused(404, 'INDICATOR_NOT_FOUND')).toContain('mã nguồn ẩn');
        expect(await refused(400, 'REASON_TOO_SHORT')).toContain('ít nhất 20 ký tự');
        expect(await refused(400, 'TEXT_INVALID')).toContain('ký tự ẩn');
        expect(await refused(403, 'ADMIN_REQUIRED')).toBe('Không đủ quyền.');
        const limit = await refused(429, 'SOURCE_READ_LIMIT', { 'Retry-After': '5' });
        expect(limit).toMatch(/5 lượt đọc trong 24 giờ\. Đọc tiếp được từ .*\d{4}/);
        expect(await refused(429, 'SOURCE_READ_LIMIT')).toMatch(/trong 24 giờ\.$/);
        const busy = await refused(429, 'RATE_LIMITED', { 'Retry-After': '7200' });
        expect(busy).not.toContain('5 lượt');
        // Đứt giữa chừng: lượt đọc có thể đã vào sổ, đừng để người quản trị tưởng là chưa.
        expect(await refused(500, 'INTERNAL')).toContain('có thể đã được ghi');
        expect(await refused(500, 'INTERNAL', undefined, 'en')).toContain('may already');
    });

    it('sends a signed-out admin to the sign-in page', async () => {
        const { res } = await page(
            { versionId: '12', reason: REASON },
            { read: { status: 401, body: { code: 'UNAUTHORIZED' } } },
        );
        expect(res.status).toBe(303);
        expect(res.headers.get('Location')).toContain('/account/sign-in?');
    });

    it('lists the ledger with escaped reasons and a link to older entries', async () => {
        const { html } = await page(null, {
            audit: { ...ledger, nextBefore: 8 },
            path: '/admin/protected?before=58',
        });
        expect(calls[0]?.url).toBe('/api/v1/admin/indicator-audit?limit=50&before=58');
        expect(html).toContain('Kiểm tra &lt;b&gt;báo cáo&lt;/b&gt; số 12');
        expect(html).toContain('href="?before=8"');
        expect(html).toContain('Về các dòng mới nhất');
        expect(html).toMatch(/href="\?versionId=12#read-source"[^>]*>\s*Mã số 12\s*</);
        const first = await page(null, {
            path: '/admin/protected?before=1%26limit=9',
            audit: { ...ledger, items: [entry({ version: null, versionId: null })] },
        });
        expect(calls[0]?.url).toBe('/api/v1/admin/indicator-audit?limit=50');
        expect(first.html).not.toContain('Về các dòng mới nhất');
        expect(first.html).not.toContain('#read-source');
    });
});

describe('ledger words', () => {
    const t = usePageTranslations('en');

    it('names known actions and never hides an unknown one', () => {
        expect(actionLabel(t, 'SOURCE_READ')).toBe('Hidden source read');
        const later = entry({
            action: 'MODERATION',
            actor: null,
            detail: { verdict: 'HIDE', count: 2, version: '1.0.0' },
        });
        expect(actionLabel(t, later.action)).toBe('MODERATION');
        expect(detailLines(t, later)).toEqual(['verdict: HIDE', 'count: 2']);
        expect(actorLabel(t, later)).toBe('server');
        expect(actorLabel(t, entry({ action: 'RUN_SUMMARY', actor: null }))).toBe('guests');
        expect(detailLines(t, entry({ detail: { state: 'REMOVED', reason: 'copied' } }))).toEqual([
            'State: Removed',
            'Reason: copied',
        ]);
    });
});

describe('checkReason', () => {
    it('counts like the backend: trimmed, CRLF as one, code points', () => {
        expect(checkReason(`  ${'a'.repeat(19)}  `)).toEqual({ wrong: 'short' });
        expect(checkReason(` ${'a'.repeat(20)} `)).toEqual({ reason: 'a'.repeat(20) });
        expect(checkReason('😀'.repeat(500))).toEqual({ reason: '😀'.repeat(500) });
        expect(checkReason('a'.repeat(501))).toEqual({ wrong: 'long' });
        expect(checkReason(`${'a'.repeat(9)}\r\n${'a'.repeat(9)}`)).toEqual({ wrong: 'short' });
    });
});
