/**
 * Tiêu điểm của hộp thoại không chặn trong ô (bảng thuộc tính hình vẽ, hộp cài đặt chỉ báo), gọi
 * trong component: dựng xong thì tiêu điểm vào hộp; gỡ thì trả về chỗ mở, nhưng chỉ khi tiêu điểm
 * thật sự mất (về `body`, hay còn nằm trên phần tử đã rời trang). Thứ khác đã nhận tiêu điểm, như
 * ngăn kéo điện thoại vừa mở bằng thẻ, nút bút hay Alt+I, thì để yên: không kéo tiêu điểm về nút
 * bánh răng nằm khuất sau ngăn.
 */
import { onCleanup, onMount } from 'solid-js';

/**
 * Tab và Shift+Tab đi vòng trong hộp `aria-modal`: ở mép (hay tiêu điểm đang ở chính hộp, hoặc đã
 * lọt ra ngoài) thì sang mép kia; ở giữa thì để trình duyệt.
 */
export function trapTab(event: KeyboardEvent, box: HTMLElement, selector: string): void {
    const stops = [...box.querySelectorAll<HTMLElement>(selector)];
    const first = stops[0];
    const last = stops[stops.length - 1];
    const active = document.activeElement;
    const edge = event.shiftKey ? first : last;
    if (active !== edge && active !== box && box.contains(active)) return;
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
}

/** Trả tiêu điểm về chỗ mở nếu nó còn trên trang (và không là `body`), không thì về `fallback`. */
export function focusBack(
    opener: HTMLElement | null | undefined,
    fallback?: HTMLElement | null,
): void {
    (opener?.isConnected && opener !== document.body ? opener : fallback)?.focus();
}

export function holdDialogFocus(box: () => HTMLElement | undefined, restore?: () => void): void {
    const opener = document.activeElement as HTMLElement | null;
    onMount(() => box()?.focus());
    onCleanup(() => {
        // Sau lượt cập nhật này: nút mở (bánh răng) hiện lại rồi mới nhận tiêu điểm.
        queueMicrotask(() => {
            const now = document.activeElement;
            if (now !== null && now !== document.body && now.isConnected) return;
            if (restore) restore();
            else focusBack(opener);
        });
    });
}
