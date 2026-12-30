// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const refreshBell = vi.hoisted(() => vi.fn());
vi.mock('./bell', () => ({ refreshBell }));
import { bindSocial } from './social';

let calls: { url: string; method: string; body: unknown; headers: Record<string, string> }[];
let reply: () => Response | Promise<Response>;
let reload: ReturnType<typeof vi.spyOn>;
let hidden: boolean;

const settle = () => new Promise((ok) => setTimeout(ok));
const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const alerts = () => [...document.querySelectorAll('[role="alert"]')];

function page(html: string, path = '/indicator/rsi', lang = 'vi') {
    history.replaceState(null, '', path);
    document.documentElement.lang = lang;
    document.documentElement.dataset.account = '7';
    document.body.innerHTML = html;
    bindSocial(document);
}

const FORM = `
<form data-social data-method="POST" data-path="comments"
      data-body='{"indicatorId":"12","replyToId":null}'
      data-goto="/indicator/rsi?thread={id}#comment-{id}">
    <textarea name="body">Chữ đã gõ</textarea>
    <button disabled>Gửi</button>
</form>`;
const LIKE =
    '<button type="button" disabled data-social data-method="PUT" data-path="likes/12">Thích</button>';

const submit = async () => {
    $('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle();
};

beforeEach(() => {
    calls = [];
    sessionStorage.clear();
    hidden = false;
    refreshBell.mockClear();
    reply = () => Response.json({ commentId: '34' });
    reload = vi.spyOn(location, 'reload').mockImplementation(() => {});
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            calls.push({
                url,
                method: init.method!,
                body: init.body === undefined ? undefined : JSON.parse(String(init.body)),
                headers: init.headers as Record<string, string>,
            });
            return reply();
        }),
    );
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('bindSocial', () => {
    it('unlocks the buttons the server sent locked', () => {
        page(FORM + LIKE);
        expect([...document.querySelectorAll('button')].map((b) => b.disabled)).toEqual([
            false,
            false,
        ]);
    });

    it('sends the fields with the fixed part, then opens the new comment', async () => {
        page(FORM);
        await submit();
        expect(calls).toEqual([
            {
                url: '/api/community/comments',
                method: 'POST',
                body: { indicatorId: '12', replyToId: null, body: 'Chữ đã gõ' },
                headers: { 'X-Merix-Account': '7', 'Content-Type': 'application/json' },
            },
        ]);
        expect(location.pathname + location.search + location.hash).toBe(
            '/indicator/rsi?thread=34#comment-34',
        );
        expect(reload).toHaveBeenCalledOnce();
    });

    it('without a place to go it stays on the page at the new comment, or just reloads', async () => {
        page(FORM.replace(/data-goto="[^"]*"/, ''), '/indicator/rsi?version=1.0.0');
        await submit();
        expect(location.search + location.hash).toBe('?version=1.0.0#comment-34');
        page(LIKE);
        reply = () => Response.json({ likeCount: 1 });
        $('button').click();
        await settle();
        expect(calls[1]).toMatchObject({ url: '/api/community/likes/12', method: 'PUT' });
        expect(calls[1]!.body).toBeUndefined();
        expect(location.hash).toBe('');
        expect(reload).toHaveBeenCalledTimes(2);
    });

    it('what is half typed in another form survives the reload, what was sent does not', async () => {
        const REPLY = `<details>${FORM.replace('"replyToId":null', '"replyToId":"5"').replace('Chữ đã gõ', '')}</details>`;
        const boxes = () => [...document.querySelectorAll('textarea')].map((box) => box.value);
        reply = () => Response.json({ likeCount: 1 });
        page(LIKE + FORM + REPLY);
        document.querySelectorAll('textarea')[1]!.value = 'half';
        $('button').click();
        await settle();
        document.body.innerHTML = LIKE + FORM + REPLY;
        bindSocial(document);
        expect(boxes()).toEqual(['Chữ đã gõ', 'half']);
        expect($<HTMLDetailsElement>('details').open).toBe(true);
        // Gửi chính ô đó thì trang mới có ô trống.
        document
            .querySelectorAll('form')[1]!
            .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        await settle();
        document.body.innerHTML = LIKE + FORM + REPLY;
        bindSocial(document);
        expect(boxes()).toEqual(['Chữ đã gõ', '']);
        await settle();
    });

    describe('a draft whose form is not on the next page', () => {
        const REPLY = FORM.replace('"replyToId":null', '"replyToId":"5"');
        const REPORT = `<details><form data-social data-method="POST" data-path="reports" data-body='{"target":"6"}'>
            <select name="rule"><option value="">?</option><option value="SCAM">x</option></select>
            <textarea name="note"></textarea><button disabled>Gửi</button></form></details>`;
        const main = () => $<HTMLTextAreaElement>('form textarea').value;
        /** Gõ dở ở ô đầu, chọn lý do báo cáo, rồi gửi câu trả lời. */
        const replyWithDrafts = async () => {
            page(FORM.replace('Chữ đã gõ', '') + REPLY + REPORT);
            $<HTMLTextAreaElement>('textarea').value = 'half';
            $<HTMLSelectElement>('select').value = 'SCAM';
            document
                .querySelectorAll('form')[1]!
                .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
            await settle();
        };

        it('waits for a page that has it, and comes back once', async () => {
            await replyWithDrafts();
            // Chuỗi riêng: không có ô viết bình luận mới, nhưng có form báo cáo.
            document.body.innerHTML = REPORT;
            bindSocial(document);
            expect($<HTMLSelectElement>('select').value).toBe('SCAM');
            expect($<HTMLDetailsElement>('details').open).toBe(true);
            page(FORM.replace('Chữ đã gõ', ''));
            expect(main()).toBe('half');
            page(FORM.replace('Chữ đã gõ', ''));
            expect(main()).toBe('');
            await settle();
        });

        it('is never shown to another account', async () => {
            await replyWithDrafts();
            document.documentElement.dataset.account = '8';
            document.body.innerHTML = FORM.replace('Chữ đã gõ', '');
            bindSocial(document);
            expect(main()).toBe('');
            expect(sessionStorage.length).toBe(0);
            await settle();
        });
    });

    describe('the focus after the reload', () => {
        const item = (id: number) =>
            `<article id="comment-${id}"><details><button type="button" disabled data-social
                data-method="DELETE" data-path="comments/${id}">Xoá</button></details></article>`;
        const press = async (html: string, selector: string, after: string) => {
            reply = () => new Response(null, { status: 204 });
            page(html);
            $(selector).click();
            await settle();
            document.body.innerHTML = after;
            bindSocial(document);
            await settle();
            return document.activeElement;
        };

        it('is on the same button after a like, a follow or a pin', async () => {
            for (const path of ['likes/12', 'follows/anh', 'pins/5']) {
                const button = LIKE.replace('likes/12', path);
                const focused = await press(button, 'button', button.replace('PUT', 'DELETE'));
                expect((focused as HTMLElement).dataset).toMatchObject({ path, method: 'DELETE' });
            }
        });

        it('is on what is left after a delete', async () => {
            const list = `<section id="comments">${item(1)}${item(2)}${item(3)}</section>`;
            const second = '[data-path="comments/2"]';
            const placeholder = list.replace(item(2), '<article id="comment-2">x</article>');
            expect((await press(list, second, placeholder))!.id).toBe('comment-2');
            expect((await press(list, second, list.replace(item(2), '')))!.id).toBe('comment-3');
            const last = `<section id="comments">${item(2)}</section>`;
            expect((await press(last, second, '<section id="comments"></section>'))!.id).toBe(
                'comments',
            );
        });
    });

    it('the reloaded page scrolls to the new comment, once', async () => {
        const scrolled = vi
            .spyOn(HTMLElement.prototype, 'scrollIntoView')
            .mockImplementation(() => {});
        page(FORM);
        await submit();
        expect(history.scrollRestoration).toBe('manual');
        document.body.innerHTML = `${FORM}<p id="comment-34"></p>`;
        bindSocial(document);
        expect(scrolled.mock.contexts).toEqual([$('#comment-34')]);
        // Từ đây nút Quay lại phải về đúng chỗ đang đọc.
        await vi.waitFor(() => expect(history.scrollRestoration).toBe('auto'));
        // Người dùng tự nạp lại thì trình duyệt giữ chỗ đang đọc.
        bindSocial(document);
        expect(scrolled).toHaveBeenCalledOnce();
    });

    it('a failed send keeps the text and shows the reason', async () => {
        page(FORM);
        reply = () => Response.json({ code: 'LINK_BLOCKED' }, { status: 400 });
        await submit();
        expect(alerts().map((a) => a.textContent)).toEqual([
            'Bình luận có liên kết MERIX không cho đăng. Hãy bỏ địa chỉ đó rồi gửi lại.',
        ]);
        expect($('form').nextElementSibling).toBe(alerts()[0]);
        expect($<HTMLTextAreaElement>('textarea').value).toBe('Chữ đã gõ');
        expect($<HTMLButtonElement>('button').disabled).toBe(false);
        expect(reload).not.toHaveBeenCalled();

        reply = () => Promise.reject(new TypeError('down'));
        await submit();
        expect(alerts()).toHaveLength(1);
        expect(alerts()[0]!.textContent).toContain('Không kết nối được');
        expect($<HTMLTextAreaElement>('textarea').value).toBe('Chữ đã gõ');
    });

    it('a limit says how long to wait', async () => {
        page(LIKE, '/en/indicator/rsi', 'en');
        reply = () =>
            Response.json(
                { code: 'RATE_LIMITED' },
                { status: 429, headers: { 'Retry-After': '120' } },
            );
        $('button').click();
        await settle();
        expect(alerts()[0]!.textContent).toContain('in 2 min');
    });

    it('gives the focus back to the button that failed', async () => {
        page(LIKE);
        reply = () => Response.json({ code: 'OWN_INDICATOR' }, { status: 400 });
        $('button').focus();
        $('button').click();
        await settle();
        expect(document.activeElement).toBe($('button'));
    });

    it('a double click sends once', async () => {
        page(FORM + LIKE);
        reply = () => new Promise<Response>(() => {});
        void submit();
        void submit();
        const like = $<HTMLButtonElement>('button[data-social]');
        like.click();
        like.click();
        like.dispatchEvent(new Event('click'));
        await settle();
        expect(calls.map((c) => c.url)).toEqual([
            '/api/community/comments',
            '/api/community/likes/12',
        ]);
        expect([...document.querySelectorAll('button')].every((b) => b.disabled)).toBe(true);
    });

    it('stays locked after a success, until the page is gone', async () => {
        page(LIKE);
        reply = () => Response.json({ likeCount: 1 });
        $('button').click();
        await settle();
        expect($<HTMLButtonElement>('button').disabled).toBe(true);
    });

    it('a signed-out answer offers the sign-in link in a new tab, so the text stays', async () => {
        page(FORM, '/en/indicator/rsi?thread=9#comment-9', 'en');
        reply = () => Response.json({ code: 'UNAUTHORIZED' }, { status: 401 });
        await submit();
        await vi.waitFor(() => expect(alerts()).toHaveLength(1), 2000);
        const link = alerts()[0]!.querySelector('a')!;
        expect(link.textContent).toBe('Sign in in a new tab, then send again');
        expect(link.target).toBe('_blank');
        expect(link.rel).toBe('noopener');
        expect(link.getAttribute('href')).toBe(
            '/en/account/sign-in?next=%2Fen%2Findicator%2Frsi%3Fthread%3D9%23comment-9',
        );
        expect($<HTMLTextAreaElement>('textarea').value).toBe('Chữ đã gõ');
    });

    it('another account in this browser: says to reload, no sign-in link', async () => {
        page(LIKE);
        reply = () => Response.json({ code: 'ACCOUNT_MISMATCH' }, { status: 401 });
        $('button').click();
        await settle();
        expect(alerts()[0]!.textContent).toContain('Tải lại trang');
        expect(alerts()[0]!.querySelector('a')).toBeNull();
    });

    it('data-done replaces the form with a sentence and does not reload', async () => {
        page(
            `<form data-social data-method="POST" data-path="reports"
                   data-body='{"kind":"USER","target":"lan"}' data-done="Đã gửi &lt;b&gt;">
                <select name="rule"><option value="SPAM" selected>x</option></select>
                <textarea name="note"></textarea><button disabled>Gửi</button>
            </form>`,
        );
        reply = () => new Response(null, { status: 204 });
        await submit();
        expect(calls[0]!.body).toEqual({ kind: 'USER', target: 'lan', rule: 'SPAM', note: '' });
        expect(document.querySelector('form')).toBeNull();
        const status = $('[role="status"]');
        expect(status.textContent).toBe('Đã gửi <b>');
        expect(document.activeElement).toBe(status);
        expect(reload).not.toHaveBeenCalled();
    });

    it('a part marked auto is sent once the page is really seen, silently', async () => {
        hidden = true;
        page(
            `<div data-social="auto" data-method="PUT" data-path="notifications/read"
                  data-body='{"upTo":"2026-12-30T01:02:03.123456Z"}'></div>`,
        );
        await settle();
        expect(calls).toEqual([]);
        hidden = false;
        reply = () => new Response(null, { status: 204 });
        document.dispatchEvent(new Event('visibilitychange'));
        document.dispatchEvent(new Event('visibilitychange'));
        await settle();
        expect(calls).toHaveLength(1);
        // Đủ micro giây, đúng từng ký tự.
        expect(calls[0]!.body).toEqual({ upTo: '2026-12-30T01:02:03.123456Z' });
        expect(refreshBell).toHaveBeenCalledOnce();
        expect(reload).not.toHaveBeenCalled();

        refreshBell.mockClear();
        reply = () => new Response('{}', { status: 503 });
        page('<div data-social="auto" data-method="PUT" data-path="notifications/read"></div>');
        await settle();
        expect(alerts()).toEqual([]);
        expect(refreshBell).not.toHaveBeenCalled();
    });
});
