/** Vùng `role="status"` luôn có mặt, chỉ nội dung đổi, thì trình đọc màn hình mới đọc. */
import { Show, type JSX } from 'solid-js';
import { toolEntry } from '../../drawings/groups';
import type { TerminalT } from '../../i18n';
import type { DrawingStore } from '../../state/drawing';
import { Icon } from '../icons';

export function DrawingChip(props: {
    store: DrawingStore;
    t: TerminalT;
    /** Dải ghi "Đang tẩy", nút ✕ tắt tẩy. */
    erasing?: boolean;
    onStopErasing?(): void;
}): JSX.Element {
    const chip = () => {
        const kind = props.store.view.tool;
        const entry = kind === null ? undefined : toolEntry(kind)?.tool;
        if (entry)
            return {
                text: props.t('phone.drawingWith', { tool: props.t(entry.key) }),
                stop: props.t('phone.stopDrawing'),
                run: () => props.store.actions.pickTool(null),
            };
        if (props.erasing)
            return {
                text: props.t('phone.erasing'),
                stop: props.t('phone.stopErasing'),
                run: () => props.onStopErasing?.(),
            };
        return undefined;
    };
    return (
        <div class="drawing-chip-status" role="status">
            <Show when={chip()}>
                {(c) => (
                    <div class="drawing-chip">
                        <span>{c().text}</span>
                        <button
                            type="button"
                            class="drawing-chip-stop"
                            title={c().stop}
                            aria-label={c().stop}
                            onClick={() => c().run()}
                        >
                            <Icon name="close" />
                        </button>
                    </div>
                )}
            </Show>
        </div>
    );
}
