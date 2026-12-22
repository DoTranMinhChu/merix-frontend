/**
 * Tiêu điểm của hộp thoại không chặn trong ô (bảng thuộc tính hình vẽ, hộp cài đặt chỉ báo), gọi
 * trong component: dựng xong thì tiêu điểm vào hộp; gỡ thì trả về chỗ mở, nhưng chỉ khi tiêu điểm
 * thật sự mất (về `body`, hay còn nằm trên phần tử đã rời trang). Thứ khác đã nhận tiêu điểm, như
 * ngăn kéo điện thoại vừa mở bằng thẻ, nút bút hay Alt+I, thì để yên: không kéo tiêu điểm về nút
 * bánh răng nằm khuất sau ngăn.
 */
import { onCleanup, onMount } from 'solid-js';

export function holdDialogFocus(box: () => HTMLElement | undefined, restore?: () => void): void {
    const opener = document.activeElement as HTMLElement | null;
    onMount(() => box()?.focus());
    onCleanup(() => {
        // Sau lượt cập nhật này: nút mở (bánh răng) hiện lại rồi mới nhận tiêu điểm.
        queueMicrotask(() => {
            const now = document.activeElement;
            if (now !== null && now !== document.body && now.isConnected) return;
            if (restore) restore();
            else if (opener?.isConnected) opener.focus();
        });
    });
}
