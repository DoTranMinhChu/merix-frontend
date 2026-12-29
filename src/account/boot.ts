/**
 * Phần tài khoản nạp ngay trên mọi trang: khởi động đồng bộ, cho terminal chờ lượt kéo đầu, đẩy nốt
 * trước khi đăng xuất, và báo khi thẻ khác đổi người đăng nhập. Mọi thứ còn lại nạp bằng `import()`.
 */
import { browserStorage } from '../terminal/workspace/watchlists';
import { SYNC_EVENT, SYNC_META_KEY } from './announce';
import type { SyncEvent } from './sync';

/** Quá hạn này thì đăng xuất luôn: người dùng không phải chờ mạng. */
const SIGN_OUT_MAX_MS = 5000;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function signedInUserId(): number | null {
    const id = Number(document.documentElement.dataset.account || NaN);
    return Number.isSafeInteger(id) ? id : null;
}

function hasMeta(): boolean {
    try {
        return browserStorage()?.getItem(SYNC_META_KEY) != null;
    } catch {
        return false;
    }
}

let waiting = false;
/** `false` khi trang còn chờ và chưa đọc kho: bản kéo về lúc đó hiện được ngay. */
export const pageConsumed = (): boolean => !waiting;

async function begin(): Promise<void> {
    const id = signedInUserId();
    if (id === null && !hasMeta()) return;
    const sync = await import('./sync');
    if (id === null) sync.cleanupSignedOut();
    else await sync.start(id, { pageConsumed });
}

let ready: Promise<void> | undefined;
/** Chạy một lần mỗi trang; xong khi lượt kéo đầu xong. Không bao giờ reject. */
export const accountReady = (): Promise<void> =>
    (ready ??= begin().catch((error: unknown) => console.warn('account sync not started', error)));

/** Sự kiện phát trong lượt kéo đầu, trước khi terminal gắn xong để nghe. */
const early: SyncEvent[] = [];
const keepEarly = (event: Event) => void early.push((event as CustomEvent<SyncEvent>).detail);

/** Gọi trước khi trang đọc kho. Chờ dữ liệu của tài khoản, nhưng không quá `ms`. */
export async function waitForAccount(ms: number): Promise<void> {
    waiting = true;
    window.addEventListener(SYNC_EVENT, keepEarly);
    await Promise.race([accountReady(), sleep(ms)]);
    waiting = false;
}

/** Từ lúc gọi, người gọi tự nghe `SYNC_EVENT`. */
export function takeEarlyEvents(): SyncEvent[] {
    window.removeEventListener(SYNC_EVENT, keepEarly);
    return early.splice(0);
}

/** `true` khi còn thay đổi chưa lên tài khoản, nên phải hỏi trước khi đăng xuất. */
async function keepsChanges(): Promise<boolean> {
    const sync = await import('./sync');
    // `signOut` cũng trả `false` khi đồng bộ chưa từng chạy; lúc đó trạng thái không phải `signedOut`.
    return !(await sync.signOut()) && sync.status().state === 'signedOut';
}

const signingOut = new WeakSet<HTMLFormElement>();
document.addEventListener('submit', (event) => {
    const form = event.target as HTMLFormElement;
    if (!form.matches('form[data-sign-out]')) return;
    event.preventDefault();
    if (signingOut.has(form)) return;
    signingOut.add(form);
    void Promise.race([keepsChanges(), sleep(SIGN_OUT_MAX_MS)])
        .then(async (kept) => {
            if (kept) (await import('./prompts')).askSignOut(form);
            else form.submit();
        })
        .catch((error: unknown) => {
            console.warn('account sync failed at sign-out', error);
            form.submit();
        });
});

function markOf(raw: string | null): { owner: unknown; at: unknown } {
    try {
        const meta = JSON.parse(raw ?? 'null');
        return { owner: meta?.userId ?? null, at: meta?.lastSyncAt ?? null };
    } catch {
        return { owner: null, at: null };
    }
}

/**
 * Thẻ khác vừa đăng nhập, đăng xuất hay đổi người, mà trang này còn dựng cho người trước: đồng bộ ở đây
 * chưa chạy hay đã dừng. Chỉ mời tải lại, không tự tải: form đang gõ hay công thức đang viết sẽ mất.
 * Phải có thay đổi về chủ hay lần đồng bộ: thẻ chưa đăng nhập cũng ghi dấu, khi giữ việc chưa gửi.
 */
window.addEventListener('storage', ({ key, oldValue, newValue }) => {
    if (key !== SYNC_META_KEY) return;
    const [last, next] = [markOf(oldValue), markOf(newValue)];
    if (next.owner === signedInUserId() || (next.owner === last.owner && next.at === last.at))
        return;
    const detail: SyncEvent = { type: 'accountChanged' };
    window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail }));
});
window.addEventListener(SYNC_EVENT, (event) => {
    const { type } = (event as CustomEvent<SyncEvent>).detail;
    // Terminal có vùng thông báo riêng.
    if (type !== 'accountChanged' || document.getElementById('terminal-root')) return;
    import('./prompts').then(
        (m) => m.offerReload(),
        (error: unknown) => console.warn('account notice not loaded', error),
    );
});
