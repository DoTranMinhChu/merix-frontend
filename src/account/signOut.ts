/**
 * Script của trang có form đăng xuất (`/account`, `/admin`): đẩy nốt thay đổi rồi mới gửi form, và hỏi
 * trước khi còn thay đổi chưa lên tài khoản. Bấm trước khi file này tới thì form gửi như thường.
 */
import { leftBehind, reloadPage } from './boot';

/** Cho mọi bước từ lúc bấm, kể cả tải câu hỏi. Quá hạn thì đăng xuất luôn, không chờ mạng. */
const MAX_MS = 5000;

/** Câu phải hỏi thay cho việc gửi form; không có thì gửi. */
async function question(form: HTMLFormElement): Promise<(() => void) | undefined> {
    if (!leftBehind()) {
        const sync = await import('./sync');
        const clean = await sync.signOut();
        // `signOut` cũng trả `false` khi đồng bộ chưa từng chạy; lúc đó trạng thái không phải `signedOut`.
        if ((clean || sync.status().state !== 'signedOut') && !leftBehind()) return undefined;
    }
    const prompts = await import('./prompts');
    // Người khác đã đăng nhập ở thẻ khác: gửi form là đăng xuất người đó.
    return leftBehind() ? () => prompts.offerReload(true) : () => prompts.askSignOut(form);
}

/** Chữ lúc chờ là giá trị của `data-sign-out`. Trả hàm đưa nút về như cũ. */
function showBusy(form: HTMLFormElement): () => void {
    const button = form.querySelector('button')!;
    const label = button.textContent;
    button.textContent = form.dataset.signOut || label;
    // Không `disabled`: nút đang có tiêu điểm.
    button.setAttribute('aria-busy', 'true');
    return () => {
        button.textContent = label;
        button.removeAttribute('aria-busy');
    };
}

const busy = new WeakSet<HTMLFormElement>();
document.addEventListener('submit', (event) => {
    const form = event.target as HTMLFormElement;
    if (!form.matches('form[data-sign-out]')) return;
    event.preventDefault();
    if (busy.has(form)) return;
    busy.add(form);
    const restore = showBusy(form);
    const timeout = new Promise<undefined>((resolve) => setTimeout(resolve, MAX_MS));
    void Promise.race([question(form), timeout])
        .catch((error: unknown) => console.warn('account sync failed at sign-out', error))
        .then((ask) => {
            // Gửi form chưa chắc đã rời trang (bấm Dừng, mất mạng): nút phải bấm lại được.
            busy.delete(form);
            restore();
            if (ask) ask();
            else if (leftBehind()) reloadPage();
            else form.submit();
        });
});
