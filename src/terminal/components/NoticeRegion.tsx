/**
 * Vùng thông báo của terminal (`state/notices.ts`). Luôn có mặt, như của danh mục: câu báo gắn cùng
 * lúc với vùng thì trình đọc màn hình có thể bỏ qua. Thông báo có nút (hoàn tác) thì nút là một
 * `<button>` thật ngay trong vùng; bấm thì thông báo tắt rồi nút chạy.
 *
 * Như toast của BI: chuột (không phải ngón tay) trên vùng hay focus trong vùng giữ mọi đồng hồ; bấm
 * nút xong thì focus về chỗ cũ trước khi vào vùng, không còn thì về biểu đồ của ô đang chọn, không
 * rơi xuống `<body>` (Delete, Enter khi đó không tới được biểu đồ).
 */
import { createEffect, For, on, Show, type JSX } from 'solid-js';
import type { TerminalT } from '../i18n';
import type { NoticeStore } from '../state/notices';

export function NoticeRegion(props: { notices: NoticeStore; t: TerminalT }): JSX.Element {
    let region!: HTMLDivElement;
    const hold = { pointer: false, focus: false };
    const apply = () => props.notices.hold(hold.pointer || hold.focus);
    /** Chỗ focus đứng trước khi vào vùng, để trả lại. */
    let returnTo: HTMLElement | null = null;

    // Thông báo bị gỡ không phát `pointerleave` hay `focusout`: thả ở đây, kẻo một nút đã bấm giữ
    // mãi mọi thông báo sau. Chuột còn trên vùng thì lần rê kế tiếp giữ lại.
    createEffect(
        on(
            () => props.notices.list(),
            () => {
                hold.pointer = false;
                hold.focus = region.contains(document.activeElement);
                apply();
            },
            { defer: true },
        ),
    );

    const press = (id: number, run: () => void) => {
        props.notices.dismiss(id);
        run();
        const chart = region
            .closest('.terminal')
            ?.querySelector<HTMLElement>('.chart-cell.active .chart-host');
        const back = returnTo?.isConnected ? returnTo : chart;
        if (document.activeElement === null || document.activeElement === document.body) {
            back?.focus();
        }
    };

    return (
        <div
            ref={(el) => (region = el)}
            class="terminal-notices"
            role="status"
            aria-atomic="false"
            onPointerMove={(e) => {
                // Ngón tay đặt lên là đang bấm, không phải đang đọc.
                if (e.pointerType === 'touch' || hold.pointer) return;
                hold.pointer = true;
                apply();
            }}
            onPointerLeave={() => {
                hold.pointer = false;
                apply();
            }}
            onFocusIn={(e) => {
                const from = e.relatedTarget as HTMLElement | null;
                if (from === null || !region.contains(from)) returnTo = from;
                hold.focus = true;
                apply();
            }}
            onFocusOut={(e) => {
                if (region.contains(e.relatedTarget as Node | null)) return;
                hold.focus = false;
                apply();
            }}
        >
            <For each={props.notices.list()}>
                {(n) => (
                    <p>
                        <span>{n.text ?? props.t(n.key!, n.params)}</span>
                        <Show when={n.action}>
                            {(action) => (
                                <button
                                    type="button"
                                    class="btn btn-secondary"
                                    onClick={() => press(n.id, () => action().run())}
                                >
                                    {props.t(action().labelKey)}
                                </button>
                            )}
                        </Show>
                        <Show when={n.closable}>
                            <button
                                type="button"
                                class="btn btn-secondary"
                                onClick={() => press(n.id, () => {})}
                            >
                                {props.t('settings.close')}
                            </button>
                        </Show>
                    </p>
                )}
            </For>
        </div>
    );
}
