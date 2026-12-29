/** Hai lời hỏi hiếm gặp của tài khoản, dựng bằng DOM vì mọi trang đều có thể cần. Luôn nạp bằng `import()`. */
import { clientTranslations } from '@core/i18n';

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

/** Đồng bộ đã dừng sau `signOut`, nên "ở lại" phải tải lại trang. */
export function askSignOut(form: HTMLFormElement): void {
    const t = clientTranslations();
    const box = alertBox('w-full mt-3', t('account.signOutKept'), [
        [t('account.signOutStay'), () => location.reload()],
        [t('account.signOutAnyway'), () => form.submit()],
    ]);
    form.after(box);
    box.querySelector('button')!.focus();
}

let offered = false;
export function offerReload(): void {
    if (offered) return;
    offered = true;
    const t = clientTranslations();
    document.body.append(
        alertBox(
            'fixed inset-x-4 bottom-4 z-[100] mx-auto max-w-md bg-[var(--color-panel)]',
            t('account.changed'),
            [[t('account.reload'), () => location.reload()]],
        ),
    );
}
