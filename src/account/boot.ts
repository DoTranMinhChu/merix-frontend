import { browserStorage } from '../terminal/workspace/watchlists';
import { SYNC_EVENT, SYNC_META_KEY } from './announce';
import { claimEditorBuffer, hideOthersText } from './editorBuffer';
import { dropExpiredKept } from './keptAge';
import type { SyncEvent } from './sync';

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function signedInUserId(): number | null {
    const id = Number(document.documentElement.dataset.account || NaN);
    return Number.isSafeInteger(id) ? id : null;
}

function readMark(): string | null {
    try {
        return browserStorage()?.getItem(SYNC_META_KEY) ?? null;
    } catch {
        return null;
    }
}

/** Trang có biểu đồ giữ cả bố cục trong bộ nhớ, và có vùng thông báo riêng. */
const hasTerminal = () => document.getElementById('terminal-root') !== null;

/**
 * Không dùng `location.reload()`: trang có thể là câu trả lời của một form, và nó gửi lại form đó.
 * Bỏ phần sau `#`, vì giữ nó thì trình duyệt không tải lại.
 */
export const reloadPage = (): void => location.replace(location.pathname + location.search);

/** Trang sắp bỏ còn bản cũ trong bộ nhớ: ghi ra thì bản đó thành dữ liệu của người vừa đăng nhập. */
function blockWrites(): void {
    const { setItem } = Storage.prototype;
    Storage.prototype.setItem = function (key, value) {
        // Như khi kho đầy: mọi chỗ ghi đều đã xử lý lỗi đó, kể cả lần ghi lúc trang đóng.
        if (this === localStorage) throw new DOMException('page left behind', 'QuotaExceededError');
        // `sessionStorage` chỉ của thẻ này, và giữ thứ cần sống qua lần tải lại.
        setItem.call(this, key, value);
    };
}

/** Tải lại mà trang cũ không ghi được gì nữa, kể cả lúc nó đóng. */
function leave(): void {
    blockWrites();
    reloadPage();
}

let waiting = false;
export const pageConsumed = (): boolean => !waiting;

/** Máy chủ không hỏi được phiên: chưa biết là ai, khác với đã đăng xuất. */
const unknownSession = document.documentElement.dataset.session === 'unknown';

async function begin(): Promise<void> {
    // Không dọn, không tải lại. Lần sửa trên trang này được nhận ra và gửi ở trang kế.
    if (unknownSession) return hideOthersText(typeof ownerAtLoad === 'number' ? ownerAtLoad : null);
    const id = signedInUserId();
    claimEditorBuffer(id);
    if (id === null && readMark() === null) {
        try {
            dropExpiredKept(localStorage, Date.now());
        } catch {
            /* Kho bị chặn: không có gì để dọn. */
        }
        return;
    }
    // Nút Quay lại dùng HTML đã lưu từ trước khi đăng nhập: hỏi lại máy chủ trước khi coi là khách.
    const [visit] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    if (id === null && visit?.type === 'back_forward') return leave();
    // Người ở đây sắp đăng nhập: dọn lúc này làm thẻ kia của chính họ dừng đồng bộ, còn người khác
    // vào thì dữ liệu cũ được dời lúc đó.
    if (id === null && /^(\/en)?\/account(\/|$)/.test(location.pathname)) return;
    const sync = await import('./sync');
    const { owner } = markOf(readMark());
    // Biểu đồ không được hiện bố cục của người trước, dù máy chủ chưa trả lời. Trang khác thì để bộ
    // đồng bộ dọn, vì nó báo từng khoá bị dời.
    if (id === null || (hasTerminal() && owner !== null && owner !== id)) {
        sync.cleanupSignedOut();
        // Dọn muộn: terminal đã đọc bố cục của người trước và sẽ ghi nó trở lại ở lần sửa đầu.
        if (pageConsumed() && hasTerminal() && readMark() === null) return leave();
    }
    if (id !== null) await sync.start(id, { pageConsumed });
}

let ready: Promise<void> | undefined;
/** Chạy một lần mỗi trang; xong khi lượt kéo đầu xong. Không reject. */
export const accountReady = (): Promise<void> =>
    (ready ??= begin().catch((error: unknown) => console.warn('account sync not started', error)));

/** Sự kiện phát trước khi terminal gắn xong để nghe. */
const early: SyncEvent[] = [];
const keepEarly = (event: Event) => void early.push((event as CustomEvent<SyncEvent>).detail);

/** Gọi trước khi terminal đọc kho. Chờ tối đa `ms`. */
export async function waitForAccount(ms: number): Promise<void> {
    waiting = true;
    window.addEventListener(SYNC_EVENT, keepEarly);
    await Promise.race([accountReady(), sleep(ms)]);
}

/** Terminal gọi ngay khi đọc kho; từ đó nó tự nghe `SYNC_EVENT`. */
export function takeEarlyEvents(): SyncEvent[] {
    waiting = false;
    window.removeEventListener(SYNC_EVENT, keepEarly);
    // Chưa rõ là ai thì chưa xoá: người đó sẽ không thấy lời báo.
    if (unknownSession) return early.splice(0);
    const news = readNews();
    try {
        sessionStorage.removeItem(NEWS_KEY);
    } catch {
        /* Không xoá được thì lần sau hiện lại. */
    }
    return [...news, ...early.splice(0)];
}

/** Việc chỉ biểu đồ báo được, để dành tới trang biểu đồ kế tiếp của thẻ này. */
const NEWS_KEY = 'merix.syncNews';
const NEWS_TYPES = ['conflict', 'tooLarge', 'rejected', 'dropped'];
const NEWS_MAX = 10;

function readNews(): SyncEvent[] {
    try {
        const news = JSON.parse(sessionStorage.getItem(NEWS_KEY) ?? 'null');
        return news?.owner === signedInUserId() && Array.isArray(news.events) ? news.events : [];
    } catch {
        return [];
    }
}

/** Biểu đồ cũng gọi, khi không tải được phần hiện câu báo. */
export function keepNews(event: SyncEvent): void {
    if (!NEWS_TYPES.includes(event.type)) return;
    const news = readNews();
    if (news.some((e) => JSON.stringify(e) === JSON.stringify(event))) return;
    const events = [...news, event].slice(-NEWS_MAX);
    try {
        sessionStorage.setItem(NEWS_KEY, JSON.stringify({ owner: signedInUserId(), events }));
    } catch {
        /* Không giữ được thì thôi: dữ liệu vẫn như sự kiện đã nói. */
    }
}

let behind = false;
export const leftBehind = (): boolean => behind;

function markOf(raw: string | null): { owner: unknown; at: unknown } {
    try {
        const meta = JSON.parse(raw ?? 'null');
        return { owner: meta?.userId ?? null, at: meta?.lastSyncAt ?? null };
    } catch {
        return { owner: null, at: null };
    }
}

/** Người mà trang này dựng cho. Chưa rõ phiên là của ai thì là chủ của dữ liệu đang có trên máy. */
const ownerAtLoad = unknownSession ? markOf(readMark()).owner : null;
const pageOwner = () => (unknownSession ? ownerAtLoad : signedInUserId());

/** Chính người của trang này đăng nhập lại ở thẻ khác: đồng bộ tiếp tại chỗ. */
function resume(id: number): void {
    behind = false;
    document.removeEventListener('visibilitychange', reloadUnseen);
    Promise.all([
        import('./sync').then((sync) => sync.start(id, { pageConsumed })),
        import('./prompts').then((m) => behind || m.withdrawReload()),
    ]).catch((error: unknown) => console.warn('account sync not resumed', error));
}

/**
 * Thẻ khác vừa đổi người, mà trang này còn dựng cho người trước. Phải xét cả chủ lẫn lần đồng bộ:
 * thẻ chưa đăng nhập cũng ghi dấu, khi giữ việc chưa gửi.
 */
function checkOwner(oldMark: string | null, newMark: string | null): void {
    const [last, next] = [markOf(oldMark), markOf(newMark)];
    if (next.owner === pageOwner()) {
        const id = signedInUserId();
        // Biểu đồ vẫn phải tải lại: bố cục trong bộ nhớ có thể cũ hơn bản của tài khoản. Dấu chưa
        // đồng bộ lần nào có thể do một thẻ cũ ghi: chờ lần đồng bộ.
        if (behind && id !== null && next.at !== null && !hasTerminal()) resume(id);
        return;
    }
    if (next.owner === last.owner && next.at === last.at) return;
    // Kể cả khi thẻ kia chỉ đăng xuất: ghi tiếp thì bố cục của người đó trở lại máy.
    if (hasTerminal()) blockWrites();
    const detail: SyncEvent = { type: 'accountChanged' };
    window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail }));
}

window.addEventListener('storage', ({ key, oldValue, newValue }) => {
    if (key === SYNC_META_KEY) checkOwner(oldValue, newValue);
});

// Nút Quay lại đưa nguyên trang cũ về, và không phải trình duyệt nào cũng báo lần ghi kho đã lỡ.
let markAtLeave: string | null = null;
window.addEventListener('pagehide', () => (markAtLeave = readMark()));
window.addEventListener('pageshow', ({ persisted }) => {
    if (!persisted) return;
    checkOwner(markAtLeave, readMark());
    if (behind && hasTerminal()) reloadPage();
});

const TEXT_FIELDS =
    'textarea, input:not([type]), input[type=text], input[type=search], [contenteditable]:not([contenteditable=false])';
/** Có chữ người dùng đang gõ dở. Vùng `contenteditable` không nhớ chữ ban đầu: có chữ là tính. */
const hasTypedText = (): boolean =>
    [...document.querySelectorAll<HTMLElement>(TEXT_FIELDS)].some((el) =>
        el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
            ? el.value !== el.defaultValue
            : el.textContent?.trim(),
    );

/** Tự tải lại khi trang đang ẩn, trừ khi có chữ gõ dở. */
function reloadUnseen(): boolean {
    const form = /^(\/en)?\/(account|admin)(\/|$)/.test(location.pathname);
    if (form || !document.hidden || hasTypedText()) return false;
    reloadPage();
    return true;
}

window.addEventListener(SYNC_EVENT, (event) => {
    const { detail } = event as CustomEvent<SyncEvent>;
    if (detail.type !== 'accountChanged') {
        if (!hasTerminal()) keepNews(detail);
        return;
    }
    const first = !behind;
    behind = true;
    if (reloadUnseen()) return;
    if (first) document.addEventListener('visibilitychange', reloadUnseen);
    if (!hasTerminal())
        import('./prompts').then(
            // Trong lúc tải, chính người của trang này có thể đã quay lại.
            (m) => behind && m.offerReload(),
            (error: unknown) => console.warn('account notice not loaded', error),
        );
});
