/**
 * Giữ phím cho một hộp nạp chậm: từ lúc xin mở tới khi ô nhập của hộp vào trang, chữ gõ được gom
 * lại cho ô ấy, phím không tới phím tắt của trang hay của engine, Esc huỷ lần mở. Gọi trong component.
 */
import { createEffect, onCleanup, type Accessor } from 'solid-js';

export interface Held {
    text: string;
    /** Đã nhấn Enter: hộp gửi ngay khi dựng xong. */
    enter: boolean;
}

export function holdKeys(
    open: Accessor<boolean>,
    field: () => Element | null | undefined,
    cancel: () => void,
): () => Held {
    let held: Held = { text: '', enter: false };
    createEffect(() => {
        if (!open()) return;
        const hold = (e: KeyboardEvent) => {
            // Tổ hợp phím và F1–F12 vẫn là của trình duyệt.
            if (e.ctrlKey || e.metaKey || e.altKey || /^F\d/.test(e.key) || field()) return;
            e.preventDefault();
            e.stopImmediatePropagation();
            if (e.key === 'Escape') cancel();
            // Sau Enter không nhận thêm chữ. Phím lặp là của Enter đã bấm lên nút mở hộp.
            else if (held.enter) return;
            else if (e.key === 'Enter') held.enter = !e.repeat;
            else if (e.key === 'Backspace') held.text = held.text.slice(0, -1);
            else if (e.key.length === 1) held.text += e.key;
        };
        window.addEventListener('keydown', hold, true);
        onCleanup(() => {
            window.removeEventListener('keydown', hold, true);
            held = { text: '', enter: false };
        });
    });
    return () => held;
}
