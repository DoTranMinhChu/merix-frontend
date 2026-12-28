/**
 * Khung cho mọi bảng nạp chậm (`lazy()`): bảng thuộc tính, cây đối tượng, bảng công cụ điện thoại.
 * Chunk không tải được (mất mạng, trang vừa có bản mới nên tên chunk đổi) thì lỗi dừng ở đây thay vì
 * ném khỏi lượt cập nhật: bảng đóng qua `onFail` và có thông báo `panel.loadFailed`. Lần mở sau
 * `lazy()` thử tải lại.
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

/** Thông tin mã: chunk riêng, tải lần đầu mở trang "Chi tiết" của thanh bên hay ngăn "Thêm". */
export const LazySymbolInfo = lazy(() =>
    import('./SymbolInfo').then((m) => ({ default: m.SymbolInfo })),
);

/** Bảng lệnh (Ctrl/Cmd+K): cả danh sách lệnh nằm trong chunk này. */
export const LazyCommandPalette = lazy(() =>
    import('./CommandPalette').then((m) => ({ default: m.CommandPaletteHost })),
);

/** Phát lại (trạng thái, lớp chọn nến, thanh phát lại): chunk riêng, tải lần đầu phát lại. */
export const LazyReplayController = lazy(() =>
    import('./replay/ReplayController').then((m) => ({ default: m.ReplayController })),
);

/** Hộp "Cài đặt biểu đồ": chunk riêng, tải lần đầu mở hộp. */
export const LazyChartSettings = lazy(() =>
    import('./settings/ChartSettings').then((m) => ({ default: m.ChartSettingsHost })),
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

/**
 * Gọi `run(here)` khi mọi chunk của `LazyPanel` chứa nó đã tới và đã vào trang: `Suspense` hoãn
 * effect của các con tới lúc ấy. `here` là một phần tử rỗng đặt tại chỗ.
 */
export function OnArrive(props: { run(here: HTMLElement): void }): JSX.Element {
    let here: HTMLElement | undefined;
    onMount(() => props.run(here!));
    return <span ref={(el) => (here = el)} hidden />;
}

/**
 * Nút menu nạp chậm mà nút mở nằm trong chính chunk (mẫu biểu đồ, thao tác danh mục). Trong lúc
 * chunk đang tới, một nút giữ chỗ cùng dáng và tên đứng thay: lần bấm lên nó được giữ rồi bấm lại vào
 * nút thật khi nút tới (menu mở, tiêu điểm vào mục đầu), tiêu điểm đang ở nó thì sang nút thật. Chunk
 * hỏng thì nút giữ chỗ ở lại, bấm nó là tải lại.
 */
export function LazyMenu(props: {
    label: string;
    class: string;
    /** Mặt nút giữ chỗ, như mặt nút thật. */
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
        // Đọc tiêu điểm lúc nút sắp được thay, khi nó còn trong trang: trình duyệt có thể phát
        // `blur` lúc gỡ nút, nên không dựa vào focus/blur.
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
    // Khung không có hộp riêng (`display: contents`): nút đứng trong thanh như nút thường.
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
