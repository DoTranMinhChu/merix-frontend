/**
 * Vùng thông báo của terminal (`state/notices.ts`). Luôn có mặt, như của danh mục: câu báo gắn cùng
 * lúc với vùng thì trình đọc màn hình có thể bỏ qua. Thông báo có nút (hoàn tác) thì nút là một
 * `<button>` thật ngay trong vùng; bấm thì chạy và thông báo tắt.
 */
import { For, Show, type JSX } from 'solid-js';
import type { TerminalT } from '../i18n';
import type { NoticeStore } from '../state/notices';

export function NoticeRegion(props: { notices: NoticeStore; t: TerminalT }): JSX.Element {
    return (
        <div class="terminal-notices" role="status" aria-atomic="false">
            <For each={props.notices.list()}>
                {(n) => (
                    <p>
                        <span>{props.t(n.key, n.params)}</span>
                        <Show when={n.action}>
                            {(action) => (
                                <button
                                    type="button"
                                    class="name-button"
                                    onClick={() => {
                                        props.notices.dismiss(n.id);
                                        action().run();
                                    }}
                                >
                                    {props.t(action().labelKey)}
                                </button>
                            )}
                        </Show>
                    </p>
                )}
            </For>
        </div>
    );
}
