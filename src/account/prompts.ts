/** Hai lời hỏi hiếm gặp của tài khoản, dựng bằng DOM vì mọi trang đều có thể cần. Luôn nạp bằng `import()`. */
import { clientTranslations } from '@core/i18n';
import { reloadPage } from './boot';
import { accountTranslations } from './i18n';

function alertBox(className: string, text: string, buttons: [string, () => void][]): HTMLElement {
    const box = document.createElement('div');
    box.setAttribute('role', 'alert');
    box.className = `border border-[var(--color-warn)] rounded px-3 py-3 text-sm ${className}`;
    const message = document.createElement('p');
    message.textContent = text;
    const row = document.createElement('div');
    row.className = 'flex flex-wrap gap-2 mt-3';
    for (const [label, run] of buttons) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'border border-[var(--color-control)] rounded px-3 py-2';
        button.textContent = label;
        button.addEventListener('click', run);
        row.append(button);
    }
    box.append(message, row);
    return box;
}

let asked: HTMLElement | undefined;
/** Đồng bộ đã dừng sau `signOut`, nên "ở lại" phải tải lại trang. */
export function askSignOut(form: HTMLFormElement): void {
    const t = accountTranslations(clientTranslations().locale);
    asked?.remove();
    asked = alertBox('w-full mt-3', t('signOutKept'), [
        [t('signOutStay'), reloadPage],
        [t('signOutAnyway'), () => form.submit()],
    ]);
    form.after(asked);
    asked.querySelector('button')!.focus();
}

let offered: HTMLElement | undefined;
/** `focus` khi người dùng vừa bấm một nút; tự hiện thì không giật tiêu điểm. */
export function offerReload(focus = false): void {
    if (!offered) {
        const t = accountTranslations(clientTranslations().locale);
        offered = alertBox(
            'fixed inset-x-4 bottom-4 z-[100] mx-auto max-w-md bg-[var(--color-panel)]',
            t('changed'),
            [[t('reload'), reloadPage]],
        );
        document.body.append(offered);
        // Chừa chỗ để cuộn được cuối trang (nút đăng xuất ở đó) lên trên hộp.
        document.body.style.paddingBottom = `${offered.offsetHeight + 32}px`;
    }
    if (focus) offered.querySelector('button')!.focus();
}

/** Không còn lý do phải tải lại. */
export function withdrawReload(): void {
    if (!offered) return;
    offered.remove();
    offered = undefined;
    document.body.style.paddingBottom = '';
}
