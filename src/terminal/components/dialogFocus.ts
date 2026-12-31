/**
 * Cho hộp thoại không chặn; gọi trong component. Gỡ hộp thì trả tiêu điểm về chỗ mở chỉ khi tiêu
 * điểm thật sự mất (về `body`, hay nằm trên phần tử đã rời trang); thứ khác đã nhận tiêu điểm thì
 * để yên.
 */
import { onCleanup, onMount } from 'solid-js';

/**
 * Tab đi vòng trong hộp `aria-modal`: ở mép (hay tiêu điểm đang ở chính hộp, hoặc đã lọt ra ngoài)
 * thì sang mép kia; ở giữa thì để trình duyệt.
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

/** Về chỗ mở nếu nó còn trên trang (và không là `body`), không thì về `fallback`. */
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
        // Sau lượt cập nhật này: nút mở hiện lại rồi mới nhận tiêu điểm.
        queueMicrotask(() => {
            const now = document.activeElement;
            if (now !== null && now !== document.body && now.isConnected) return;
            if (restore) restore();
            else focusBack(opener);
        });
    });
}
