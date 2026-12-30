/** Render thật trang chỉ báo với phần thích, theo dõi và bình luận; backend giả theo hợp đồng của kế hoạch 5a. */
import { readFileSync } from 'node:fs';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('astro:env/server', () => ({ BACKEND_URL: 'http://backend.test' }));

import Indicator from '../../pages/indicator/[slug].astro';
import { DIACRITIC } from '@core/i18n/hardcoded';
import { formatCount } from '@core/i18n/format';
import type { CommentView, SocialPage, ThreadView } from '../../community/types';

const EVIL = '<img src=x onerror=alert(1)>';
const comment = (commentId: string, over: Partial<CommentView> = {}): CommentView => ({
    commentId,
    author: { handle: 'lan', displayName: 'Lan' },
    body: `Text ${commentId}`,
    state: 'VISIBLE',
    createdAt: '2026-12-28T03:00:00Z',
    editedAt: null,
    mine: false,
    byIndicatorAuthor: false,
    ...over,
});
const thread = (commentId: string, over: Partial<ThreadView> = {}): ThreadView => ({
    ...comment(commentId),
    replies: [],
    replyCount: over.replies?.length ?? 0,
    ...over,
});
/** Như backend trả khi không phải `VISIBLE`. */
const gone = (state: 'DELETED' | 'HIDDEN') => ({ state, author: null, body: null });
const reader = { liked: false, followsAuthor: false, isAuthor: false };
const social = (over: Partial<SocialPage> = {}): SocialPage => ({
    indicatorId: '12',
    likeCount: 1200,
    viewer: null,
    pinned: null,
    comments: [],
    nextBefore: null,
    ...over,
});
const version = {
    versionId: 11,
    version: '1.1.0',
    notes: '',
    publishedAt: '2026-12-20T00:00:00Z',
    visibility: 'OPEN',
    runsOnServer: false,
    signals: [],
};
const DETAIL = {
    card: {
        indicatorId: 12,
        slug: 'rsi',
        name: 'RSI plus',
        summary: 'Short text',
        category: 'MOMENTUM',
        visibility: 'OPEN',
        author: { handle: 'anh', displayName: 'Anh' },
        latestVersionId: 11,
        latestVersion: '1.1.0',
        publishedAt: '2026-12-20T00:00:00Z',
        useCount: 1,
        derivedFrom: null,
    },
    description: 'About it',
    state: 'LISTED',
    selected: { ...version, source: 'plot(close)', inputs: [], imports: [] },
    versions: [version],
    lineage: [],
    importedBy: [],
    importedByCount: 0,
    forks: [],
    forkCount: 0,
};

let calls: { path: string; auth: string | undefined }[];
let indicatorReply: () => Response;
let socialReply: () => Response | Promise<Response>;

beforeEach(() => {
    calls = [];
    indicatorReply = () => Response.json(DETAIL);
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            const path = url.replace('http://backend.test/api/v1/', '');
            calls.push({ path, auth: (init.headers as Record<string, string>).Authorization });
            return path.startsWith('indicator-social/') ? socialReply() : indicatorReply();
        }),
    );
});
afterEach(() => vi.unstubAllGlobals());

async function open(data: SocialPage | null, { path = '/indicator/rsi', signedIn = false } = {}) {
    if (data) socialReply = () => Response.json(data);
    const container = await AstroContainer.create();
    const request = new Request(`http://localhost${path}`, {
        headers: { Cookie: 'merix_at=jwt' },
    });
    Reflect.set(request, Symbol.for('astro.clientAddress'), '203.0.113.7');
    const res = await container.renderToResponse(Indicator, {
        request,
        params: { slug: 'rsi' },
        locals: {
            theme: 'dark',
            locale: path.startsWith('/en/') ? 'en' : 'vi',
            user: signedIn ? { id: 7, email: 'lan@x.vn', roles: ['user'] } : null,
            profile: null,
        },
    });
    const html = (await res.text())
        .replace(/\s+data-astro-[\w-]+(="[^"]*")?/g, '')
        .replaceAll('&#34;', '"')
        .replaceAll('&#38;', '&');
    const main = /<main[\s\S]*<\/main>/.exec(html)?.[0] ?? '';
    const comments = /<section[^>]* id="comments"[\s\S]*?<\/section>/.exec(main)?.[0] ?? '';
    return { status: res.status, html, main, comments, bar: part(main, 'social-bar') };
}
/** Từ class đó tới hết khung chứa nó: đủ để tìm nút của thanh trên. */
const part = (html: string, name: string) =>
    new RegExp(`<div class="[^"]*${name}[\\s\\S]*?</section>`).exec(html)?.[0] ?? '';
const item = (html: string, id: string) =>
    new RegExp(`<article[^>]* id="comment-${id}"[\\s\\S]*?</article>`).exec(html)?.[0] ?? '';
const shown = (html: string) =>
    html
        .replace(/<[^>]*>/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
/** Nút hay form `data-social` gửi tới `path`. */
const action = (html: string, method: string, path: string) =>
    (html.match(/<(?:form|button)[^>]* data-social[^>]*>/g) ?? []).find(
        (tag) => tag.includes(`data-method="${method}"`) && tag.includes(`data-path="${path}"`),
    );
const fixed = (tag: string) => JSON.parse(/data-body='?"?(\{.*?\})"?'?(?= |>)/.exec(tag)![1]!);

describe('the bar under the name', () => {
    it('likes, or takes the like back, with the count in the button', async () => {
        const off = await open(social({ viewer: reader }), { signedIn: true });
        const put = action(off.bar, 'PUT', 'likes/12')!;
        expect(put).toContain('aria-pressed="false"');
        expect(put).toContain(' disabled');
        expect(shown(/<button[^>]*likes\/12[\s\S]*?<\/button>/.exec(off.bar)![0])).toBe(
            `Thích ${formatCount('vi', 1200)}`,
        );
        const on = await open(social({ viewer: { ...reader, liked: true } }), { signedIn: true });
        expect(action(on.bar, 'DELETE', 'likes/12')).toContain('aria-pressed="true"');
        expect(action(off.bar, 'PUT', 'follows/anh')).toBeDefined();
        expect(off.bar).toContain('"kind":"INDICATOR","target":"rsi"');
    });

    it('the author has no like button', async () => {
        const { bar } = await open(social({ viewer: { ...reader, isAuthor: true } }), {
            signedIn: true,
        });
        expect(bar).not.toContain('likes/');
        expect(shown(bar)).toContain(`${formatCount('vi', 1200)} lượt thích`);
        // Cũng không theo dõi hay báo cáo được chính mình.
        expect(bar).not.toContain('follows/');
        expect(bar).not.toContain('Báo cáo');
    });
});

describe('comments', () => {
    it('markup in a comment is shown as text', async () => {
        const mine = { mine: true, author: { handle: 'lan', displayName: EVIL } };
        const { main } = await open(
            social({
                viewer: reader,
                comments: [thread('5', { ...mine, body: `${EVIL}</textarea>${EVIL}` })],
            }),
            { signedIn: true },
        );
        expect(main).not.toContain('<img src=x');
        // Tên, chữ của bình luận, và ô sửa của người viết.
        expect(item(main, '5').split('&lt;img src=x').length).toBeGreaterThanOrEqual(5);
    });

    it('a deleted comment with replies shows a placeholder and no name', async () => {
        const { comments } = await open(
            social({
                comments: [thread('5', { ...gone('DELETED'), replies: [comment('6')] })],
            }),
        );
        expect(shown(item(comments, '5'))).toBe('Bình luận đã xoá.');
        expect(shown(item(comments, '6'))).toContain('Text 6');
    });

    it('a hidden comment looks the same to everyone', async () => {
        const hidden = (over: Partial<CommentView> = {}) => [
            thread('5', { ...gone('HIDDEN'), ...over }),
        ];
        const signedIn = { signedIn: true };
        const views = [
            await open(social({ comments: hidden() })),
            await open(social({ comments: hidden(), viewer: reader }), signedIn),
            // Backend lỡ gửi thừa cho chính người viết thì trang cũng không hiện.
            await open(
                social({
                    comments: hidden({
                        mine: true,
                        body: 'secret',
                        author: { handle: 'lan', displayName: 'Lan' },
                    }),
                    viewer: { ...reader, isAuthor: true },
                }),
                signedIn,
            ),
        ].map(({ comments }) => item(comments, '5'));
        expect(shown(views[0]!)).toBe('Bình luận không còn hiển thị.');
        expect(new Set(views).size).toBe(1);
    });

    it('only my comments can be edited or deleted', async () => {
        const { comments } = await open(
            social({
                viewer: reader,
                comments: [
                    thread('5', { mine: true, body: 'My\ntext', editedAt: '2026-12-29T03:00:00Z' }),
                    thread('6'),
                ],
            }),
            { signedIn: true },
        );
        const [mine, other] = [item(comments, '5'), item(comments, '6')];
        expect(action(mine, 'PATCH', 'comments/5')).toBeDefined();
        expect(mine).toMatch(/<textarea[^>]*>My\ntext<\/textarea>/);
        expect(shown(mine)).toContain('đã sửa');
        // Hỏi lại một lần: nút xoá nằm trong khung đang đóng.
        expect(mine).toMatch(
            /<details(?![^>]* open)[^>]*>(?:(?!<\/details>)[\s\S])*Không khôi phục được\.(?:(?!<\/details>)[\s\S])*data-method="DELETE"/,
        );
        expect(mine).not.toContain('data-path="reports"');
        expect(other).not.toMatch(/PATCH|DELETE/);
        expect(fixed(action(other, 'POST', 'reports')!)).toEqual({ kind: 'COMMENT', target: '6' });
        for (const [id, html] of [
            ['5', mine],
            ['6', other],
        ])
            expect(fixed(action(html!, 'POST', 'comments')!)).toEqual({
                indicatorId: '12',
                replyToId: id,
            });
    });

    it('only the indicator author sees pin buttons', async () => {
        const page = {
            pinned: thread('9', { replies: [comment('10', { byIndicatorAuthor: true })] }),
            comments: [thread('5')],
        };
        const author = await open(social({ ...page, viewer: { ...reader, isAuthor: true } }), {
            signedIn: true,
        });
        expect(action(item(author.comments, '9'), 'DELETE', 'pins/9')).toBeDefined();
        expect(action(item(author.comments, '5'), 'PUT', 'pins/5')).toBeDefined();
        expect(author.comments).not.toContain('pins/10');
        const other = await open(social({ ...page, viewer: reader }), { signedIn: true });
        expect(other.comments).not.toContain('pins/');
        expect(shown(item(other.comments, '9'))).toContain('Đã ghim');
        expect(shown(item(other.comments, '10'))).toContain('Tác giả');
        expect(shown(item(other.comments, '5'))).not.toMatch(/Đã ghim|Tác giả/);
    });

    it('a display name cannot pass for someone else: the handle is always there', async () => {
        const author = { handle: 'lan', displayName: 'Tác giả MERIX' };
        const { comments } = await open(
            social({ viewer: reader, comments: [thread('5', { author })] }),
            { signedIn: true },
        );
        const html = item(comments, '5');
        expect(shown(html)).toMatch(/^Tác giả MERIX \(@lan\)/);
        expect(html).not.toContain('class="tag');
        expect(shown(html)).toContain('Trả lời @lan');
    });

    it('a name leads to the author page, unless the comment is gone or has no handle', async () => {
        const lan = { handle: 'lan', displayName: 'Lan' };
        const { comments } = await open(
            social({
                comments: [
                    thread('5', { replies: [comment('6')] }),
                    // Backend gửi thừa tác giả của một bình luận đã xoá hay đang ẩn.
                    thread('7', { ...gone('DELETED'), author: lan }),
                    thread('8', { ...gone('HIDDEN'), author: lan }),
                    thread('9', { author: { ...lan, handle: '' } }),
                ],
            }),
            { path: '/en/indicator/rsi' },
        );
        for (const id of ['5', '6'])
            expect(item(comments, id)).toMatch(/<a [^>]*href="\/en\/u\/lan"[^>]*>\s*<bdi>/);
        for (const id of ['7', '8', '9']) expect(item(comments, id)).not.toContain('/u/');
        expect(shown(item(comments, '9'))).toMatch(/^Lan (?!\(@)/);
    });

    it('the controls of a comment say whose comment it is', async () => {
        const page = { comments: [thread('5')], viewer: { ...reader, isAuthor: true } };
        const member = item((await open(social(page), { signedIn: true })).comments, '5');
        const names = (member.match(/<summary[\s\S]*?<\/summary>/g) ?? []).map(shown);
        expect(names).toEqual(['Trả lời @lan', 'Báo cáo bình luận @lan']);
        expect(shown(/<button[^>]*pins\/5[\s\S]*?<\/button>/.exec(member)![0])).toBe('Ghim @lan');
        const guest = item((await open(social({ comments: [thread('5')] }))).comments, '5');
        expect(shown(guest)).toMatch(/Báo cáo bình luận @lan$/);
    });

    it('a signed-out visitor sees comments and a sign-in link, no form', async () => {
        const { comments, bar, main } = await open(social({ comments: [thread('5')] }), {
            path: '/en/indicator/rsi?version=1.1.0',
        });
        expect(shown(comments)).toContain('Text 5');
        expect(shown(comments)).toContain('Sign in to comment');
        expect(comments).toContain(
            'href="/en/account/sign-in?next=%2Fen%2Findicator%2Frsi%3Fversion%3D1.1.0"',
        );
        expect(shown(bar)).toContain('Sign in to like');
        expect(shown(bar)).toContain('Likes: 1,200');
        // Không có gì cần JavaScript.
        expect(main).not.toMatch(/<form|<button|data-social/);
        expect(DIACRITIC.test(shown(comments + bar))).toBe(false);
        // Cookie còn lại của phiên đã hết không được gửi: trang này dựng cho khách.
        expect(calls.map((c) => c.auth)).toEqual([undefined, undefined]);
    });

    it('a signed-in page asks with the session, and says so when there is nothing yet', async () => {
        const { comments } = await open(social({ viewer: reader }), {
            signedIn: true,
            path: '/indicator/rsi?version=1.1.0&comments=8',
        });
        expect(calls).toEqual([
            { path: 'indicators/rsi?version=1.1.0', auth: undefined },
            { path: 'indicator-social/12?slug=rsi&before=8', auth: 'Bearer jwt' },
        ]);
        const form = action(comments, 'POST', 'comments')!;
        expect(fixed(form)).toEqual({ indicatorId: '12', replyToId: null });
        // Bình luận mới nằm ở trang đầu, không phải trang cũ đang xem.
        expect(form).toContain('data-goto="/indicator/rsi?version=1.1.0#comment-{id}"');
        expect(shown(comments)).toContain('Về bình luận mới nhất');
        expect(shown(comments)).not.toContain('Chưa có bình luận nào');
        expect(shown((await open(social())).comments)).toContain('Chưa có bình luận nào.');
    });

    it('an address that is not a comment number is ignored', async () => {
        await open(social(), { path: '/indicator/rsi?thread=5%26x&comments=0' });
        expect(calls[1]!.path).toBe('indicator-social/12?slug=rsi');
    });

    it('a pinned comment is not listed twice', async () => {
        const { comments } = await open(
            social({ pinned: thread('5'), comments: [thread('7'), thread('5')] }),
        );
        expect(comments.match(/id="comment-\d+"/g)).toEqual(['id="comment-5"', 'id="comment-7"']);
    });

    it('older comments and long threads are links', async () => {
        const replies = Array.from({ length: 20 }, (_, i) => comment(String(100 + i)));
        const { comments } = await open(
            social({
                viewer: reader,
                comments: [thread('5', { replies, replyCount: 43 }), thread('4')],
                nextBefore: '4',
            }),
            { signedIn: true, path: '/indicator/rsi?version=1.1.0' },
        );
        expect(comments).toContain('href="/indicator/rsi?version=1.1.0&comments=4#comments"');
        expect(comments).toMatch(
            /href="\/indicator\/rsi\?version=1\.1\.0&thread=5#comment-5"[^>]*>\s*Xem đủ 43 trả lời/,
        );
        // Câu trả lời thứ 44 không nằm trong 20 cái đầu: phải mở cả chuỗi mới thấy nó.
        expect(action(item(comments, '5'), 'POST', 'comments')).toContain(
            'data-goto="/indicator/rsi?version=1.1.0&thread={id}#comment-{id}"',
        );
        expect(action(item(comments, '4'), 'POST', 'comments')).not.toContain('data-goto');
    });

    it('a thread link shows only that thread with a way back to all', async () => {
        const replies = Array.from({ length: 25 }, (_, i) => comment(String(100 + i)));
        const page = social({
            viewer: reader,
            pinned: thread('9'),
            comments: [thread('5', { replies, replyCount: 25 })],
            nextBefore: '4',
        });
        const { comments } = await open(page, {
            signedIn: true,
            path: '/indicator/rsi?thread=103',
        });
        expect(calls[1]!.path).toBe('indicator-social/12?slug=rsi&thread=103');
        expect(item(comments, '9')).toBe('');
        expect(comments.match(/<article/g)).toHaveLength(26);
        expect(comments).toContain('href="/indicator/rsi#comments"');
        expect(shown(comments)).toContain('Xem mọi bình luận');
        expect(shown(comments)).not.toMatch(/Xem đủ|Bình luận cũ hơn|Viết bình luận/);
        const none = await open(social(), { path: '/indicator/rsi?thread=103' });
        expect(shown(none.comments)).toContain('Chuỗi bình luận này không còn nữa.');
        expect(none.comments).toContain('href="/indicator/rsi#comments"');
    });

    it.each<[string, () => Response | Promise<Response>]>([
        ['an error', () => Response.json({ code: 'X' }, { status: 500 })],
        ['no connection', () => Promise.reject(new TypeError('refused'))],
        ['not JSON', () => new Response('<html>')],
        ['another shape', () => Response.json({})],
        ['null', () => new Response('null')],
        ...(
            [
                ['no like count', { likeCount: undefined }],
                ['a null thread', { comments: [null] }],
                ['no replies', { comments: [{ ...thread('5'), replies: undefined }] }],
                ['no reply count', { comments: [{ ...thread('5'), replyCount: undefined }] }],
                ['a null reply', { comments: [{ ...thread('5'), replies: [null] }] }],
                ['a body that is not text', { comments: [{ ...thread('5'), body: 5 }] }],
                ['a pinned thread without replies', { pinned: comment('5') }],
            ] as const
        ).map(([name, over]): [string, () => Response] => [
            name,
            () => Response.json({ ...social({ viewer: reader }), ...over }),
        ]),
    ])('the page still renders when comments cannot be loaded: %s', async (_, reply) => {
        socialReply = reply;
        const { status, main, comments, bar } = await open(null, { signedIn: true });
        expect(status).toBe(200);
        expect(shown(main)).toContain('About it');
        expect(shown(comments)).toContain('Chưa tải được bình luận. Tải lại trang để thử lại.');
        expect(shown(comments)).not.toContain('Chưa có bình luận nào');
        expect(bar).not.toContain('likes/');
        expect(bar).toContain('data-path="reports"');
    });

    it('everything else on the page is sent before the community answers', async () => {
        let answer!: (res: Response) => void;
        socialReply = () => new Promise((resolve) => (answer = resolve));
        const request = new Request('http://localhost/indicator/rsi');
        Reflect.set(request, Symbol.for('astro.clientAddress'), '203.0.113.7');
        const container = await AstroContainer.create({ streaming: true });
        const res = await container.renderToResponse(Indicator, {
            request,
            params: { slug: 'rsi' },
            locals: { theme: 'dark', locale: 'vi', user: null, profile: null },
        });
        const reader = res.body!.getReader();
        const decoder = new TextDecoder();
        let html = '';
        const read = async () => {
            const { done, value } = await reader.read();
            html += decoder.decode(value, { stream: true });
            return !done;
        };
        // Danh sách phiên bản nằm trong phần cuối cùng không thuộc cộng đồng.
        while (!html.includes('class="ind-versions"')) await read();
        expect(html).toContain('About it');
        expect(html).toContain('plot(close)');
        expect(html).not.toMatch(/Bình luận|social-panel/);
        answer(Response.json(social({ comments: [thread('5')] })));
        while (await read());
        expect(html).toContain('Text 5');
        // Khung thích là con trực tiếp của lưới, đứng cạnh phần bình luận: CSS mới đưa được nó lên dưới tên.
        expect(html).toMatch(/<\/section>\s*<\/div>\s*<section class="social-panel"/);
    });

    it.each([
        ['AUTHOR_LOCKED', 'Chỉ báo không còn hiển thị.'],
        ['INDICATOR_REMOVED', 'Chỉ báo này đã bị gỡ khỏi MERIX.'],
    ])('an indicator of a locked author answers 410: %s', async (code, text) => {
        indicatorReply = () => Response.json({ code }, { status: 404 });
        const { status, main } = await open(social());
        expect(status).toBe(410);
        expect(shown(main)).toContain(text);
        expect(calls).toHaveLength(1);
    });

    it('a 2,000 letter word does not widen the page', async () => {
        const word = 'x'.repeat(2000);
        const { comments } = await open(
            social({
                comments: [
                    thread('5', { body: word, author: { handle: 'lan', displayName: word } }),
                ],
            }),
        );
        expect(item(comments, '5')).toMatch(/<p class="rich-text">\s*x{2000}\s*<\/p>/);
        expect(item(comments, '5')).toMatch(/<p class="lib-meta">[\s\S]*x{2000}/);
        const css = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
        expect(css('./community.css')).toMatch(/\.rich-text \{\s*overflow-wrap: anywhere;/);
        expect(css('../library/library.css')).toMatch(
            /\.lib-meta,[^{]*\{\s*overflow-wrap: anywhere;/,
        );
    });
});
