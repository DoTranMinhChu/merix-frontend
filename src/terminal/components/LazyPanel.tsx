/**
 * Khung cho mọi bảng nạp chậm (`lazy()`): bảng thuộc tính, cây đối tượng, bảng công cụ điện thoại.
 * Chunk không tải được (mất mạng, trang vừa có bản mới nên tên chunk đổi) thì lỗi dừng ở đây thay vì
 * ném khỏi lượt cập nhật: bảng đóng qua `onFail` và có thông báo `panel.loadFailed`. Lần mở sau
 * `lazy()` thử tải lại.
 */
import { ErrorBoundary, lazy, Suspense, type JSX } from 'solid-js';
import type { NoticeStore } from '../state/notices';

/**
 * Trình duyệt chỉ báo luôn nạp chậm: chunk riêng, tải lần đầu bấm "Chỉ báo", Alt+I hay mở trang
 * chỉ báo của thanh bên. Một khai báo cho hộp thoại, thanh bên và ngăn kéo điện thoại.
 */
export const LazyIndicatorBrowser = lazy(() =>
    import('./indicators/IndicatorBrowser').then((m) => ({ default: m.IndicatorBrowser })),
);

/** Hộp phím tắt: chunk riêng, tải lần đầu bấm `?`. */
export const LazyShortcutHelp = lazy(() =>
    import('./ShortcutHelp').then((m) => ({ default: m.ShortcutHelp })),
);

/** Bảng lệnh (Ctrl/Cmd+K): cả danh sách lệnh nằm trong chunk này. */
export const LazyCommandPalette = lazy(() =>
    import('./CommandPalette').then((m) => ({ default: m.CommandPaletteHost })),
);

/** Phát lại (trạng thái, lớp chọn nến, thanh phát lại): chunk riêng, tải lần đầu phát lại. */
export const LazyReplayController = lazy(() =>
    import('./replay/ReplayController').then((m) => ({ default: m.ReplayController })),
);

export function LazyPanel(props: {
    /** Đưa giao diện về chỗ không cần bảng này (đóng bảng, về trang khác). */
    onFail(): void;
    notices?: Pick<NoticeStore, 'push'>;
    /** Hiện trong lúc chunk đang tải (ô giữ chỗ cùng cỡ); mặc định không hiện gì. */
    fallback?: JSX.Element;
    children: JSX.Element;
}): JSX.Element {
    return (
        <ErrorBoundary
            fallback={(error: unknown) => {
                // Mọi lỗi dựng bảng tới đây, không chỉ chunk hỏng: in ra để còn lần được nguyên do.
                console.error(error);
                // Sau lượt cập nhật đang chạy: `onFail` gỡ chính khung này.
                queueMicrotask(() => {
                    props.onFail();
                    props.notices?.push('panel.loadFailed');
                });
                return null;
            }}
        >
            <Suspense fallback={props.fallback}>{props.children}</Suspense>
        </ErrorBoundary>
    );
}
