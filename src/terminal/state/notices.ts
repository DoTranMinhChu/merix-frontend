/**
 * Thông báo ngắn của terminal (chưa lưu được hình vẽ, chưa tính lại được giá…): một danh sách
 * signal, mỗi mục tự tắt sau `NOTICE_MS` (có nút thì `NOTICE_ACTION_MS`). Terminal hiện danh sách
 * trong một vùng `role="status"` luôn có mặt. Cùng một thông báo (không nút) báo lại thì chỉ tính lại
 * giờ tắt, không chồng thêm dòng.
 */
import { createSignal, onCleanup, type Accessor } from 'solid-js';
import type { TerminalKey } from '../i18n';

export const NOTICE_MS = 6000;
/** Thông báo có nút (hoàn tác) sống lâu hơn, như toast của BI. */
export const NOTICE_ACTION_MS = 10_000;

export interface Notice {
    readonly id: number;
    /** Không có khi thông báo mang sẵn `text`. */
    readonly key?: TerminalKey;
    readonly params?: Readonly<Record<string, string | number>>;
    /** Câu đã dịch, của phần có catalog riêng nạp chậm. */
    readonly text?: string;
    /** Không tự tắt. */
    readonly sticky?: boolean;
    /** Có nút đóng. */
    readonly closable?: boolean;
    /** Nút kèm thông báo (hoàn tác sau khi xoá hết hình); bấm xong thông báo tắt. */
    readonly action?: NoticeAction;
}

export interface NoticeAction {
    readonly labelKey: TerminalKey;
    run(): void;
    /** Thông báo đã tắt (hết giờ, bấm nút, hay bị tắt sớm): gỡ những gì nút còn theo dõi. */
    onClose?(): void;
}

export interface NoticeStore {
    list: Accessor<readonly Notice[]>;
    /** Trả id của thông báo (để tắt sớm). */
    push(key: TerminalKey, params?: Notice['params'], action?: NoticeAction): number;
    /**
     * Câu đã dịch sẵn. Không `closable` thì chỉ có nút của `action`. Ở lại tới khi bấm một nút, trừ khi
     * không `sticky`: lúc đó tự tắt như mọi thông báo.
     */
    show(
        text: string,
        action: NoticeAction | undefined,
        closable: boolean,
        sticky?: boolean,
    ): number;
    dismiss(id: number): void;
    /** Giữ mọi đồng hồ (chuột hay focus trong vùng); thả ra thì đếm lại từ đầu. */
    hold(on: boolean): void;
}

export function createNotices(): NoticeStore {
    const [list, setList] = createSignal<readonly Notice[]>([]);
    const timers = new Map<number, ReturnType<typeof setTimeout>>();
    let next = 0;

    const dismiss = (id: number) => {
        clearTimeout(timers.get(id));
        timers.delete(id);
        const gone = list().find((n) => n.id === id);
        setList((all) => all.filter((n) => n.id !== id));
        gone?.action?.onClose?.();
    };
    /** Người đọc đang trỏ chuột hay focus vào vùng: mọi đồng hồ dừng. */
    let held = false;
    const expire = (n: Notice) => {
        clearTimeout(timers.get(n.id));
        timers.delete(n.id);
        if (held || n.sticky) return;
        const ms = n.action ? NOTICE_ACTION_MS : NOTICE_MS;
        timers.set(
            n.id,
            setTimeout(() => dismiss(n.id), ms),
        );
    };
    onCleanup(() => {
        for (const timer of timers.values()) clearTimeout(timer);
    });

    return {
        list,
        push(key, params, action) {
            // Thông báo có nút không gộp: mỗi lần xoá (có thể trên ô khác) giữ nút hoàn tác riêng.
            const same =
                !action &&
                list().find(
                    (n) =>
                        !n.action &&
                        n.key === key &&
                        JSON.stringify(n.params) === JSON.stringify(params),
                );
            if (same) {
                expire(same);
                return same.id;
            }
            const notice: Notice = {
                id: ++next,
                key,
                ...(params && { params }),
                ...(action && { action }),
            };
            setList((all) => [...all, notice]);
            expire(notice);
            return notice.id;
        },
        show(text, action, closable, sticky = true) {
            const notice = { id: ++next, text, closable, sticky, ...(action && { action }) };
            setList((all) => [...all, notice]);
            expire(notice);
            return notice.id;
        },
        dismiss,
        hold(on) {
            if (on === held) return;
            held = on;
            // Thả ra thì mỗi thông báo được trọn thời gian của nó, không tắt ngay dưới tay.
            for (const n of list()) expire(n);
        },
    };
}
