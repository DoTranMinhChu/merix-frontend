/**
 * Số thông báo chưa đọc trên chuông của thanh trên. Nạp bằng `import()` ở mọi trang của người đã đăng
 * nhập, nên file này không import catalog nào: câu cho trình đọc màn hình do máy chủ đặt sẵn trong
 * `data-bell`, với `{n}` là chỗ của số.
 */
import { callCommunity } from './client';

const KEY = 'merix.unread';
/** Số còn mới: mở trang kế tiếp trong khoảng này thì không hỏi lại. */
const FRESH_MS = 60_000;
const EVERY_MS = 5 * 60_000;
const MAX_WAIT_MS = 60 * 60_000;
const LEAVING_MS = 1000;

interface Unread {
    account: string;
    count: number;
    /** Lần hỏi gần nhất. Sau một lỗi thì nó nằm ở tương lai: trước lúc đó không hỏi lại. */
    at: number;
}

/** Số đã cất của đúng tài khoản này; thiếu, hỏng hay của người khác thì như chưa hỏi bao giờ. */
function read(account: string): Unread {
    try {
        const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Unread | null;
        if (
            saved?.account === account &&
            Number.isSafeInteger(saved.count) &&
            saved.at <= Date.now() + MAX_WAIT_MS
        )
            return saved;
    } catch {
        /* Kho bị chặn hay hỏng. */
    }
    return { account, count: 0, at: 0 };
}

function save(state: Unread | null): void {
    try {
        if (state) sessionStorage.setItem(KEY, JSON.stringify(state));
        else sessionStorage.removeItem(KEY);
    } catch {
        /* Không cất được thì trang sau hỏi lại. */
    }
}

let refresh = () => {};
/** Vừa đánh dấu đã đọc: bỏ số cũ và hỏi lại ngay. */
export function refreshBell(): void {
    save(null);
    refresh();
}

export function startBell(link: HTMLAnchorElement): void {
    const account = document.documentElement.dataset.account;
    if (!account) return;
    const badge = link.querySelector<HTMLElement>('[data-count]')!;
    const plain = link.getAttribute('aria-label')!;
    let state = read(account);
    let failures = 0;
    /** Lượt hỏi đang chờ; câu trả lời của lượt đã bị thay thì bỏ. */
    let asking: symbol | null = null;

    const show = () => {
        const text = state.count > 99 ? '99+' : String(state.count);
        badge.hidden = state.count === 0;
        badge.textContent = text;
        link.setAttribute(
            'aria-label',
            state.count ? link.dataset.bell!.replace('{n}', text) : plain,
        );
    };

    const ask = async () => {
        if (document.hidden || asking) return;
        const turn = (asking = Symbol());
        const res = await callCommunity<{ count: number }>('GET', 'unread');
        // Rời trang thì trình duyệt cắt lượt đang hỏi, trước cả `pagehide`: đó không phải lỗi, và trang
        // sau phải hỏi lại ngay. Chờ một chút: trang đã đi thì không ghi được gì nữa.
        if (!res.ok && res.status === 0) await new Promise((done) => setTimeout(done, LEAVING_MS));
        if (asking !== turn) return;
        asking = null;
        if (!res.ok && res.status === 401) {
            // Phiên đã hết hay đã sang người khác: trang này không còn gì để hỏi.
            stop();
            state = { account, count: 0, at: 0 };
            save(null);
            return show();
        }
        if (res.ok && res.data) {
            failures = 0;
            state = { account, count: res.data.count, at: Date.now() };
        } else {
            failures += 1;
            const wait = Math.max(
                FRESH_MS * 2 ** (failures - 1),
                res.ok ? 0 : (res.retryAfter ?? 0) * 1000,
            );
            state.at = Date.now() + Math.min(wait, MAX_WAIT_MS);
        }
        save(state);
        show();
    };
    /** Quay lại thẻ hay tới hẹn: hỏi luôn, trừ khi đang phải chờ sau một lỗi. */
    const wake = () => {
        if (Date.now() >= state.at) void ask();
    };

    const events = new AbortController();
    const { signal } = events;
    const timer = setInterval(wake, EVERY_MS);
    const stop = () => {
        clearInterval(timer);
        events.abort();
        refresh = () => {};
    };
    document.addEventListener('visibilitychange', wake, { signal });
    window.addEventListener('pagehide', () => (asking = null), { signal });
    // Nút Quay lại có thể đưa nguyên trang cũ về, cùng con số cũ.
    window.addEventListener('pageshow', (event) => event.persisted && wake(), { signal });
    refresh = () => {
        asking = null;
        void ask();
    };

    show();
    if (Date.now() >= state.at + FRESH_MS) void ask();
}
