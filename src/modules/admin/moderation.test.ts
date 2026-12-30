/** Render thật `/admin/moderation` và `/admin/protected` với backend giả. */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));

import Moderation from '../../pages/admin/moderation.astro';
import Protected from '../../pages/admin/protected.astro';
import type { CasePage, CaseView } from '../../community/types';
import { decisionInput, possibleActions } from './moderation';

type Over = Omit<Partial<CaseView>, 'owner' | 'target'> & {
    owner?: Partial<CaseView['owner']>;
    target?: Partial<CaseView['target']>;
};
const report = (over: Partial<CaseView['reports'][number]> = {}) => ({
    reporter: { handle: 'lan', displayName: 'Lan Phạm' },
    rule: 'SCAM' as const,
    note: 'Hứa lãi chắc chắn',
    at: '2026-12-29T02:00:00Z',
    snapshot: 'Sóng lớn 1.0.0\nMô tả cũ',
    ...over,
});
const view = ({ owner, target, ...over }: Over = {}): CaseView => ({
    caseId: '41',
    targetKind: 'INDICATOR',
    closedAt: null,
    reportCount: 3,
    lastReportedAt: '2026-12-29T02:00:00Z',
    owner: {
        handle: 'binh',
        displayName: 'Bình Trần',
        createdAt: '2026-12-01T02:00:00Z',
        locked: false,
        lockedByAdmin: false,
        staff: false,
        ...owner,
    },
    target: {
        label: 'Sóng lớn',
        text: 'Mô tả mới',
        href: '/indicator/song_lon',
        hidden: false,
        hiddenByAdmin: false,
        visibility: 'OPEN',
        version: '1.0.0',
        ...target,
    },
    reports: [report()],
    decisions: [],
    recentLikers: [],
    copies: [],
    ...over,
});
const decision = (over: Partial<CaseView['decisions'][number]> = {}) => ({
    decisionId: '77',
    moderator: { handle: 'mai', displayName: 'Mai Lê' },
    action: 'DISMISS' as const,
    rule: null,
    note: 'Đã xem',
    at: '2026-12-29T03:00:00Z',
    ...over,
});

interface Answer {
    status: number;
    body: unknown;
    headers?: Record<string, string>;
}
interface Setup {
    open?: CaseView[] | Answer;
    closed?: CaseView[] | Answer;
    nextBefore?: string;
    domains?: unknown;
    decide?: Answer;
    change?: Answer;
    path?: string;
    roles?: string[];
    locale?: 'vi' | 'en';
    self?: string;
}
let calls: { sent: string; body: any }[] = [];
afterEach(() => vi.unstubAllGlobals());

const reply = ({ status, body, headers }: Answer) =>
    status === 204
        ? new Response(null, { status })
        : typeof body === 'string'
          ? new Response(body, { status, headers })
          : Response.json(body, { status, headers });

async function render(
    component: Parameters<AstroContainer['renderToResponse']>[0],
    path: string,
    form: Record<string, string> | null,
    setup: Setup,
) {
    const request = new Request(`http://localhost${path}`, {
        method: form ? 'POST' : 'GET',
        headers: { cookie: 'merix_at=token', origin: 'http://localhost' },
        body: form && new URLSearchParams(form),
    });
    Reflect.set(request, Symbol.for('astro.clientAddress'), '203.0.113.7');
    const container = await AstroContainer.create();
    const res = await container.renderToResponse(component, {
        request,
        locals: {
            locale: setup.locale ?? 'vi',
            user: { id: 1, email: 'toi@b.test', roles: setup.roles ?? ['moderator'] },
            profile: { handle: setup.self ?? 'mai', displayName: 'Mai Lê' },
            csrfToken: 'csrf',
        } as unknown as App.Locals,
    });
    const html = (await res.text())
        .replace(/\s+data-astro-[\w-]+(="[^"]*")?/g, '')
        .replace(/<!--[\s\S]*?-->/g, '')
        // Thanh đầu trang và thanh dưới dùng chung: các ca ở đây nói về khu quản trị.
        .replace(/<header class="top">[\s\S]*?<\/header>/, '')
        .replace(/<nav class="tabbar"[\s\S]*?<\/nav>/, '');
    return { res, html, text: words(html) };
}

/** Chữ người đọc thấy. */
const words = (html: string) =>
    html
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .replace(/ ([.,:)])/g, '$1');

function page(form: Record<string, string> | null, setup: Setup = {}) {
    calls = [];
    const list = (cases: CaseView[] | Answer = []) =>
        Array.isArray(cases)
            ? Response.json({ cases, nextBefore: setup.nextBefore ?? null } satisfies CasePage)
            : reply(cases);
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            const path = url.replace('http://backend.test/api/v1/moderation/', '');
            calls.push({
                sent: `${init.method} ${path}`,
                body: init.body ? JSON.parse(String(init.body)) : undefined,
            });
            if (path === 'decisions')
                return reply(setup.decide ?? { status: 200, body: view({ closedAt: 'now' }) });
            if (path.startsWith('blocked-domains/'))
                return reply(setup.change ?? { status: 204, body: null });
            if (path === 'blocked-domains') return Response.json(setup.domains ?? []);
            return list(path.includes('state=closed') ? setup.closed : setup.open);
        }),
    );
    return render(Moderation, setup.path ?? '/admin/moderation', form, setup);
}
const decided = () => calls.filter((c) => c.sent === 'POST decisions').map((c) => c.body);
/** Các nút quyết định, theo thứ tự. */
const buttons = (html: string) =>
    [...html.matchAll(/<button[^>]*name="action"[^>]*value="([A-Z]+)"/g)].map((m) => m[1]);
const alertOf = (html: string) =>
    words(/<div[^>]*role="alert"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '').trim();
const statusOf = (html: string) =>
    words(/<div[^>]*role="status"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? '').trim();
const noteIn = (html: string) =>
    /<textarea[^>]*name="note"[^>]*>([\s\S]*?)<\/textarea>/.exec(html)?.[1];

const act = (action: string, over: Record<string, string> = {}) => ({
    caseId: '41',
    lastDecisionId: '',
    rule: '',
    note: '',
    action,
    ...over,
});
const form = (values: Record<string, string>) => {
    const data = new FormData();
    for (const [name, value] of Object.entries(values)) data.set(name, value);
    return data;
};

describe('decisionInput', () => {
    it('hide and lock need a rule', () => {
        for (const action of ['HIDE', 'LOCK'])
            for (const rule of ['', 'BAD', 'constructor'])
                expect(decisionInput(form(act(action, { rule, confirm: 'on' })))).toEqual({
                    errors: { rule: 'moderation.ruleMissing' },
                });
        for (const action of ['RESTORE', 'UNLOCK', 'DISMISS'])
            // Luật còn chọn từ trước không được ghi thành lý do của việc khôi phục.
            expect(decisionInput(form(act(action, { rule: 'SCAM' })))).toEqual({
                input: { caseId: '41', action, rule: null, note: '', lastDecisionId: null },
            });
        expect(
            decisionInput(
                form(act('HIDE', { rule: 'SCAM', note: ' Một\r\nhai ', lastDecisionId: '77' })),
            ),
        ).toEqual({
            input: {
                caseId: '41',
                action: 'HIDE',
                rule: 'SCAM',
                note: 'Một\nhai',
                lastDecisionId: '77',
            },
        });
    });

    it('locking needs the confirmation', () => {
        const typed = act('LOCK', { rule: 'SPAM' });
        expect(decisionInput(form(typed))).toEqual({
            errors: { confirm: 'moderation.confirmMissing' },
        });
        expect(decisionInput(form({ ...typed, confirm: 'on' }))).toMatchObject({
            input: { action: 'LOCK', rule: 'SPAM' },
        });
        // Thiếu cả hai thì nói cả hai trong một lần.
        expect(decisionInput(form(act('LOCK')))).toEqual({
            errors: { rule: 'moderation.ruleMissing', confirm: 'moderation.confirmMissing' },
        });
    });

    it('Enter without a pressed button decides nothing', () => {
        expect(decisionInput(form(act('', { rule: 'SPAM', confirm: 'on' })))).toEqual({
            errors: { form: 'moderation.actionMissing' },
        });
    });

    it('checks the note like the backend', () => {
        const noteError = (note: string) => {
            const got = decisionInput(form(act('DISMISS', { note })));
            return 'errors' in got ? got.errors.note : null;
        };
        expect(noteError('ậ'.repeat(500))).toBeNull();
        expect(noteError('😀'.repeat(500))).toBeNull();
        expect(noteError('ậ'.repeat(501))).toBe('moderation.noteTooLong');
        for (const link of ['xem https://a.vn', 'WWW.a.vn', 'ｗｗｗ．a.vn'])
            expect(noteError(link), link).toBe('moderation.noteLinks');
        expect(noteError('a\u{202e}b')).toBe('moderation.noteHidden');
    });

    it('refuses what the page never sends', () => {
        for (const bad of [
            act('DELETE'),
            act('DISMISS', { caseId: '0' }),
            act('DISMISS', { caseId: '4/../5' }),
            act('DISMISS', { lastDecisionId: 'x' }),
            {},
        ])
            expect(decisionInput(form(bad as Record<string, string>))).toEqual({
                errors: { form: 'moderation.invalid' },
            });
    });
});

describe('/admin/moderation', () => {
    it('a refused decision keeps the note', async () => {
        const note = 'Ghi chú </textarea><i> dài';
        const { html } = await page(act('HIDE', { note }), { open: [view()] });
        expect(decided()).toEqual([]);
        expect(alertOf(html)).toBe('Chọn một luật trước khi ẩn hoặc khoá.');
        expect(noteIn(html)).toBe('Ghi chú &lt;/textarea&gt;&lt;i&gt; dài');
        expect(html).toMatch(/<select[^>]*name="rule"[^>]*aria-invalid="true"/);
        expect(html).toMatch(/<select[^>]*aria-describedby="form-error"/);

        const refused = async (status: number, code: string, headers?: Record<string, string>) => {
            const { html } = await page(act('HIDE', { note: 'Giữ lại', rule: 'SCAM' }), {
                open: [view()],
                decide: { status, body: { code, message: 'raw words' }, headers },
            });
            expect(html).not.toContain('raw words');
            expect(noteIn(html), code).toBe('Giữ lại');
            expect(html, code).toMatch(/<option value="SCAM" selected/);
            expect(html).not.toContain('Đã ghi quyết định');
            return alertOf(html);
        };
        expect(await refused(400, 'LINKS_NOT_ALLOWED')).toBe('Ghi chú không được có liên kết.');
        expect(await refused(400, 'BAD_REQUEST')).toContain('Yêu cầu không hợp lệ');
        expect(await refused(403, 'CANNOT_MODERATE_STAFF')).toContain('Chỉ quản trị viên');
        expect(await refused(403, 'CANNOT_MODERATE_SELF')).toContain('của chính mình');
        expect(await refused(403, 'FORBIDDEN')).toBe('Không đủ quyền.');
        expect(await refused(429, 'RATE_LIMITED', { 'Retry-After': '120' })).toContain('2 phút');
        // Không biết đã ghi hay chưa thì nói ra.
        expect(await refused(500, 'INTERNAL')).toContain('có thể đã được ghi');
    });

    it('an answer that cannot be read is not called saved', async () => {
        for (const body of ['<html>bảo trì</html>', 'null', {}]) {
            const { html } = await page(act('DISMISS', { note: 'Giữ lại' }), {
                open: [view()],
                decide: { status: 200, body },
            });
            expect(html).not.toContain('Đã ghi quyết định');
            expect(alertOf(html)).toContain('có thể đã được ghi');
            expect(noteIn(html)).toBe('Giữ lại');
        }
    });

    it('a changed case shows the new state', async () => {
        const changed = { status: 409, body: { code: 'CASE_CHANGED' } };
        const hidden = view({
            closedAt: '2026-12-29T03:00:00Z',
            target: { hidden: true },
            decisions: [
                decision({
                    action: 'HIDE',
                    rule: 'SPAM',
                    moderator: { handle: 'an', displayName: 'An' },
                }),
            ],
        });
        // Vụ đã sang thẻ kia: vẫn tìm ra.
        const { html, text } = await page(
            act('LOCK', { note: 'Chưa gửi', rule: 'SCAM', confirm: 'on' }),
            {
                open: [view({ caseId: '50' })],
                closed: [hidden],
                decide: changed,
            },
        );
        expect(calls.map((c) => c.sent)).toContain('GET queue?state=closed');
        expect(alertOf(html)).toContain('Người khác vừa quyết định vụ này');
        expect(text).toContain('Đang ẩn');
        expect(text).toContain('An (@an)');
        expect(noteIn(html)).toBe('Chưa gửi');
        expect(html).toMatch(/name="lastDecisionId" value="77"/);
        expect(buttons(html)).toEqual(['RESTORE', 'HIDE', 'LOCK', 'DISMISS']);

        // Không còn nút nào, hay không còn thấy vụ: ghi chú vẫn không mất.
        for (const closed of [[view({ closedAt: '2026-12-29T03:00:00Z' })], []]) {
            const gone = await page(act('HIDE', { note: 'Chưa <gửi>', rule: 'SCAM' }), {
                closed,
                decide: changed,
            });
            expect(noteIn(gone.html)).toBeUndefined();
            expect(gone.text).toContain('Ghi chú bạn đã gõ');
            expect(gone.html).toContain('Chưa &lt;gửi&gt;');
        }
    });

    it('the own decision is recorded, also when the answer says otherwise', async () => {
        // F5, bấm đúp khi không có JavaScript: lần gửi thứ hai gặp quyết định của lần đầu.
        const changed = { status: 409, body: { code: 'CASE_CHANGED' } };
        const lost = { status: 502, body: { code: 'BAD_GATEWAY' } };
        const sent = act('HIDE', { note: 'Một\r\nhai ', rule: 'SCAM', lastDecisionId: '70' });
        const mine = decision({ action: 'HIDE', rule: 'SCAM', note: 'Một\nhai' });
        const closed = (over: Partial<typeof mine> = {}) => [
            view({
                closedAt: '2026-12-29T03:00:00Z',
                target: { hidden: true },
                decisions: [{ ...mine, ...over } as typeof mine, decision({ decisionId: '70' })],
            }),
        ];
        for (const decide of [changed, lost]) {
            const { html, text } = await page(sent, { closed: closed(), decide });
            expect(statusOf(html)).toBe('Đã ẩn. Đã ghi quyết định.');
            expect(html).not.toContain('role="alert"');
            expect(text).toContain('Vụ vừa xử lý');
            // Ghi chú của lượt ẩn không được thành ghi chú của lượt khôi phục.
            expect(noteIn(html)).toBe('');
        }
        const other = { handle: 'an', displayName: 'An' };
        const elsewhere = 'Bạn đã quyết định vụ này ở một thẻ khác.';
        for (const [over, says] of [
            [{ moderator: other }, 'Người khác vừa quyết định'],
            [{ decisionId: '70' }, 'Người khác vừa quyết định'],
            [{ action: 'LOCK' }, elsewhere],
            [{ rule: 'SPAM' }, elsewhere],
            [{ note: 'Khác' }, elsewhere],
        ] as const) {
            const { html } = await page(sent, { closed: closed(over as never), decide: changed });
            expect(html, JSON.stringify(over)).not.toContain('role="status"');
            expect(alertOf(html), JSON.stringify(over)).toContain(says);
            expect(noteIn(html)).toBe('Một\r\nhai ');
        }
        // Không đọc lại được vụ: không nói ghi chú đã hay chưa được ghi.
        const unknown = await page(sent, { decide: lost });
        expect(unknown.text).toContain('Ghi chú bạn đã gõ Một hai');
    });

    it('a saved decision is confirmed and its case stays in view', async () => {
        const done = view({
            closedAt: '2026-12-29T03:00:00Z',
            target: { hidden: true },
            decisions: [decision({ action: 'HIDE', rule: 'COPIED' })],
            copies: [
                { slug: 'song_lon_2', name: 'Sóng lớn 2' },
                { slug: 'hull_dep', name: 'Hull <đẹp>' },
            ],
        });
        const { res, html, text } = await page(
            act('HIDE', { rule: 'COPIED', note: 'Chép của An' }),
            { open: [view({ caseId: '50' })], decide: { status: 200, body: done } },
        );
        expect(decided()).toEqual([
            {
                caseId: '41',
                action: 'HIDE',
                rule: 'COPIED',
                note: 'Chép của An',
                lastDecisionId: null,
            },
        ]);
        expect(statusOf(html)).toBe('Đã ẩn. Đã ghi quyết định.');
        expect(res.headers.get('Cache-Control')).toBe('no-store');
        // Các bản khác cùng công thức của người này.
        expect(text).toContain('cùng công thức');
        expect(html).toContain('href="/indicator/song_lon_2"');
        expect(html).toContain('Hull &lt;đẹp&gt;');
        // Ghi xong thì ô nhập trống.
        expect(noteIn(html)).toBe('');
        expect(buttons(html)).toEqual(['RESTORE', 'HIDE', 'LOCK', 'DISMISS']);
    });

    it('after a lock the notice says how long open pages keep working', async () => {
        const { html } = await page(act('LOCK', { rule: 'SPAM', confirm: 'on' }), {
            decide: {
                status: 200,
                body: view({ closedAt: '2026-12-29T03:00:00Z', owner: { locked: true } }),
            },
        });
        expect(statusOf(html)).toContain('Đã khoá tài khoản.');
        expect(statusOf(html)).toContain('thêm tối đa 15 phút');
        expect(buttons(html)).toEqual(['UNLOCK']);
    });

    it('after a take-over the notice speaks of the unlock, not of a sign-out', async () => {
        const roles = ['admin'];
        const before = await page(null, { open: [view({ owner: { locked: true } })], roles });
        expect(before.html).toContain('name="takeOver"');
        expect(before.text).toContain('Khoá lại thì không gửi thư');
        const { html } = await page(act('LOCK', { rule: 'SPAM', confirm: 'on', takeOver: '1' }), {
            roles,
            decide: {
                status: 200,
                body: view({
                    closedAt: '2026-12-29T03:00:00Z',
                    owner: { locked: true, lockedByAdmin: true },
                }),
            },
        });
        expect(statusOf(html)).toBe(
            'Đã khoá tài khoản. Đã ghi quyết định. ' +
                'Từ giờ chỉ quản trị viên mở khoá được tài khoản này.',
        );
        expect((await page(null, { open: [view()], roles })).html).not.toContain('takeOver');
    });

    it('what an administrator hid is restored by an administrator', async () => {
        const over = { target: { hidden: true, hiddenByAdmin: true } };
        const says = 'Quản trị viên đã ẩn nội dung này, nên chỉ quản trị viên khôi phục được.';
        const moderator = await page(null, { open: [view(over)] });
        expect(buttons(moderator.html)).toEqual(['LOCK', 'DISMISS']);
        expect(moderator.text).toContain(says);
        const admin = await page(null, { open: [view(over)], roles: ['admin'] });
        expect(buttons(admin.html)).toEqual(['RESTORE', 'LOCK', 'DISMISS']);
        expect(admin.text).not.toContain(says);
        // Khoá và ẩn đều do quản trị viên: nói cả hai.
        const both = await page(null, {
            open: [view({ ...over, owner: { locked: true, lockedByAdmin: true } })],
        });
        expect(buttons(both.html)).toEqual(['DISMISS']);
        expect(both.text).toContain(says);
        expect(both.text).toContain('Quản trị viên đã khoá tài khoản này');
        const refused = await page(act('RESTORE'), {
            open: [view({ target: { hidden: true } })],
            decide: { status: 403, body: { code: 'HIDDEN_BY_ADMIN' } },
        });
        expect(alertOf(refused.html)).toBe(says);
    });

    it('a hostile snapshot stays text', async () => {
        const { html, text } = await page(null, {
            open: [
                view({
                    owner: { displayName: 'Bì\u{202e}nh' },
                    reports: [
                        report({
                            note: '<img src=x onerror=alert(1)>',
                            snapshot: '<script>alert(2)</script>\nhttps://bay.test/x \u{202e}gpj',
                        }),
                    ],
                }),
            ],
        });
        expect(html).toContain('&lt;script&gt;alert(2)&lt;/script&gt;');
        expect(html).not.toContain('<script>alert(2)');
        expect(html).not.toContain('<img src=x');
        // Không thành liên kết: người kiểm duyệt không bấm nhầm.
        expect(html).not.toContain('href="https://bay.test');
        expect(text).toContain('https://bay.test/x');
        expect(html).not.toContain('\u{202e}');
    });

    it('a snapshot is shown once, and only when it differs from now', async () => {
        const same = 'Sóng lớn 1.0.0\nMô tả mới';
        const { text } = await page(null, {
            open: [
                view({
                    reports: [
                        report({ snapshot: same }),
                        report(),
                        report(),
                        report({ snapshot: null }),
                    ],
                }),
            ],
        });
        expect(text.split('Nội dung lúc báo cáo')).toHaveLength(2);
        expect(text).toContain('Mô tả cũ');
        // Bản chụp của bình luận mang tên người viết, không mang tên chỉ báo.
        const comment = await page(null, {
            open: [
                view({
                    targetKind: 'COMMENT',
                    target: { text: 'Mua ngay', version: null, visibility: null },
                    reports: [report({ snapshot: 'Bình Trần\nMua ngay' })],
                }),
            ],
        });
        expect(comment.text).not.toContain('Nội dung lúc báo cáo');
    });

    it('no email and no source appear', async () => {
        const odd = view({
            owner: { email: 'binh@rieng.test' } as never,
            target: { source: 'bi_mat = close * 2' } as never,
            recentLikers: [
                {
                    handle: 'cuong',
                    displayName: 'Cường',
                    createdAt: '2026-12-28T02:00:00Z',
                    likedAt: '2026-12-29T02:00:00Z',
                    email: 'cuong@rieng.test',
                } as never,
            ],
        });
        const { html, text } = await page(null, { open: [odd] });
        expect(text).toContain('Cường (@cuong)');
        expect(text).toMatch(/Tài khoản tạo ngày .*2026/);
        expect(html).not.toContain('@rieng.test');
        expect(html).not.toContain('bi_mat');
        expect(html).not.toContain('toi@b.test');
    });

    it('a protected indicator says its formula cannot be seen', async () => {
        const open = [view({ target: { visibility: 'PROTECTED' } })];
        const says = 'Công thức ẩn. Người kiểm duyệt không xem được.';
        const moderator = await page(null, { open });
        expect(moderator.text).toContain(says);
        expect(moderator.html).not.toContain('href="/admin/protected"');
        const admin = await page(null, { open, roles: ['admin'] });
        expect(admin.text).toContain(says);
        expect(words(/<main[\s\S]*<\/main>/.exec(admin.html)![0])).toContain('Đọc công thức ẩn');
        expect((await page(null, { open: [view()] })).text).not.toContain('Công thức ẩn');
    });

    it('only possible actions have buttons', async () => {
        const viewer = { admin: false, handle: 'mai' };
        const closedAt = '2026-12-29T03:00:00Z';
        const cases: [string, Over, string[]][] = [
            ['open', {}, ['HIDE', 'LOCK', 'DISMISS']],
            ['hidden', { target: { hidden: true } }, ['RESTORE', 'LOCK', 'DISMISS']],
            ['owner locked', { owner: { locked: true } }, ['HIDE', 'UNLOCK', 'DISMISS']],
            ['account', { targetKind: 'USER' }, ['HIDE', 'LOCK', 'DISMISS']],
            [
                'deleted comment',
                { targetKind: 'COMMENT', target: { text: '' } },
                ['LOCK', 'DISMISS'],
            ],
            [
                'deleted comment, hidden',
                { targetKind: 'COMMENT', target: { text: '', hidden: true } },
                ['LOCK', 'DISMISS'],
            ],
            ['closed', { closedAt }, []],
            ['closed, hidden', { closedAt, target: { hidden: true } }, ['RESTORE']],
            ['closed, locked', { closedAt, owner: { locked: true } }, ['UNLOCK']],
            ['staff', { owner: { staff: true } }, []],
            ['own', { owner: { handle: 'mai' } }, []],
        ];
        for (const [name, over, actions] of cases)
            expect(possibleActions(view(over), viewer), name).toEqual(actions);
        expect(
            possibleActions(view({ owner: { staff: true } }), { ...viewer, admin: true }),
        ).toEqual(['HIDE', 'LOCK', 'DISMISS']);

        const { html } = await page(null, { open: [view()] });
        expect(buttons(html)).toEqual(['HIDE', 'LOCK', 'DISMISS']);
        expect(html).toContain('Tôi hiểu tài khoản này sẽ bị đăng xuất và mọi nội dung sẽ ẩn');
        // Enter trong ô đánh dấu bấm nút gửi đầu tiên: nút đó không được là một quyết định.
        expect(
            /<button[^>]*>/.exec(/<form[^>]*data-case[\s\S]*?<\/form>/.exec(html)![0])![0],
        ).toMatch(/name="action" value="" hidden/);
        const closed = await page(null, {
            path: '/admin/moderation?state=closed',
            closed: [view({ closedAt, owner: { locked: true } })],
        });
        expect(buttons(closed.html)).toEqual(['UNLOCK']);
        expect(closed.html).not.toContain('name="confirm"');
        const staff = await page(null, { open: [view({ owner: { staff: true } })] });
        expect(buttons(staff.html)).toEqual([]);
        expect(staff.text).toContain('Chỉ quản trị viên quyết định được');
        const own = await page(null, { open: [view({ owner: { handle: 'mai' } })] });
        expect(own.text).toContain('Bạn không quyết định được về nội dung của chính mình.');
    });

    it('an account locked by an administrator is unlocked by an administrator', async () => {
        const locked = view({
            closedAt: '2026-12-29T03:00:00Z',
            owner: { locked: true, lockedByAdmin: true },
            target: { hidden: true },
        });
        const says = 'Quản trị viên đã khoá tài khoản này, nên chỉ quản trị viên mở khoá được.';
        const setup = { path: '/admin/moderation?state=closed', closed: [locked] };
        const moderator = await page(null, setup);
        expect(buttons(moderator.html)).toEqual(['RESTORE']);
        expect(moderator.text).toContain(says);
        const admin = await page(null, { ...setup, roles: ['admin'] });
        expect(buttons(admin.html)).toEqual(['RESTORE', 'UNLOCK']);
        expect(admin.text).not.toContain(says);
        const refused = await page(act('UNLOCK', { note: 'Giữ lại' }), {
            open: [view({ owner: { locked: true } })],
            decide: { status: 403, body: { code: 'LOCKED_BY_ADMIN' } },
        });
        expect(alertOf(refused.html)).toBe(says);
        expect(noteIn(refused.html)).toBe('Giữ lại');
    });

    it("an administrator takes over a moderator's lock", async () => {
        const over = { owner: { locked: true } };
        const admin = await page(null, { open: [view(over)], roles: ['admin'] });
        expect(buttons(admin.html)).toEqual(['HIDE', 'LOCK', 'UNLOCK', 'DISMISS']);
        expect(admin.text).toContain('Tôi hiểu: sau khi tôi khoá, chỉ quản trị viên mở khoá được');
        expect(admin.text).not.toContain('sẽ bị đăng xuất');
        const viewer = { admin: true, handle: 'mai' };
        const own = { owner: { locked: true, lockedByAdmin: true } };
        expect(possibleActions(view(own), viewer)).toEqual(['HIDE', 'UNLOCK', 'DISMISS']);
        const closed = view({ ...over, closedAt: '2026-12-29T03:00:00Z' });
        expect(possibleActions(closed, viewer)).toEqual(['UNLOCK']);
    });

    it('a case kept at the top still counts as waiting', async () => {
        const { text } = await page(act('HIDE'), { open: [view()] });
        expect(text).not.toContain('Không có vụ nào đang chờ');
        expect(text).toContain('Vụ bạn đang xử lý');
        expect(text).not.toContain('Vụ vừa xử lý');
    });

    it('links only where a page exists, on this site', async () => {
        const comment = { targetKind: 'COMMENT' as const };
        for (const href of ['//evil.vn/x', '/\\evil.vn', 'https://evil.vn'])
            expect((await page(null, { open: [view({ target: { href } })] })).html).not.toContain(
                'evil.vn',
            );
        const { html, text } = await page(null, {
            open: [view({ ...comment, owner: { locked: true } })],
        });
        expect(text).toContain('Bình luận dưới chỉ báo Sóng lớn');
        expect(text).toContain('Bình Trần (@binh)');
        expect(html).not.toContain('href="/u/binh"');
    });

    it('a long name in the copies wraps', async () => {
        const copies = [{ slug: 'dai', name: 'x'.repeat(60) }];
        const { html } = await page(null, {
            open: [view({ target: { hidden: true }, copies })],
        });
        expect(html).toMatch(/<li class="break-words">\s*<a[^>]*href="\/indicator\/dai"/);
    });

    it('has a tab for each state and links to the next page', async () => {
        const { html, text } = await page(null, {
            path: '/admin/moderation?state=closed&before=40',
            nextBefore: '21',
        });
        expect(calls.map((c) => c.sent)).toContain('GET queue?state=closed&before=40');
        expect(html).toMatch(/href="\/admin\/moderation\?state=closed"[^>]*aria-current="page"/);
        expect(html).toMatch(/href="\/admin\/moderation\?state=closed&(amp;|#38;)?before=21"/);
        expect(text).toContain('Chưa có vụ nào đã đóng.');
        await page(null, { path: '/admin/moderation?state=x&before=1%26state%3Dclosed' });
        expect(calls.map((c) => c.sent)).toContain('GET queue?state=open');
        const english = await page(null, { locale: 'en', open: [view()] });
        expect(english.html).toContain('href="/en/indicator/song_lon"');
        expect(english.text).toContain('People who reported it: 3');
    });

    it('a list that cannot be read is an error, not an empty list', async () => {
        for (const body of ['null', {}, { cases: null }, { cases: [{}] }, 'x']) {
            const { text } = await page(null, { open: { status: 200, body } });
            expect(text).toContain('Chưa tải được danh sách. Tải lại trang để thử lại.');
            expect(text).not.toContain('Không có vụ nào đang chờ');
        }
        const { text } = await page(null, { domains: {} });
        expect(text).toContain('Chưa tải được danh sách tên miền.');
        expect(text).not.toContain('Chưa chặn tên miền nào');
        const forbidden = await page(null, {
            open: { status: 403, body: { code: 'FORBIDDEN' } },
        });
        expect(forbidden.text).toContain('Không đủ quyền.');
        const out = await page(null, { open: { status: 401, body: { code: 'UNAUTHORIZED' } } });
        expect(out.res.status).toBe(303);
        expect(out.res.headers.get('Location')).toContain('/account/sign-in?');
    });

    it('blocks and unblocks domains', async () => {
        const { html } = await page(null, { domains: ['bit.ly', 't.me'] });
        expect(html).toContain('aria-label="Bỏ chặn t.me"');
        expect(html).toMatch(/aria-describedby="domains-shared"/);
        expect(/id="domains-shared"[^>]*>([^<]*)/.exec(html)![1]!.trim()).toBe(
            'Nếu nhiều người dùng chung tên miền này, như github.io hay google.com, thì trang của ' +
                'mọi người ở đó đều bị chặn.',
        );
        const added = await page({ action: 'block', domain: 'https://T.me/x' });
        expect(calls[0]!.sent).toBe('PUT blocked-domains/t.me');
        expect(statusOf(added.html)).toBe('Đã chặn t.me.');
        const removed = await page({ action: 'unblock', domain: 't.me' });
        expect(calls[0]!.sent).toBe('DELETE blocked-domains/t.me');
        expect(statusOf(removed.html)).toBe('Đã bỏ chặn t.me.');

        const invalid =
            'Tên miền không hợp lệ. Hãy nhập đủ tên bằng chữ Latinh không dấu, như bit.ly, ' +
            'không chỉ phần đuôi chung như com.vn.';
        const local = await page({ action: 'block', domain: '"sai' });
        expect(calls.some((c) => c.sent.startsWith('PUT'))).toBe(false);
        expect(alertOf(local.html)).toBe(invalid);
        expect(local.html).toMatch(/name="domain"[^>]*value="(&#34;|&quot;)sai"/);
        const remote = await page(
            { action: 'block', domain: 'đ.com' },
            { change: { status: 400, body: { code: 'DOMAIN_INVALID' } } },
        );
        expect(alertOf(remote.html)).toBe(invalid);
        const lost = await page(
            { action: 'block', domain: 't.me' },
            { change: { status: 200, body: '<html>' } },
        );
        expect(lost.html).not.toContain('Đã chặn');
        expect(alertOf(lost.html)).toBeTruthy();
    });

    it("a moderator's menu has one item", async () => {
        const menu = (html: string) =>
            [...html.matchAll(/<nav[\s\S]*?<\/nav>/g)]
                .flatMap(([nav]) => [...nav.matchAll(/href="([^"]+)"/g)])
                .map((m) => m[1])
                .filter((href) => !href!.includes('?'));
        expect(menu((await page(null)).html)).toEqual(['/admin/moderation']);
        const admin = menu((await page(null, { roles: ['admin'] })).html);
        expect(admin).toContain('/admin/moderation');
        expect(admin).toContain('/admin/users');
    });
});

it('a ledger row without an indicator is readable', async () => {
    const row = { sequence: 9, at: '2026-12-29T02:00:00Z', actor: 'mai', versionId: null };
    const items = [
        {
            ...row,
            action: 'MODERATION',
            slug: null,
            version: null,
            detail: {
                caseId: 41,
                decisionId: 77,
                action: 'LOCK',
                targetKind: 'USER',
                targetId: 5,
                accountId: 5,
                account: 'binh',
                rule: 'SCAM',
                note: 'SPAM',
            },
        },
        {
            ...row,
            action: 'ACCOUNT_LOCK_CHANGED',
            slug: null,
            version: null,
            detail: { accountId: 5, account: 'binh', state: 'LOCKED', actorRole: 'moderator' },
        },
        {
            ...row,
            action: 'ACCOUNT_ROLE_CHANGED',
            slug: null,
            version: null,
            detail: { accountId: 5, account: 'binh', from: 'user', to: 'moderator' },
        },
        {
            ...row,
            action: 'BLOCKED_DOMAIN_CHANGED',
            slug: null,
            version: null,
            detail: { domain: 'bit.ly', state: 'BLOCKED' },
        },
    ];
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => Response.json({ items, intact: true, nextBefore: null })),
    );
    const { text } = await render(Protected, '/admin/protected', null, { roles: ['admin'] });
    for (const line of [
        'Quyết định kiểm duyệt',
        'Khoá hoặc mở khoá tài khoản',
        'Đổi vai trò tài khoản',
        'Không thuộc chỉ báo nào',
        'Quyết định: Đã khoá tài khoản',
        'Đối tượng: Tài khoản',
        'Luật: Lừa đảo',
        // Chữ người kiểm duyệt gõ thì giữ nguyên, dù trùng một mã.
        'Ghi chú: SPAM',
        'Trạng thái: Đã khoá',
        'Vai trò của người làm: Kiểm duyệt',
        'Vai trò cũ: Người dùng',
        'Vai trò mới: Kiểm duyệt',
        'Chặn hoặc bỏ chặn tên miền',
        'Tên miền: bit.ly',
        'Trạng thái: Đã chặn',
        'Tài khoản: binh',
    ])
        expect(text).toContain(line);
    expect(text).not.toMatch(/\bnull\b|undefined|[a-z][A-Z]\w+: /);
});
