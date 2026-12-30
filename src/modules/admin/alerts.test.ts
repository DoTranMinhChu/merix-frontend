/** Render thật `/admin` với backend giả: cảnh báo gộp theo mã. */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { afterEach, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));

import Overview from '../../pages/admin/index.astro';
import Validation from '../../pages/admin/validation.astro';

afterEach(() => vi.unstubAllGlobals());

const alert = (alertId: number) => ({
    alertId,
    severity: 'ERROR',
    message: `failed ${alertId}`,
    jobRunId: null,
    createdAt: '2026-12-30T12:00:00Z',
});
const group = {
    code: 'NO_PROVIDER_AVAILABLE',
    severity: 'ERROR',
    count: 124,
    newestAt: '2026-12-30T12:00:00Z',
    newestAlertId: 3520,
    alerts: Array.from({ length: 20 }, (_, i) => alert(3520 - i)),
};

async function render(path: string, form?: Record<string, string>) {
    const calls: string[] = [];
    const sent: unknown[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: string, init: RequestInit) => {
            const url = new URL(input);
            calls.push(url.pathname + url.search);
            if (init.method === 'POST') {
                sent.push(JSON.parse(String(init.body)));
                return Response.json({ acknowledged: 124 });
            }
            if (url.pathname.endsWith('/open-groups')) return Response.json([group]);
            if (url.pathname.endsWith('/open-counts'))
                return Response.json({ CRITICAL: 0, ERROR: 124, WARNING: 0, INFO: 0 });
            const edges = url.pathname.endsWith('/alerts')
                ? [{ cursor: 'c 1', node: alert(7) }]
                : [];
            return Response.json({
                edges,
                pageInfo: { hasNextPage: edges.length > 0, totalCount: null },
            });
        }),
    );
    const request = new Request(`http://localhost${path}`, {
        method: form ? 'POST' : 'GET',
        headers: { cookie: 'merix_at=token', origin: 'http://localhost' },
        body: form ? new URLSearchParams(form) : undefined,
    });
    Reflect.set(request, Symbol.for('astro.clientAddress'), '203.0.113.7');
    const container = await AstroContainer.create();
    const res = await container.renderToResponse(Overview, {
        request,
        locals: {
            locale: 'vi',
            user: { id: 1, email: 'toi@b.test', roles: ['admin'] },
            profile: null,
            csrfToken: 'csrf',
        } as unknown as App.Locals,
    });
    return { html: await res.text(), calls, sent };
}

it('one row per group, closing up to the newest alert shown', async () => {
    const { html } = await render('/admin');
    expect(html).toMatch(/name="upToAlertId" value="3520"/);
    expect(html).toContain(
        'aria-label="Đã xem cả nhóm Không còn nguồn nào dùng được: 124 cảnh báo"',
    );
    expect(html).toContain('Xem 20 cảnh báo mới nhất');
    expect(html).toContain('href="?code=NO_PROVIDER_AVAILABLE"');
});

it('sends code and upToAlertId, and refuses a damaged one', async () => {
    const ok = await render('/admin', { action: 'ack', code: 'X_Y', upToAlertId: '3520' });
    expect(ok.sent).toEqual([{ code: 'X_Y', upToAlertId: 3520 }]);
    for (const upToAlertId of ['', '0', '-1', '1.5', 'abc']) {
        const bad = await render('/admin', { action: 'ack', code: 'X_Y', upToAlertId });
        expect(bad.sent).toEqual([]);
    }
});

it('lists one code page by page', async () => {
    const { html, calls } = await render('/admin?code=NO_PROVIDER_AVAILABLE&after=c%200');
    expect(calls.find((c) => c.startsWith('/api/v1/admin/alerts?'))).toContain(
        'filter=code:eq:NO_PROVIDER_AVAILABLE&limit=100&sort=createdAt:desc&after=c%200',
    );
    expect(html).toContain('failed 7');
    expect(html).toContain('href="?code=NO_PROVIDER_AVAILABLE&#38;after=c%201"');
});

it('one alert: a damaged group marker is not sent along, and a damaged id sends nothing', async () => {
    const one = await render('/admin', {
        action: 'ack',
        alertId: '7',
        upToAlertId: 'abc',
        code: 'X',
    });
    expect(one.sent).toEqual([{ alertIds: [7] }]);
    expect((await render('/admin', { action: 'ack', alertId: 'x', code: 'X' })).sent).toEqual([]);
});

it('the job that drops data asks once before it is queued', async () => {
    const asked = await render('/admin', { action: 'enqueue', jobType: 'ARCHIVE_RAW_PAYLOADS' });
    expect(asked.sent).toEqual([]);
    // Tiêu điểm vào câu hỏi, kẻo trình đọc màn hình bắt đầu từ đầu trang.
    expect(asked.html).toMatch(/<form[^>]*role="alertdialog"[^>]*tabindex="-1"[^>]*autofocus/);
    const yes = await render('/admin', {
        action: 'enqueue',
        jobType: 'ARCHIVE_RAW_PAYLOADS',
        confirm: 'yes',
    });
    expect(yes.sent).toEqual([{ jobType: 'ARCHIVE_RAW_PAYLOADS', params: {} }]);
});

it('a group stays open after one of its alerts is seen', async () => {
    const { html } = await render('/admin?open=NO_PROVIDER_AVAILABLE');
    expect(html).toMatch(/<details[^>]*id="g-NO_PROVIDER_AVAILABLE"[^>]* open[ >]/);
    expect(html).toContain('action="?open=NO_PROVIDER_AVAILABLE#g-NO_PROVIDER_AVAILABLE"');
    expect(html).toContain('aria-label="Đã xem: failed 3520"');
});

it('a failed load on validation is not read as no runs', async () => {
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string) =>
            url.includes('validation-runs')
                ? Response.json({ code: 'INTERNAL' }, { status: 500 })
                : Response.json({ edges: [], pageInfo: {} }),
        ),
    );
    const request = new Request('http://localhost/admin/validation', {
        headers: { cookie: 'merix_at=token' },
    });
    Reflect.set(request, Symbol.for('astro.clientAddress'), '203.0.113.7');
    const container = await AstroContainer.create();
    const html = await (
        await container.renderToResponse(Validation, {
            request,
            locals: { locale: 'vi' } as unknown as App.Locals,
        })
    ).text();
    expect(html).toContain('class="is-warn"');
    expect(html).not.toContain('Chưa có lần thẩm định nào');
});
