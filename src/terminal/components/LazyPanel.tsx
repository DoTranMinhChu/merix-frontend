/**
 * Chunk không tải được (mất mạng, bản mới đổi tên chunk) thì lỗi dừng ở đây thay vì ném khỏi lượt
 * cập nhật: bảng đóng qua `onFail` và có thông báo. Lần mở sau `lazy()` thử tải lại.
 */
import {
    createSignal,
    ErrorBoundary,
    lazy,
    onCleanup,
    onMount,
    Show,
    Suspense,
    type JSX,
} from 'solid-js';
import type { NoticeStore } from '../state/notices';
import { useInMenu } from './MenuButton';

/** Một khai báo cho hộp thoại, thanh bên và ngăn kéo, để chỉ có một chunk. */
export const LazyIndicatorBrowser = lazy(() =>
    import('./indicators/IndicatorBrowser').then((m) => ({ default: m.IndicatorBrowser })),
);

export function LazyPanel(props: {
    /** Đưa giao diện về chỗ không cần bảng này. */
    onFail(): void;
    notices?: Pick<NoticeStore, 'push'>;
    /** Hiện trong lúc chunk đang tải; mặc định không hiện gì. */
    fallback?: JSX.Element;
    children: JSX.Element;
}): JSX.Element {
    return (
        <ErrorBoundary
            fallback={(error: unknown) => {
                // Mọi lỗi dựng bảng tới đây, không chỉ chunk hỏng: in ra để tìm được nguyên do.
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

/**
 * Gọi `run(here)` khi mọi chunk của `LazyPanel` chứa nó đã tới và đã vào trang: `Suspense` hoãn
 * effect của các con tới lúc ấy. `here` là phần tử rỗng đặt tại chỗ.
 */
export function OnArrive(props: { run(here: HTMLElement): void }): JSX.Element {
    let here: HTMLElement | undefined;
    onMount(() => props.run(here!));
    return <span ref={(el) => (here = el)} hidden />;
}

/**
 * Nút menu nạp chậm mà nút mở nằm trong chính chunk. Trong lúc chunk đang tới, một nút giữ chỗ cùng
 * dáng đứng thay: lần bấm lên nó được giữ rồi bấm lại vào nút thật, tiêu điểm cũng sang nút thật.
 * Chunk hỏng thì bấm nút giữ chỗ là tải lại.
 */
export function LazyMenu(props: {
    label: string;
    class: string;
    face: JSX.Element;
    notices?: Pick<NoticeStore, 'push'>;
    children: JSX.Element;
}): JSX.Element {
    const inMenu = useInMenu();
    let held = false;
    let focused = false;
    const [failed, setFailed] = createSignal(false);
    const placeholder = () => {
        let el: HTMLButtonElement | undefined;
        // Đọc tiêu điểm khi nút còn trong trang: trình duyệt có thể phát `blur` lúc gỡ nút, nên
        // không dựa vào focus/blur.
        onCleanup(() => {
            if (el && document.activeElement === el) focused = true;
        });
        return (
            <button
                ref={(b) => (el = b)}
                type="button"
                role={inMenu ? 'menuitem' : undefined}
                class={props.class}
                aria-label={props.label}
                title={props.label}
                aria-haspopup="menu"
                aria-expanded="false"
                onClick={() => {
                    held = true;
                    setFailed(false);
                }}
            >
                {props.face}
            </button>
        );
    };
    // `display: contents`: nút đứng trong thanh như nút thường.
    return (
        <span style={{ display: 'contents' }}>
            <Show when={!failed()} fallback={placeholder()}>
                <LazyPanel
                    onFail={() => {
                        held = focused = false;
                        setFailed(true);
                    }}
                    notices={props.notices}
                    fallback={placeholder()}
                >
                    {props.children}
                    <OnArrive
                        run={(here) => {
                            const real = here.parentElement?.querySelector('button');
                            if (focused) real?.focus();
                            if (held) real?.click();
                            held = focused = false;
                        }}
                    />
                </LazyPanel>
            </Show>
        </span>
    );
}
