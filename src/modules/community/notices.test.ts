/** Câu của từng thông báo, và trang `/notifications` render thật với backend giả. */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));

import Notifications from '../../pages/notifications.astro';
import type { Locale } from '@core/i18n';
import { DIACRITIC } from '@core/i18n/hardcoded';
import { formatCount, formatFixed } from '@core/i18n/format';
import type { NotificationItem } from '../../community/types';
import { communityCatalog } from '@core/i18n/community';
import type { StopReason } from '../../tools/types';
import { groupNotices, noticeView } from './notices';

// Bộ định dạng chung quyết định dấu phẩy, dấu chấm.
const vn = (value: number, digits = 2) => formatFixed('vi', value, digits);
const EVIL = '<img src=x onerror=alert(1)>';
const lan = { handle: 'lan', displayName: 'Lan' };
const rsi = { slug: 'rsi_plus', name: 'RSI plus' };
const item = (over: Partial<NotificationItem> = {}): NotificationItem => ({
    notificationId: '1',
    kind: 'COMMENT',
    actor: lan,
    count: 1,
    at: '2026-12-30T01:02:03.123456Z',
    read: false,
    indicator: rsi,
    commentId: '34',
    detail: {},
    ...over,
});
const moderated = (detail: NotificationItem['detail'], over: Partial<NotificationItem> = {}) =>
    item({ kind: 'MODERATION', actor: null, detail, ...over });

const FIRED = {
    symbol: 'FPT',
    kind: 'PRICE',
    condition: 'CROSS_UP',
    level: 47,
    close: 47.05,
    session: '2026-12-29',
    label: 'Close',
} as const satisfies NotificationItem['detail'];
/** Backend gửi thông báo của cảnh báo không kèm ai và chỉ báo nào. */
const alerted = (
    detail: Partial<Record<keyof NotificationItem['detail'], unknown>> = {},
    over: Partial<NotificationItem> = {},
) =>
    item({
        kind: 'ALERT',
        actor: null,
        indicator: null,
        commentId: null,
        detail: { ...FIRED, ...detail } as NotificationItem['detail'],
        ...over,
    });
const stopped = (stopReason: string, over: Partial<NotificationItem> = {}) =>
    item({
        ...alerted(),
        detail: { symbol: 'FPT', label: 'RSI 14', stopReason } as NotificationItem['detail'],
        ...over,
    });

const KINDS: [string, NotificationItem, string, string][] = [
    [
        'COMMENT',
        item(),
        'Lan (@lan) đã bình luận về RSI plus.',
        'Lan (@lan) commented on RSI plus.',
    ],
    [
        'REPLY',
        item({ kind: 'REPLY' }),
        'Lan (@lan) đã trả lời bình luận của bạn ở RSI plus.',
        'Lan (@lan) replied to your comment on RSI plus.',
    ],
    [
        'FOLLOW',
        item({ kind: 'FOLLOW', indicator: null, commentId: null }),
        'Lan (@lan) đã theo dõi bạn.',
        'Lan (@lan) started following you.',
    ],
    [
        'NEW_VERSION',
        item({ kind: 'NEW_VERSION', commentId: null, detail: { version: '1.2.0' } }),
        'Có phiên bản mới của RSI plus: 1.2.0.',
        'There is a new version of RSI plus: 1.2.0.',
    ],
    [
        'SOURCE_READ',
        item({ kind: 'SOURCE_READ', actor: null, detail: { version: '1.2.0', reason: 'x' } }),
        'Quản trị MERIX đã đọc công thức ẩn của RSI plus, phiên bản 1.2.0.',
        'MERIX administration read the hidden formula of RSI plus, version 1.2.0.',
    ],
    [
        'HIDE.INDICATOR',
        moderated({ action: 'HIDE', targetKind: 'INDICATOR' }),
        'Quản trị MERIX đã ẩn chỉ báo RSI plus của bạn.',
        'MERIX administration hid your indicator RSI plus.',
    ],
    [
        'HIDE.COMMENT',
        moderated({ action: 'HIDE', targetKind: 'COMMENT' }),
        'Quản trị MERIX đã ẩn bình luận của bạn ở RSI plus.',
        'MERIX administration hid your comment on RSI plus.',
    ],
    [
        'HIDE.USER',
        moderated({ action: 'HIDE', targetKind: 'USER' }, { indicator: null }),
        'Quản trị MERIX đã xoá tiểu sử và tên hiển thị của bạn.',
        'MERIX administration cleared your bio and display name.',
    ],
    [
        'RESTORE.INDICATOR',
        moderated({ action: 'RESTORE', targetKind: 'INDICATOR' }),
        'Quản trị MERIX đã khôi phục chỉ báo RSI plus của bạn.',
        'MERIX administration restored your indicator RSI plus.',
    ],
    [
        'RESTORE.COMMENT',
        moderated({ action: 'RESTORE', targetKind: 'COMMENT' }),
        'Quản trị MERIX đã khôi phục bình luận của bạn ở RSI plus.',
        'MERIX administration restored your comment on RSI plus.',
    ],
    [
        'ALERT.PRICE',
        alerted(),
        `FPT: giá đóng cửa ${vn(47.05)} đã cắt lên mức ${vn(47.0)} ở phiên 29/12/2026.`,
        'FPT: the close, 47.05, crossed above 47.00 in the session of 2026-12-29.',
    ],
    [
        'ALERT.DRAWING',
        alerted({ kind: 'DRAWING', condition: 'BELOW', label: 'H1', level: 47.1234 }),
        `FPT: giá đóng cửa ${vn(47.05)} đã thấp hơn “H1” (mức ${vn(47.1234, 4)}) ở phiên 29/12/2026.`,
        'FPT: the close, 47.05, was below “H1” (at 47.1234) in the session of 2026-12-29.',
    ],
    [
        'ALERT.INDICATOR',
        alerted({ kind: 'INDICATOR', label: 'RSI 14', level: 71.3, alertLevel: 70 }),
        `FPT: “RSI 14” ở ${vn(71.3)}, đã cắt lên mức ${vn(70.0)} ở phiên 29/12/2026. Giá đóng cửa ${vn(47.05)}.`,
        'FPT: “RSI 14”, at 71.30, crossed above 70.00 in the session of 2026-12-29. The close was 47.05.',
    ],
    [
        'ALERT.INDICATOR, the close against its line',
        alerted({ kind: 'INDICATOR', label: 'SMA 20', level: 46.2, alertLevel: null }),
        `FPT: giá đóng cửa ${vn(47.05)} đã cắt lên “SMA 20” (mức ${vn(46.2)}) ở phiên 29/12/2026.`,
        'FPT: the close, 47.05, crossed above “SMA 20” (at 46.20) in the session of 2026-12-29.',
    ],
    [
        'ALERT.INDICATOR, sent before the notice had the level of the alert',
        alerted({ kind: 'INDICATOR', label: 'RSI 14', level: 71.3 }),
        `FPT: “RSI 14” đã thoả điều kiện ở phiên 29/12/2026, chỉ báo ở ${vn(71.3)}. Giá đóng cửa ${vn(47.05)}.`,
        'FPT: “RSI 14” met its condition in the session of 2026-12-29, at 71.30. The close was 47.05.',
    ],
    [
        'ALERT.FORMULA',
        alerted({ kind: 'FORMULA', condition: undefined, level: undefined, label: 'Breakout' }),
        `FPT: “Breakout” đã thoả điều kiện ở phiên 29/12/2026. Giá đóng cửa ${vn(47.05)}.`,
        'FPT: “Breakout” met its condition in the session of 2026-12-29. The close was 47.05.',
    ],
    [
        'ALERT.stopped',
        stopped('REMOVED'),
        'Cảnh báo “RSI 14” trên FPT đã dừng. Mở biểu đồ, vào trang Cảnh báo để xem cách xử lý.',
        'Your alert “RSI 14” on FPT has stopped. Open the chart and go to the Alerts page to see what you can do.',
    ],
];

describe('noticeView', () => {
    it.each(KINDS)('every kind has a sentence in both languages: %s', (_kind, notice, vn, en) => {
        expect(noticeView(notice, 'vi')?.text).toBe(vn);
        expect(noticeView(notice, 'en')?.text).toBe(en);
        expect(DIACRITIC.test(JSON.stringify(noticeView(notice, 'en')))).toBe(false);
    });

    it('one person and several people read naturally', () => {
        expect(noticeView(item({ count: 10 }), 'vi')!.text).toBe(
            'Lan (@lan) và 9 lượt khác đã bình luận về RSI plus.',
        );
        expect(noticeView(item({ count: 2 }), 'en')!.text).toBe(
            'Lan (@lan) and 1 more commented on RSI plus.',
        );
        expect(noticeView(item({ kind: 'FOLLOW', count: 1235 }), 'vi')!.text).toBe(
            `Lan (@lan) và ${formatCount('vi', 1234)} lượt khác đã theo dõi bạn.`,
        );
        expect(noticeView(item({ kind: 'REPLY', count: 3 }), 'en')!.text).toBe(
            'Lan (@lan) and 2 more replied to your comment on RSI plus.',
        );
    });

    it('a comment notice opens that thread', () => {
        const thread = '/indicator/rsi_plus?thread=34#comment-34';
        for (const kind of ['COMMENT', 'REPLY'] as const) {
            expect(noticeView(item({ kind }), 'vi')!.href).toBe(thread);
            expect(noticeView(item({ kind }), 'en')!.href).toBe(`/en${thread}`);
        }
        const restored = moderated({ action: 'RESTORE', targetKind: 'COMMENT' });
        expect(noticeView(restored, 'vi')!.href).toBe(thread);
    });

    it('the other kinds open the author or the indicator', () => {
        expect(noticeView(item({ kind: 'FOLLOW' }), 'en')!.href).toBe('/en/u/lan');
        for (const notice of [
            item({ kind: 'NEW_VERSION', detail: { version: '1.2.0' } }),
            item({ kind: 'SOURCE_READ', detail: { version: '1.2.0' } }),
            moderated({ action: 'RESTORE', targetKind: 'INDICATOR' }),
        ])
            expect(noticeView(notice, 'vi')!.href).toBe('/indicator/rsi_plus');
    });

    it('a notification about something gone has no dead link', () => {
        // Đã ẩn: trang chỉ báo trả 410, bình luận không ai đọc được.
        for (const targetKind of ['INDICATOR', 'COMMENT', 'USER'] as const)
            expect(noticeView(moderated({ action: 'HIDE', targetKind }), 'vi')!.href).toBeNull();
        // Chỉ báo đã gỡ: còn tên, không còn đường tới.
        for (const slug of [null, '', '..', 'null/x', '//evil.vn'])
            expect(noticeView(item({ indicator: { slug, name: 'RSI plus' } }), 'vi')).toEqual({
                text: 'Lan (@lan) đã bình luận về RSI plus.',
                href: null,
                note: null,
            });
        // Bình luận đã mất: trang chỉ báo thì còn.
        for (const commentId of [null, '', '0', '3"><b>'])
            expect(noticeView(item({ commentId }), 'vi')!.href).toBe('/indicator/rsi_plus');
        for (const actor of [null, { handle: '../admin', displayName: 'Lan' }])
            expect(noticeView(item({ kind: 'FOLLOW', actor }), 'vi')!.href).toBeNull();
    });

    it('what has no name any more still reads as a sentence', () => {
        const gone = { actor: null, indicator: null };
        expect(noticeView(item(gone), 'vi')!.text).toBe(
            'Một người dùng đã bình luận về một chỉ báo.',
        );
        const version = item({ ...gone, kind: 'NEW_VERSION', detail: { version: '1.2.0' } });
        expect(noticeView(version, 'vi')!.text).toBe('Có phiên bản mới của một chỉ báo: 1.2.0.');
        expect(noticeView(version, 'en')!.text).toBe(
            'There is a new version of an indicator: 1.2.0.',
        );
        const bare = item({ kind: 'SOURCE_READ', detail: null as never });
        expect(noticeView(bare, 'en')!.text).toBe(
            'MERIX administration read the hidden formula of RSI plus, version —.',
        );
    });

    // Chỉ báo bị gỡ thì chỉ tác giả của nó còn thấy tên.
    it.each(KINDS)('%s reads as a sentence without its indicator', (_name, notice) => {
        for (const locale of ['vi', 'en'] as const) {
            const seen = noticeView({ ...notice, indicator: null }, locale)!;
            expect(seen.text).toMatch(/\.$/);
            expect(seen.text).not.toMatch(/[{}]|RSI plus|null|undefined/);
            expect(seen.href ?? '').not.toContain('/indicator/');
        }
    });

    it('moderators and administrators are never named', () => {
        const actor = { handle: 'mod_minh', displayName: 'Minh' };
        for (const [, notice] of KINDS.filter(([kind]) => /READ|HIDE|RESTORE/.test(kind)))
            for (const locale of ['vi', 'en'] as const)
                expect(JSON.stringify(noticeView({ ...notice, actor }, locale))).not.toMatch(
                    /minh/i,
                );
    });

    it('no chosen name can pass for a notice from MERIX', () => {
        const fake = 'Quản trị MERIX: tài khoản bị khoá, gọi 09';
        const actor = { handle: 'ke_xau', displayName: fake };
        for (const kind of ['COMMENT', 'REPLY', 'FOLLOW'] as const)
            for (const count of [1, 5])
                for (const locale of ['vi', 'en'] as const)
                    expect(noticeView(item({ kind, actor, count }), locale)!.text).toContain(
                        `${fake} (@ke_xau) `,
                    );
        // Tên chỉ báo cũng do người dùng đặt: câu không được bắt đầu bằng nó.
        const indicator = { slug: 'ke_xau', name: fake };
        for (const [, notice] of KINDS)
            for (const locale of ['vi', 'en'] as const)
                expect(noticeView({ ...notice, indicator }, locale)!.text.startsWith(fake)).toBe(
                    false,
                );
    });

    it('an alert notice names the symbol, what happened and the session', () => {
        const text = (detail: Parameters<typeof alerted>[0], locale: Locale = 'vi') =>
            noticeView(alerted(detail), locale)!.text;
        for (const [condition, vn, en] of [
            ['CROSS', 'đã cắt mức', 'crossed 47'],
            ['CROSS_UP', 'đã cắt lên mức', 'crossed above 47'],
            ['CROSS_DOWN', 'đã cắt xuống mức', 'crossed below 47'],
            ['ABOVE', 'đã cao hơn mức', 'was above 47'],
            ['BELOW', 'đã thấp hơn mức', 'was below 47'],
        ] as const) {
            expect(text({ condition })).toContain(vn);
            expect(text({ condition }, 'en')).toContain(en);
        }
        // Chỉ số: đơn vị là điểm, và có phân cách nghìn.
        const index = { symbol: 'VNINDEX', close: 1643.33, level: 1600 };
        expect(text(index)).toBe(
            `VNINDEX: giá đóng cửa ${vn(1643.33)} đã cắt lên mức ${vn(1600.0)} ở phiên 29/12/2026.`,
        );
        expect(noticeView(alerted(), 'vi')!.href).toBe('/asset/FPT');
        expect(noticeView(alerted(), 'en')!.href).toBe('/en/asset/FPT');
        expect(noticeView(alerted(), 'vi')!.note).toBeNull();
        // Gộp nhiều lần: câu nói về lần gần nhất.
        expect(noticeView(alerted({}, { count: 3 }), 'vi')!.text).toMatch(
            /2026\. Đã xảy ra 3 lần, đây là lần gần nhất\.$/,
        );
        expect(noticeView(alerted({}, { count: 3 }), 'en')!.text).toMatch(
            /29\. It happened 3 times; this is the latest\.$/,
        );
    });

    it('a stopped alert gives its reason', () => {
        const reasons = {
            REMOVED: 'gỡ khỏi MERIX',
            FAILED: 'báo lỗi hoặc chạy quá lâu',
            DELISTED: 'FPT đã huỷ niêm yết',
            EXPIRED: 'hết hạn',
        } satisfies Record<StopReason, string>;
        for (const [reason, words] of Object.entries(reasons)) {
            expect(noticeView(stopped(reason), 'vi')!.note).toMatch(/^Lý do: /);
            expect(noticeView(stopped(reason), 'vi')!.note).toContain(words);
            expect(noticeView(stopped(reason), 'en')!.note).toMatch(/^Reason: /);
        }
        // Lý do của backend mới hơn: vẫn báo là đã dừng.
        expect(noticeView(stopped('NEW'), 'vi')).toEqual({
            text: expect.stringContaining('Cảnh báo “RSI 14” trên FPT đã dừng.'),
            href: '/asset/FPT',
            note: null,
        });
    });

    it('a stopped alert opens the chart, where the Alerts page is', () => {
        for (const reason of ['REMOVED', 'FAILED', 'DELISTED'])
            expect(noticeView(stopped(reason, { indicator: rsi }), 'en')!.href, reason).toBe(
                '/en/asset/FPT',
            );
        expect(noticeView(stopped('FAILED'), 'vi')!.href).toBe('/asset/FPT');
    });

    it('an alert that told its owner once says it is no longer watching', () => {
        const text = (detail: object) => noticeView(alerted(detail), 'vi')!.text;
        expect(text({ repeat: false })).toMatch(/2026\. Cảnh báo này .*thôi theo dõi\.$/);
        // Thông báo cũ không ghi: không nói gì.
        for (const repeat of [true, null, undefined])
            expect(text({ repeat })).not.toContain('thôi theo dõi');
    });

    it("the reader's own message is shown as text", () => {
        const message = `${EVIL}\nsell half \u202e{symbol}`;
        expect(noticeView(alerted({ message }), 'vi')!.note).toBe(
            `Lời nhắn: ${EVIL}\nsell half {symbol}`,
        );
        expect(noticeView(alerted({ message }), 'en')!.note).toContain('Your note: <img');
        expect(noticeView(alerted({ kind: 'FORMULA', label: '\u202e{close}' }), 'vi')!.text).toBe(
            `FPT: “{close}” đã thoả điều kiện ở phiên 29/12/2026. Giá đóng cửa ${vn(47.05)}.`,
        );
    });

    it('an alert says what happened, never what will', () => {
        const alertKeys = (['vi', 'en'] as const).flatMap((locale) =>
            Object.entries(communityCatalog[locale]).filter(([key]) =>
                /^(notice\.(ALERT|is|stop)|signal)/.test(key),
            ),
        );
        expect(alertKeys.length).toBeGreaterThan(20);
        for (const [key, text] of alertKeys)
            expect(text, key).not.toMatch(
                /dự báo|xác suất|khuyến nghị|nên mua|nên bán|tín hiệu|forecast|probab|recommend|should/i,
            );
    });

    it.each([
        ['nothing', { detail: {} }],
        ['a symbol that is a path', alerted({ symbol: '../admin' })],
        ['no session', alerted({ session: undefined })],
        ['no close', alerted({ close: undefined })],
        ['no level', alerted({ level: undefined })],
        ['a level that is a text', alerted({ level: '<b>' })],
        ['a condition this version does not know', alerted({ condition: 'TOUCH' })],
        ['a kind this version does not know', alerted({ kind: 'VOLUME' })],
        ['no name for a formula', alerted({ kind: 'FORMULA', label: '' })],
        [
            'a stop without a name',
            stopped('FAILED', { detail: { symbol: 'FPT', stopReason: 'FAILED' } }),
        ],
    ])('an alert that cannot be said in full is skipped: %s', (_name, broken) => {
        expect(noticeView(item({ kind: 'ALERT', ...broken } as never), 'vi')).toBeNull();
    });

    it.each([
        ['null', null],
        ['a text', 'x'],
        ['an actor without a name', item({ actor: { handle: 'lan' } as never })],
        ['an actor without a handle', item({ actor: { displayName: 'Lan' } as never })],
        ['an indicator without a name', item({ indicator: { slug: 'rsi_plus' } as never })],
        ['no kind', {}],
    ])('a malformed entry is skipped: %s', (_name, broken) => {
        expect(noticeView(broken as never, 'vi')).toBeNull();
    });

    it('a malformed detail does not break the sentence', () => {
        const detail = { action: 'HIDE', targetKind: 'USER', note: 5, reason: {} } as never;
        expect(noticeView(moderated(detail), 'en')!.note).toBeNull();
        expect(noticeView(item({ kind: 'SOURCE_READ', detail }), 'en')!.note).toBeNull();
    });

    it('a moderation notice shows the rule and the note as text', () => {
        const detail = { action: 'HIDE', targetKind: 'COMMENT', rule: 'SCAM', note: EVIL } as const;
        expect(noticeView(moderated(detail), 'vi')!.note).toBe(`Lý do: Lừa đảo\nGhi chú: ${EVIL}`);
        expect(noticeView(moderated({ ...detail, note: '' }), 'en')!.note).toBe('Reason: Scam');
        expect(
            noticeView(moderated({ ...detail, rule: 'NEW' as never, note: '' }), 'vi')!.note,
        ).toBe(null);
        const read = item({ kind: 'SOURCE_READ', detail: { version: '1.0.0', reason: 'dispute' } });
        expect(noticeView(read, 'en')!.note).toBe('Reason: dispute');
    });

    it('a name cannot reorder the sentence or be read as a template', () => {
        const actor = { handle: 'lan', displayName: '\u202eLan {n}\u2067' };
        const indicator = { slug: 'rsi_plus', name: '$& {name}\u202d' };
        expect(noticeView(item({ actor, indicator, count: 3 }), 'en')!.text).toBe(
            'Lan {n} (@lan) and 2 more commented on $& {name}.',
        );
        const note = moderated({ action: 'HIDE', targetKind: 'USER', note: '\u202ex' });
        expect(noticeView(note, 'en')!.note).toBe('Note: x');
    });

    it.each([
        item({ kind: 'FUTURE' as never }),
        item({ kind: 'constructor' as never }),
        moderated({ action: 'LOCK' as never, targetKind: 'USER' }),
        moderated({ action: 'RESTORE', targetKind: 'USER' }),
        moderated({}),
    ])('an unknown kind is skipped, not shown broken: $kind $detail.action', (notice) => {
        expect(noticeView(notice, 'vi')).toBeNull();
    });
});

describe('groupNotices', () => {
    const unread = (id: string, over: Partial<NotificationItem> = {}) =>
        item({ notificationId: id, at: `2026-12-30T01:02:0${id}.123456Z`, ...over });

    it('the page marks only what it showed', () => {
        const list = [
            unread('9', { kind: 'FUTURE' as never }),
            unread('8', { read: true }),
            unread('7'),
            unread('6'),
        ];
        const groups = groupNotices(list, 'vi');
        expect(groups.unread.map((n) => n.id)).toEqual(['7', '6']);
        expect(groups.earlier.map((n) => n.id)).toEqual(['8']);
        // Đúng từng ký tự: `Date` làm mất micro giây.
        expect(groups.upTo).toBe('2026-12-30T01:02:07.123456Z');
    });

    it('nothing unread, nothing to mark', () => {
        expect(groupNotices([unread('1', { read: true })], 'vi').upTo).toBeNull();
        expect(groupNotices([], 'vi')).toEqual({ unread: [], earlier: [], upTo: null });
    });
});

describe('/notifications', () => {
    let calls: { url: string; auth: string | undefined }[];
    function stub(reply: () => Response | Promise<Response>) {
        calls = [];
        vi.stubGlobal(
            'fetch',
            vi.fn(async (url: string, init: RequestInit) => {
                const { Authorization } = init.headers as Record<string, string>;
                // Ngày phiên trên thanh đầu trang: trang nào cũng hỏi, không phải lời gọi của trang này.
                if (!url.endsWith('/data-status'))
                    calls.push({
                        url: url.replace('http://backend.test', ''),
                        auth: Authorization,
                    });
                return reply();
            }),
        );
    }
    afterEach(() => vi.unstubAllGlobals());

    async function page(locale: Locale = 'vi', cookie = 'merix_at=jwt') {
        const container = await AstroContainer.create();
        const path = locale === 'en' ? '/en/notifications' : '/notifications';
        const request = new Request(`http://localhost${path}`, { headers: { cookie } });
        Reflect.set(request, Symbol.for('astro.clientAddress'), '203.0.113.7');
        const user = { id: 7, email: 'lan@x.vn', roles: ['user'] };
        const res = await container.renderToResponse(Notifications, {
            request,
            locals: { theme: 'dark', locale, user, profile: null },
        });
        const html = (await res.text()).replace(/\s+data-astro-[\w-]+(="[^"]*")?/g, '');
        const main = /<main[\s\S]*<\/main>/.exec(html)?.[0] ?? '';
        const shown = main
            .replace(/<[^>]*>/g, ' ')
            .replace(/\s+/g, ' ')
            .trim();
        const auto = /<div[^>]*data-social="auto"[^>]*>/.exec(main)?.[0].replaceAll('&#34;', '"');
        return { res, html, main, shown, auto };
    }

    it('shows two groups and marks the newest unread one it shows', async () => {
        stub(() =>
            Response.json([
                item({ count: 10 }),
                item({ kind: 'FOLLOW', read: true, at: '2026-12-29T01:00:00Z' }),
            ]),
        );
        const { res, html, main, shown, auto } = await page();
        expect(res.status).toBe(200);
        expect(calls).toEqual([{ url: '/api/v1/me/notifications', auth: 'Bearer jwt' }]);
        expect(html).toContain('<meta name="robots" content="noindex,nofollow">');
        expect(shown).toMatch(
            /Chưa đọc .*và 9 lượt khác .*Trước đó .*Lan \(@lan\) đã theo dõi bạn/,
        );
        expect(main).toContain('href="/indicator/rsi_plus?thread=34#comment-34"');
        expect(main).toContain('datetime="2026-12-30T01:02:03.123456Z"');
        // 01:02 giờ UTC là 08:02 giờ Việt Nam.
        expect(shown).toContain('08:02');
        expect(auto).toContain('data-method="PUT"');
        expect(auto).toContain('data-path="notifications/read"');
        expect(auto).toContain('data-body="{"upTo":"2026-12-30T01:02:03.123456Z"}"');
    });

    it('one malformed entry does not take the others away', async () => {
        stub(() => Response.json([null, { kind: 'COMMENT', actor: {} }, item()]));
        const { res, shown } = await page();
        expect(res.status).toBe(200);
        expect(shown).toContain('Lan (@lan) đã bình luận về RSI plus.');
    });

    it('everything read: one group, nothing is sent', async () => {
        stub(() => Response.json([item({ read: true })]));
        const { shown, auto } = await page();
        expect(shown).not.toContain('Chưa đọc');
        expect(shown).toContain('Trước đó');
        expect(auto).toBeUndefined();
    });

    it('alerts: how often it happened, and what to do about the one that stopped', async () => {
        const over = { kind: 'INDICATOR', label: 'RSI 14', level: 71.3, alertLevel: 70 };
        stub(() =>
            Response.json([alerted(over, { count: 3 }), stopped('FAILED', { indicator: rsi })]),
        );
        const { main, shown } = await page();
        expect(shown).toContain(`đã cắt lên mức ${vn(70.0)}`);
        expect(shown).toContain('Đã xảy ra 3 lần, đây là lần gần nhất.');
        expect(shown).toContain('vào trang Cảnh báo để xem cách xử lý');
        expect(main.match(/href="\/asset\/FPT"/g)).toHaveLength(2);
    });

    it('text of users stays text', async () => {
        stub(() =>
            Response.json([
                item({ actor: { handle: 'lan', displayName: EVIL } }),
                moderated({ action: 'HIDE', targetKind: 'USER', note: `${EVIL}\nhttps://x.vn` }),
                alerted({ message: EVIL }),
            ]),
        );
        const { main } = await page();
        expect(main).not.toContain('<img');
        expect(main.match(/&lt;img/g)).toHaveLength(3);
        expect(main).not.toContain('href="https://x.vn');
    });

    it('no notifications: says when there will be some', async () => {
        stub(() => Response.json([]));
        const vietnamese = await page();
        expect(vietnamese.shown).toContain('Bạn sẽ thấy ở đây khi có người bình luận');
        expect(vietnamese.auto).toBeUndefined();
        const english = await page('en');
        expect(english.shown).toContain('No notifications yet.');
        expect(english.shown).not.toContain('Unread');
    });

    it('english has no Vietnamese letters', async () => {
        stub(() => Response.json(KINDS.map(([, notice], i) => ({ ...notice, read: i % 2 === 0 }))));
        const { main, shown } = await page('en');
        expect(shown).toContain('Unread');
        expect(DIACRITIC.test(main)).toBe(false);
    });

    it.each([
        ['down', () => Promise.reject(new TypeError('down')), 503],
        [
            'a 500',
            () => Response.json({ code: 'INTERNAL', message: 'secret' }, { status: 500 }),
            503,
        ],
        ['a 429', () => Response.json({ code: 'RATE_LIMITED' }, { status: 429 }), 429],
        ['not JSON', () => new Response('<html>'), 503],
        ['not a list', () => Response.json({ items: [] }), 503],
    ])('backend %s: says so, marks nothing', async (_name, reply, status) => {
        stub(reply);
        const { res, main, shown, auto } = await page();
        expect(res.status).toBe(status);
        expect(main).toMatch(/role="alert"/);
        expect(shown).toContain('Chưa tải được thông báo.');
        expect(shown).not.toMatch(/Chưa có thông báo|secret/);
        expect(auto).toBeUndefined();
    });

    it('a session the backend no longer accepts goes to sign-in and back', async () => {
        stub(() => Response.json({ code: 'UNAUTHORIZED' }, { status: 401 }));
        for (const { res } of [await page('en'), await page('en', '')]) {
            expect(res.status).toBe(303);
            expect(res.headers.get('location')).toBe(
                '/en/account/sign-in?next=%2Fen%2Fnotifications',
            );
        }
        expect(calls).toHaveLength(1);
    });
});
