/**
 * Thông báo ngắn của terminal (chưa lưu được hình vẽ, chưa tính lại được giá…): một danh sách
 * signal, mỗi mục tự tắt sau `NOTICE_MS`. Terminal hiện danh sách trong một vùng `role="status"`
 * luôn có mặt. Cùng một thông báo báo lại thì chỉ tính lại giờ tắt, không chồng thêm dòng.
 */
import { createSignal, onCleanup, type Accessor } from 'solid-js';
import type { TerminalKey } from '../i18n';

export const NOTICE_MS = 6000;

export interface Notice {
    readonly id: number;
    readonly key: TerminalKey;
    readonly params?: Readonly<Record<string, string | number>>;
    /** Nút kèm thông báo (hoàn tác sau khi xoá hết hình); bấm xong thông báo tắt. */
    readonly action?: NoticeAction;
}

export interface NoticeAction {
    readonly labelKey: TerminalKey;
    run(): void;
}

export interface NoticeStore {
    list: Accessor<readonly Notice[]>;
    push(key: TerminalKey, params?: Notice['params'], action?: NoticeAction): void;
    dismiss(id: number): void;
}

export function createNotices(): NoticeStore {
    const [list, setList] = createSignal<readonly Notice[]>([]);
    const timers = new Map<number, ReturnType<typeof setTimeout>>();
    let next = 0;

    const dismiss = (id: number) => {
        clearTimeout(timers.get(id));
        timers.delete(id);
        setList((all) => all.filter((n) => n.id !== id));
    };
    const expire = (id: number) => {
        clearTimeout(timers.get(id));
        timers.set(
            id,
            setTimeout(() => dismiss(id), NOTICE_MS),
        );
    };
    onCleanup(() => {
        for (const timer of timers.values()) clearTimeout(timer);
    });

    return {
        list,
        push(key, params, action) {
            const same = list().find(
                (n) => n.key === key && JSON.stringify(n.params) === JSON.stringify(params),
            );
            if (same) {
                // Nút của lần báo mới nhất: hoàn tác phải nhắm lần xoá vừa rồi, không lần trước.
                if (action) setList((all) => all.map((n) => (n === same ? { ...n, action } : n)));
                return expire(same.id);
            }
            const notice: Notice = {
                id: ++next,
                key,
                ...(params && { params }),
                ...(action && { action }),
            };
            setList((all) => [...all, notice]);
            expire(notice.id);
        },
        dismiss,
    };
}
