import { createSignal } from 'solid-js';
import {
    newInstance,
    patchInstance,
    restoreInstance,
    type IndicatorInstance,
} from '../indicators/instance';
import { isBuiltinId } from '../indicators/registry';
import { SLOTS_PER_LAYOUT, type TerminalWorkspace } from '../workspace/storage';
import type { NoticeStore } from './notices';
import type { WorkspaceActions } from './workspace';

/** Ô, phiên bản, và nút đã mở để trả tiêu điểm khi đóng. */
export interface SettingsTarget {
    readonly slot: number;
    readonly id: string;
    readonly opener: HTMLElement | null;
}

/** Bánh răng của chú giải và của cây đối tượng cùng đặt nó, ô `slot` dựng hộp. */
export interface SettingsChannel {
    target(): SettingsTarget | null;
    set(next: SettingsTarget | null): void;
}

/**
 * Mở lại đúng hộp đang mở thì giữ nguyên hộp và bản chụp cho nút Huỷ. `onOpen` chạy trước khi một
 * hộp mở.
 */
export function createSettingsChannel(onOpen: () => void = () => {}): SettingsChannel {
    const [target, setTarget] = createSignal<SettingsTarget | null>(null);
    return {
        target,
        set(next) {
            const current = target();
            if (next !== null && current?.slot === next.slot && current.id === next.id) return;
            if (next !== null) onOpen();
            setTarget(next);
        },
    };
}

/**
 * Hoàn tác chèn lại đúng chỗ cũ vào danh sách lúc bấm (`list`), qua `restoreInstance`: bấm lần hai
 * hay danh sách đã đầy thì thôi.
 */
export function removeWithUndo(
    actions: Pick<WorkspaceActions, 'removeIndicator' | 'setIndicators'>,
    notices: Pick<NoticeStore, 'push'> | undefined,
    index: number,
    id: string,
    name: string,
    list: () => readonly IndicatorInstance[],
): void {
    const gone = actions.removeIndicator(index, id);
    if (gone === null) return;
    notices?.push(
        'legend.removed',
        { name },
        {
            labelKey: 'toast.undo',
            run: () => actions.setIndicators(index, restoreInstance(list(), gone.removed, gone.at)),
        },
    );
}

/**
 * `sma:20,macd` của liên kết `#indicator=`: mỗi phần là id dựng sẵn, `:<số>` là tham số `length`.
 * `null` khi liên kết sai.
 */
export function fromLink(text: string): IndicatorInstance[] | null {
    const out: IndicatorInstance[] = [];
    for (const part of text.split(',')) {
        const [, id, length] = /^([a-zA-Z]+)(?::(\d+))?$/.exec(part) ?? [];
        if (!isBuiltinId(id)) return null;
        const inst = newInstance(id);
        out.push(length ? patchInstance(inst, { params: { length: Number(length) } }) : inst);
    }
    return out;
}

/** Dấu của một danh sách để biết người dùng đã sửa gì chưa; chiều cao khung không tính là sửa. */
const signature = (list: readonly IndicatorInstance[] | undefined) =>
    JSON.stringify(list?.map((each) => ({ ...each, height: undefined })));

/**
 * Thay toàn bộ danh sách của ô `index`; hoàn tác trả về đúng ô đó dù ô đang chọn đã đổi. Ô đã bị
 * sửa sau khi áp, hay bố cục đã ẩn ô, thì báo `indicators.templateUndoStale` chứ không xoá việc làm
 * sau đó.
 */
export function applySetWithUndo(
    store: { ws: TerminalWorkspace; actions: Pick<WorkspaceActions, 'setIndicators'> },
    notices: Pick<NoticeStore, 'push'>,
    index: number,
    list: readonly IndicatorInstance[],
    name: string,
): void {
    const { ws, actions } = store;
    const current = () =>
        index < SLOTS_PER_LAYOUT[ws.layout] ? ws.slots[index]?.indicators : undefined;
    // Bản sao: `commit` dùng `reconcile`, sửa mảng của store tại chỗ.
    const previous = [...(current() ?? [])];
    actions.setIndicators(index, list);
    const applied = signature(current());
    notices.push(
        'indicators.templateApplied',
        { name },
        {
            labelKey: 'toast.undo',
            run: () => {
                if (current() !== undefined && signature(current()) === applied)
                    actions.setIndicators(index, previous);
                else notices.push('indicators.templateUndoStale');
            },
        },
    );
}
