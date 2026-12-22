/**
 * Gỡ chỉ báo kèm nút hoàn tác, dùng chung cho chú giải và cây đối tượng (PF6), như toast "Đã gỡ" của
 * broker_intelligence (`750b1eb`); và tín hiệu cấp trang của hộp cài đặt chỉ báo.
 */
import { restoreInstance, type IndicatorInstance } from '../indicators/instance';
import type { NoticeStore } from './notices';
import type { WorkspaceActions } from './workspace';

/** Hộp cài đặt chỉ báo đang mở của trang: ô, phiên bản, và nút đã mở để trả tiêu điểm khi đóng. */
export interface SettingsTarget {
    readonly slot: number;
    readonly id: string;
    readonly opener: HTMLElement | null;
}

/**
 * Tín hiệu cấp trang của hộp cài đặt (PF6), như `propertiesId` của store vẽ: bánh răng của chú giải
 * và của cây đối tượng cùng đặt nó, ô `slot` dựng hộp.
 */
export interface SettingsChannel {
    target(): SettingsTarget | null;
    set(next: SettingsTarget | null): void;
}

/**
 * Gỡ `id` khỏi ô `index` và báo "Đã gỡ {name}" có nút hoàn tác. Hoàn tác chèn lại đúng chỗ cũ vào
 * danh sách lúc bấm (`list`), qua `restoreInstance`: bấm lần hai hay danh sách đã đầy thì thôi.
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
