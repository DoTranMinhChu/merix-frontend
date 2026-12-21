/**
 * Khung cho mọi bảng nạp chậm (`lazy()`): bảng thuộc tính, cây đối tượng, bảng công cụ điện thoại.
 * Chunk không tải được (mất mạng, trang vừa có bản mới nên tên chunk đổi) thì lỗi dừng ở đây thay vì
 * ném khỏi lượt cập nhật: bảng đóng qua `onFail` và có thông báo `panel.loadFailed`. Lần mở sau
 * `lazy()` thử tải lại.
 */
import { ErrorBoundary, Suspense, type JSX } from 'solid-js';
import type { NoticeStore } from '../state/notices';

export function LazyPanel(props: {
    /** Đưa giao diện về chỗ không cần bảng này (đóng bảng, về trang khác). */
    onFail(): void;
    notices?: Pick<NoticeStore, 'push'>;
    children: JSX.Element;
}): JSX.Element {
    return (
        <ErrorBoundary
            // Có tham số thì Solid (bản dev) không in lỗi ra console: thông báo đã nói thay.
            fallback={(_error) => {
                // Sau lượt cập nhật đang chạy: `onFail` gỡ chính khung này.
                queueMicrotask(() => {
                    props.onFail();
                    props.notices?.push('panel.loadFailed');
                });
                return null;
            }}
        >
            <Suspense>{props.children}</Suspense>
        </ErrorBoundary>
    );
}
