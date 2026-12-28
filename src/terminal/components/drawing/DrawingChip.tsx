/**
 * Dải "Đang vẽ: …" của điện thoại, trên ô biểu đồ khi đang cầm công cụ. Dựa trên broker_intelligence
 * `App.tsx` (`750b1eb`, phần `armed-chip`); đã sửa: viết lại bằng Solid trên store vẽ, ghi rõ
 * "Đang vẽ" trước tên công cụ, vùng `role="status"` luôn có mặt (chỉ nội dung đổi, trình đọc màn
 * hình mới đọc). Nút ✕ đặt công cụ xuống (`pickTool(null)`). Tẩy của điện thoại đang bật thì dải ghi
 * "Đang tẩy" và nút ✕ tắt tẩy (thêm, BI không có tẩy trên điện thoại). Khi đang vẽ dở một đường nhiều điểm,
 * nút "Xong · Huỷ" đứng thay chỗ dải này (`ChartCell`).
 */
import { Show, type JSX } from 'solid-js';
import { toolEntry } from '../../drawings/groups';
import type { TerminalT } from '../../i18n';
import type { DrawingStore } from '../../state/drawing';
import { Icon } from '../icons';

export function DrawingChip(props: {
    store: DrawingStore;
    t: TerminalT;
    /** Tẩy của điện thoại đang bật (không cầm công cụ): dải ghi "Đang tẩy", nút ✕ tắt tẩy. */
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
