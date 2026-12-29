/**
 * Mọi thao tác ghi của phần cộng đồng: thích, theo dõi, bình luận, ghim, báo cáo. `shell.ts` nạp file
 * này khi trang có `[data-social]`. Máy chủ dựng form và nút; ở đây chỉ gửi, rồi nạp lại trang.
 *
 * - `<form data-social>`: các trường của form là thân JSON.
 * - `<button type="button" data-social>`: gửi khi bấm.
 * - `<div data-social="auto">`: gửi một lần khi trang thật sự được nhìn thấy, im lặng, rồi chuông hỏi
 *   lại số. Dùng để đánh dấu đã đọc.
 *
 * Thuộc tính:
 * - `data-method`, `data-path`: request tới `/api/community/<path>`.
 * - `data-body`: phần thân cố định, dạng JSON.
 * - `data-goto`: đường dẫn mở sau khi xong, `{id}` là mã bình luận vừa tạo. Thiếu thì ở lại trang, tới
 *   `#comment-<mã>` nếu có.
 * - `data-done`: câu thay cho form khi xong, không nạp lại trang.
 *
 * Nút phải được dựng với `disabled`: bấm trước khi file này tới thì trình duyệt tự gửi form, và chữ đã
 * gõ nằm trên thanh địa chỉ rồi mất.
 */
import { clientTranslations, localePath } from '@core/i18n';
import { communityError, communityErrors } from '@core/i18n/community-errors';
import { refreshBell } from './bell';
import { callCommunity } from './client';

function send(el: HTMLElement) {
    const { method, path, body } = el.dataset;
    const fields = {
        ...(body && (JSON.parse(body) as object)),
        ...(el instanceof HTMLFormElement && Object.fromEntries(new FormData(el))),
    };
    return callCommunity<{ commentId?: string }>(
        method!,
        path!,
        Object.keys(fields).length ? fields : undefined,
    );
}

type Field = HTMLTextAreaElement | HTMLSelectElement;

/** Các ô chữ và ô chọn của trang, kèm khoá nhận ra đúng ô đó sau khi nạp lại. */
function fields(): [string, Field][] {
    const all = document.querySelectorAll<Field>(
        'form[data-social] textarea, form[data-social] select',
    );
    return [...all].map((field) => {
        const { method, path, body } = field.form!.dataset;
        return [[method, path, body, field.name].join(' '), field];
    });
}

const DRAFTS = 'merix.drafts';

/** Nháp cất trong thẻ này, lấy ra là hết. Của tài khoản khác thì bỏ. */
function takeDrafts(): Record<string, string> {
    try {
        const saved = JSON.parse(sessionStorage.getItem(DRAFTS) ?? 'null');
        sessionStorage.removeItem(DRAFTS);
        if (saved?.account === document.documentElement.dataset.account) return saved?.drafts ?? {};
    } catch {
        /* Kho bị chặn hay hỏng: không có nháp. */
    }
    return {};
}

function saveDrafts(drafts: Record<string, string>): void {
    if (!Object.keys(drafts).length) return;
    const { account } = document.documentElement.dataset;
    try {
        sessionStorage.setItem(DRAFTS, JSON.stringify({ account, drafts }));
    } catch {
        /* Không cất được thì chỉ mất nháp; việc vừa làm đã xong. */
    }
}

/** Đưa nháp về đúng ô. Ô chưa có trên trang này (đang xem một chuỗi riêng) thì cất tiếp cho trang sau. */
function restoreDrafts(): void {
    const drafts = takeDrafts();
    for (const [key, field] of fields()) {
        if (!Object.hasOwn(drafts, key)) continue;
        field.value = drafts[key]!;
        field.closest('details')?.setAttribute('open', '');
        delete drafts[key];
    }
    saveDrafts(drafts);
}

/** Nơi nhận tiêu điểm sau khi nạp lại, xếp theo thứ tự nên chọn: trang mới có cái nào trước thì lấy. */
function focusTargets(sent: HTMLElement): string[] {
    const items = [...document.querySelectorAll('article[id]')];
    const at = items.indexOf(sent.closest('article[id]')!);
    const near = at < 0 ? [] : [items[at], items[at + 1], items[at - 1]];
    return [
        // Mã bình luận vừa tạo; trang chuyển tới đó.
        location.hash,
        sent instanceof HTMLFormElement ? '' : `button[data-path="${sent.dataset.path}"]`,
        ...near.map((item) => (item ? `#${item.id}` : '')),
        '#comments',
    ].filter(Boolean);
}

/**
 * Nạp lại ở `target`. Có neo thì `arrive` của trang mới cuộn tới đó, thay vì trình duyệt về chỗ cũ.
 * Chữ đang gõ dở và lý do đã chọn ở form khác `sent` đi theo.
 */
function go(target: string, sent: HTMLElement): void {
    const drafts = takeDrafts();
    for (const [key, field] of fields()) {
        const changed =
            field instanceof HTMLSelectElement
                ? field.selectedIndex > 0
                : field.value !== field.defaultValue;
        if (field.form !== sent && changed) drafts[key] = field.value;
    }
    saveDrafts(drafts);
    history.replaceState(null, '', target);
    history.replaceState({ focus: focusTargets(sent) }, '');
    if (location.hash) history.scrollRestoration = 'manual';
    location.reload();
}

/** Trình duyệt không cuộn tới neo khi nạp lại và bỏ mất tiêu điểm, nên phải tự đặt, đúng một lần. */
function arrive(): void {
    const state = history.state as { focus?: string[] } | null;
    if (!state?.focus) return;
    history.replaceState(null, '');
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
    for (const selector of state.focus) {
        const el = document.querySelector<HTMLElement>(selector);
        if (!el) continue;
        if (!(el instanceof HTMLButtonElement)) el.tabIndex = -1;
        // Chỗ đang đọc do trình duyệt hay dòng trên giữ.
        el.focus({ preventScroll: true });
        break;
    }
    // Trả lại sau khi trang nạp xong, để nút Quay lại về đúng chỗ đang đọc; trả sớm hơn thì trình duyệt
    // còn cuộn về chỗ trước khi gửi.
    const restore = () => setTimeout(() => (history.scrollRestoration = 'auto'));
    if (document.readyState === 'complete') restore();
    else window.addEventListener('load', restore, { once: true });
}

function finish(el: HTMLElement, commentId: string | undefined): void {
    const { done, goto } = el.dataset;
    if (done) {
        const status = document.createElement('p');
        status.setAttribute('role', 'status');
        status.tabIndex = -1;
        status.textContent = done;
        el.replaceWith(status);
        // Nút đang có tiêu điểm vừa mất.
        status.focus();
    } else if (goto) go(goto.replaceAll('{id}', commentId ?? ''), el);
    else go(location.pathname + location.search + (commentId ? `#comment-${commentId}` : ''), el);
}

function alertFor(code: string, retryAfter?: number): HTMLElement {
    const { locale } = clientTranslations();
    const alert = document.createElement('p');
    alert.setAttribute('role', 'alert');
    alert.className = 'social-alert';
    alert.textContent = communityError(locale, code, retryAfter);
    if (code === 'UNAUTHORIZED') {
        const link = document.createElement('a');
        const here = location.pathname + location.search + location.hash;
        link.href = localePath(locale, `/account/sign-in?next=${encodeURIComponent(here)}`);
        // Thẻ mới: chữ đang gõ ở lại trang này, đăng nhập xong gửi lại được.
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = communityErrors[locale]['signIn.link'];
        alert.append(' ', link);
    }
    return alert;
}

const alerts = new WeakMap<HTMLElement, HTMLElement>();
const busy = new WeakSet<HTMLElement>();

async function run(el: HTMLElement, button: HTMLButtonElement | null): Promise<void> {
    if (busy.has(el)) return;
    busy.add(el);
    alerts.get(el)?.remove();
    const request = send(el);
    const focused = document.activeElement === button;
    if (button) button.disabled = true;
    const res = await request;
    if (res.ok) return finish(el, res.data?.commentId);
    busy.delete(el);
    if (button) button.disabled = false;
    if (focused) button?.focus();
    const alert = alertFor(res.code, res.retryAfter);
    alerts.set(el, alert);
    el.after(alert);
}

function whenSeen(action: () => void): void {
    if (!document.hidden) return action();
    const seen = () => {
        if (document.hidden) return;
        document.removeEventListener('visibilitychange', seen);
        action();
    };
    document.addEventListener('visibilitychange', seen);
}

export function bindSocial(root: ParentNode): void {
    restoreDrafts();
    for (const el of root.querySelectorAll<HTMLElement>('[data-social]')) {
        if (el.dataset.social === 'auto') {
            whenSeen(() => void send(el).then((res) => res.ok && refreshBell()));
            continue;
        }
        const form = el instanceof HTMLFormElement;
        const button = form
            ? el.querySelector<HTMLButtonElement>('button:not([type="button"])')
            : (el as HTMLButtonElement);
        if (button) button.disabled = false;
        el.addEventListener(form ? 'submit' : 'click', (event) => {
            event.preventDefault();
            void run(el, button);
        });
    }
    // Sau khi mở khoá các nút: nút đang khoá không nhận được tiêu điểm.
    arrive();
}
