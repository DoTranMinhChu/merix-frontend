/**
 * Dải "Đang vẽ: …" của điện thoại, trên ô biểu đồ khi đang cầm công cụ. Dựa trên broker_intelligence
 * `App.tsx` (`750b1eb`, phần `armed-chip`); đã sửa: viết lại bằng Solid trên store vẽ, ghi rõ
 * "Đang vẽ" trước tên công cụ, vùng `role="status"` luôn có mặt (chỉ nội dung đổi, trình đọc màn
 * hình mới đọc). Nút ✕ đặt công cụ xuống (`pickTool(null)`). Khi đang vẽ dở một đường nhiều điểm,
 * nút "Xong · Huỷ" đứng thay chỗ dải này (`ChartCell`).
 */
import { Show, type JSX } from 'solid-js';
import { toolEntry } from '../../drawings/groups';
import type { TerminalT } from '../../i18n';
import type { DrawingStore } from '../../state/drawing';
import { Icon } from '../icons';

export function DrawingChip(props: { store: DrawingStore; t: TerminalT }): JSX.Element {
    const tool = () => {
        const kind = props.store.view.tool;
        return kind === null ? undefined : toolEntry(kind)?.tool;
    };
    return (
        <div class="drawing-chip-status" role="status">
            <Show when={tool()}>
                {(entry) => (
                    <div class="drawing-chip">
                        <span>{props.t('phone.drawingWith', { tool: props.t(entry().key) })}</span>
                        <button
                            type="button"
                            class="drawing-chip-stop"
                            title={props.t('phone.stopDrawing')}
                            aria-label={props.t('phone.stopDrawing')}
                            onClick={() => props.store.actions.pickTool(null)}
                        >
                            <Icon name="close" />
                        </button>
                    </div>
                )}
            </Show>
        </div>
    );
}
