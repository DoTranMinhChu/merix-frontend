/**
 * Hộp nhỏ khi không ghi được clipboard: ô chỉ đọc chọn sẵn liên kết để chép tay (luôn nạp chậm).
 * Esc bắt ở pha capture, như các hộp khác của terminal.
 */
import { onCleanup, type JSX } from 'solid-js';
import type { TerminalT } from '../i18n';
import '../i18n/vi-panels';

export function LinkPrompt(props: { url: string; t: TerminalT; onClose(): void }): JSX.Element {
    const onKey = (e: KeyboardEvent) => {
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopImmediatePropagation();
        props.onClose();
    };
    document.addEventListener('keydown', onKey, true);
    onCleanup(() => document.removeEventListener('keydown', onKey, true));
    return (
        <div class="link-prompt" role="dialog" aria-label={props.t('toolbar.linkPrompt')}>
            <p>{props.t('toolbar.linkFailed')}</p>
            <input
                ref={(el) => queueMicrotask(() => (el.focus(), el.select()))}
                readOnly
                value={props.url}
                aria-label={props.t('toolbar.linkPrompt')}
            />
            <button type="button" class="btn btn-secondary" onClick={() => props.onClose()}>
                {props.t('settings.close')}
            </button>
        </div>
    );
}
