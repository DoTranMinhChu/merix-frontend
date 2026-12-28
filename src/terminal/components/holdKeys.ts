/**
 * Giữ phím cho một hộp nạp chậm: từ lúc xin mở tới khi ô nhập của hộp vào trang, chữ gõ được gom
 * lại cho ô ấy, phím không tới phím tắt của trang hay của engine. Esc, bấm vào ô nhập khác, hay
 * chunk treo quá lâu thì huỷ lần mở. Gọi trong component.
 */
import { createEffect, onCleanup, type Accessor } from 'solid-js';
import type { NoticeStore } from '../state/notices';

/** Quá ngần này mà ô nhập chưa tới thì coi như không tải được. */
// Dài tới 10 giây vì mạng di động chậm: chunk vẫn tải được mà huỷ sớm thì mất chữ đã gõ.
const GIVE_UP_MS = 10_000;

export interface Held {
    text: string;
    /** Đã nhấn Enter: hộp gửi ngay khi dựng xong. */
    enter: boolean;
}

export function holdKeys(
    open: Accessor<boolean>,
    field: () => Element | null | undefined,
    cancel: () => void,
    notices?: Pick<NoticeStore, 'push'>,
): () => Held {
    let held: Held = { text: '', enter: false };
    createEffect(() => {
        if (!open()) return;
        const hold = (e: KeyboardEvent) => {
            if (field()) return;
            // Không phím nào, kể cả tổ hợp, tới engine hay phím tắt của trang: engine chỉ đọc
            // `key`, nên Ctrl+Backspace cũng xoá hình đang chọn.
            e.stopImmediatePropagation();
            const combo = e.ctrlKey || e.metaKey || e.altKey;
            // Trình duyệt vẫn nhận F1–F12 và tổ hợp của nó (tải lại, đóng tab, ô địa chỉ).
            if (/^F\d/.test(e.key)) return;
            if (combo && !/^(Backspace|Delete|Enter|Escape|k)$/i.test(e.key)) return;
            e.preventDefault();
            if (e.key === 'Escape') cancel();
            // Sau Enter không nhận thêm chữ. Phím lặp là của Enter đã bấm lên nút mở hộp.
            else if (combo || held.enter) return;
            else if (e.key === 'Enter') held.enter = !e.repeat;
            else if (e.key === 'Backspace') held.text = held.text.slice(0, -1);
            else if (e.key.length === 1) held.text += e.key;
        };
        // Người dùng sang gõ ở ô khác: hộp tới sau sẽ giành mất tiêu điểm, nên thôi mở.
        const away = (e: Event) => {
            const at = e.target as Element;
            if (!field() && at.closest?.('input, textarea, select, [contenteditable]')) cancel();
        };
        const giveUp = setTimeout(() => {
            if (field()) return;
            cancel();
            notices?.push('panel.loadFailed');
        }, GIVE_UP_MS);
        window.addEventListener('keydown', hold, true);
        window.addEventListener('pointerdown', away, true);
        onCleanup(() => {
            clearTimeout(giveUp);
            window.removeEventListener('keydown', hold, true);
            window.removeEventListener('pointerdown', away, true);
            held = { text: '', enter: false };
        });
    });
    return () => held;
}
