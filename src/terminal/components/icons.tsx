/**
 * Dựa trên broker_intelligence `components/icons.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid và
 * chỉ giữ các hình thanh trên, thanh bên, các nút điều khiển của thanh công cụ vẽ và nút bút của
 * điện thoại dùng.
 *
 * Line-art icons, drawn rather than typed. Each is a 16×16 stroke path on
 * `currentColor`, so hover and active states come from CSS rather than from a
 * second asset.
 */
import { createMemo, type JSX } from 'solid-js';

const PATHS = {
    link: () => (
        <>
            <path d="M6.5 9.5a2.5 2.5 0 0 1 0-3.5l2-2a2.5 2.5 0 0 1 3.5 3.5l-1 1" />
            <path d="M9.5 6.5a2.5 2.5 0 0 1 0 3.5l-2 2a2.5 2.5 0 0 1-3.5-3.5l1-1" />
        </>
    ),
    fullscreen: () => <path d="M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4" />,
    search: () => (
        <>
            <circle cx="7" cy="7" r="4.5" />
            <path d="M10.3 10.3L14 14" />
        </>
    ),
    candlestick: () => (
        <>
            <path d="M5 1.5v3M5 11.5v3M11 3v2M11 12v1.5" />
            <rect x="3.5" y="4.5" width="3" height="7" rx="0.5" />
            <rect x="9.5" y="5" width="3" height="7" rx="0.5" />
        </>
    ),
    bar: () => <path d="M5 2v12M3 5h2M5 10h2M11 3v10M9 5h2M11 11h2" />,
    line: () => <path d="M1.5 12.5l4-5 3 3 6-7" />,
    area: () => (
        <>
            <path d="M1.5 11l4-5 3 3 6-6" />
            <path
                d="M1.5 11l4-5 3 3 6-6v11h-13z"
                opacity="0.35"
                fill="currentColor"
                stroke="none"
            />
        </>
    ),
    // Hai hình kiểu biến đổi, chép `heikinAshi` và `renko` của BI `components/icons.tsx`.
    heikinAshi: () => (
        <>
            <path d="M5 2v12M11 2v12" />
            <rect x="3.5" y="4" width="3" height="6" rx="0.5" fill="currentColor" />
            <rect x="9.5" y="6" width="3" height="6" rx="0.5" />
        </>
    ),
    renko: () => (
        <>
            <rect x="1.5" y="9.5" width="4" height="4" />
            <rect x="6" y="5.5" width="4" height="4" />
            <rect x="10.5" y="1.5" width="4" height="4" />
        </>
    ),
    layoutGrid: () => (
        <>
            <rect x="2" y="2" width="12" height="12" rx="1" />
            <path d="M8 2v12M2 8h12" />
        </>
    ),
    fx: () => (
        <>
            <path d="M7 3.2c-1.6-.6-2.6.2-2.8 1.6L3 13.2c-.2 1.3-1.1 1.8-2 1.3" />
            <path d="M2.5 6.5h4.5M8.5 7l5 6M13.5 7l-5 6" />
        </>
    ),
    star: () => <path d="M8 2l1.7 3.6 4 .5-2.9 2.8.7 4-3.5-1.9-3.5 1.9.7-4-2.9-2.8 4-.5z" />,
    list: () => <path d="M5.5 4h8M5.5 8h8M5.5 12h8M2.5 4h.5M2.5 8h.5M2.5 12h.5" />,
    // Trang cây đối tượng; hình `layers` của BI `components/icons.tsx`.
    layers: () => (
        <>
            <path d="M8 2l6 3.2-6 3.2-6-3.2z" />
            <path d="M2 8.4l6 3.2 6-3.2M2 11.4l6 3.2 6-3.2" />
        </>
    ),
    info: () => (
        <>
            <circle cx="8" cy="8" r="6" />
            <path d="M8 7.2V11M8 5v.3" />
        </>
    ),
    // Các trang của mã đang xem: dự báo, tin mới, cùng ngành.
    trend: () => <path d="M1.5 12l4.5-4.5 3 3L14.5 5M10.5 5h4v4" />,
    news: () => (
        <path d="M2.5 3H11v10H3.5a1 1 0 0 1-1-1zM11 6h2.5v6a1 1 0 0 1-1 1H11M4.5 5.5H9M4.5 8H9M4.5 10.5h3" />
    ),
    tiles: () => <path d="M2.5 2.5H7V7H2.5zM9 2.5h4.5V7H9zM2.5 9H7v4.5H2.5zM9 9h4.5v4.5H9z" />,
    // Cảnh báo, lọc mã và kiểm thử.
    // Đồng hồ hẹn giờ: cái chuông là thông báo ở thanh đầu trang.
    alarm: () => (
        <>
            <circle cx="8" cy="8.8" r="5" />
            <path d="M8 6v3l2 1.2M1.8 4.2l2.4-2M14.2 4.2l-2.4-2" />
        </>
    ),
    filter: () => <path d="M2 3h12L9.5 8.5v4l-3 1.5V8.5z" />,
    tester: () => <path d="M2 2v12h12M5 11V8M8.5 11V5M12 11V7" />,
    textSize: () => <path d="M1.5 13l3.2-9h.6l3.2 9M2.6 10h4.8M10 13l2-5.5h.4l2 5.5M10.7 11.2h3" />,
    plus: () => <path d="M8 3v10M3 8h10" />,
    template: () => (
        <>
            <rect x="2" y="2" width="12" height="12" rx="1" />
            <path d="M2 6h12M6 6v8" />
        </>
    ),
    camera: () => (
        <>
            <rect x="1.5" y="4.5" width="13" height="9" rx="1.5" />
            <circle cx="8" cy="9" r="2.6" />
            <path d="M5.5 4.5l1-2h3l1 2" />
        </>
    ),
    copy: () => (
        <>
            <rect x="2.5" y="2.5" width="8" height="8" rx="1" />
            <path d="M5.5 13.5h7a1 1 0 001-1v-7" />
        </>
    ),
    download: () => <path d="M8 2v8M5 7l3 3 3-3M3 13h10" />,
    share: () => <path d="M8 10V2M5 4.5L8 1.5l3 3M4 7H3v7h10V7h-1" />,
    // Nút "So sánh": hai đường giá chồng nhau, đường thứ hai nét đứt.
    compare: () => (
        <>
            <path d="M1.5 12.5l4-5 3 3 6-7" />
            <path d="M1.5 9l4 2.5 3-5 6 3" stroke-dasharray="2 1.5" />
        </>
    ),
    more: () => <path d="M3.5 8h.5M7.75 8h.5M12 8h.5" />,
    close: () => <path d="M4 4l8 8M12 4l-8 8" />,
    // Nút "Tới ngày" và nút nổi "Về nến mới nhất": hình `calendar`, `realtime` của BI.
    calendar: () => (
        <>
            <rect x="2" y="3" width="12" height="11" rx="1.5" />
            <path d="M2 6.5h12M5 1.8v2.5M11 1.8v2.5" />
        </>
    ),
    realtime: () => <path d="M3 3l5 5-5 5M9 3l4 5-4 5" />,
    chevronDown: () => <path d="M3.5 6L8 10.5 12.5 6" />,
    chevronLeft: () => <path d="M10 3.5L5.5 8l4.5 4.5" />,
    chevronRight: () => <path d="M6 3.5l4.5 4.5L6 12.5" />,
    replay: () => <path d="M13 3L8 8l5 5M8 3L3 8l5 5" />,
    // Thanh công cụ vẽ: kiểu con trỏ và các nút điều khiển (hoàn tác, làm lại trên thanh trên).
    cursor: () => <path d="M3 2l5.5 12 2-4.5L15 7.5z" />,
    crosshair: () => (
        <>
            <path d="M8 1v5M8 10v5M1 8h5M10 8h5" />
            <circle cx="8" cy="8" r="1.4" />
        </>
    ),
    dot: () => <circle cx="8" cy="8" r="2.2" fill="currentColor" />,
    eraser: () => (
        <>
            <path d="M9.5 2.5l4 4-6.5 6.5H4L2 11z" />
            <path d="M6 6l4 4M8 13.5h6" />
        </>
    ),
    magnet: () => (
        <>
            <path d="M4 3v5a4 4 0 008 0V3" />
            <path d="M4 3h3M9 3h3" />
            <path d="M4 7.5h3M9 7.5h3" />
        </>
    ),
    stayMode: () => (
        <>
            <path d="M8 2v12M2 8h12" stroke-dasharray="2 2" />
            <circle cx="8" cy="8" r="2" />
        </>
    ),
    lock: () => (
        <>
            <rect x="3.5" y="7" width="9" height="6.5" rx="1.2" />
            <path d="M5.5 7V5a2.5 2.5 0 015 0v2" />
        </>
    ),
    unlock: () => (
        <>
            <rect x="3.5" y="7" width="9" height="6.5" rx="1.2" />
            <path d="M5.5 7V5a2.5 2.5 0 014.6-1.4" />
        </>
    ),
    eye: () => (
        <>
            <path d="M1 8s2.6-4.2 7-4.2S15 8 15 8s-2.6 4.2-7 4.2S1 8 1 8z" />
            <circle cx="8" cy="8" r="1.8" />
        </>
    ),
    eyeOff: () => (
        <>
            <path d="M2.5 5.4C1.6 6.4 1 8 1 8s2.6 4.2 7 4.2c1.3 0 2.4-.3 3.4-.8" />
            <path d="M6.2 4c.6-.1 1.2-.2 1.8-.2 4.4 0 7 4.2 7 4.2s-.6 1-1.6 2" />
            <path d="M2 2l12 12" />
        </>
    ),
    settings: () => (
        <>
            <circle cx="8" cy="8" r="2.4" />
            <path d="M8 1.5v2M8 12.5v2M1.5 8h2M12.5 8h2M3.4 3.4l1.4 1.4M11.2 11.2l1.4 1.4M12.6 3.4l-1.4 1.4M4.8 11.2l-1.4 1.4" />
        </>
    ),
    pencil: () => (
        <>
            <path d="M10.5 3l2.5 2.5L5.5 13H3v-2.5z" />
            <path d="M9 4.5l2.5 2.5" />
        </>
    ),
    trash: () => (
        <>
            <path d="M3 4.5h10M6.5 4.5V3h3v1.5" />
            <path d="M4.5 4.5l.7 8.5h5.6l.7-8.5" />
        </>
    ),
    undo: () => (
        <>
            <path d="M3 7h7a4 4 0 010 8H6" />
            <path d="M6 4L3 7l3 3" />
        </>
    ),
    redo: () => (
        <>
            <path d="M13 7H6a4 4 0 000 8h4" />
            <path d="M10 4l3 3-3 3" />
        </>
    ),
};

// Hàm chứ không phải nút sẵn: một nút DOM chỉ ở được một chỗ. Tên kiểu nến trùng `SeriesType`.
export type IconName = keyof typeof PATHS;

export function Icon(props: { name: IconName; size?: number; class?: string }): JSX.Element {
    return <IconFrame size={props.size} class={props.class} paths={PATHS[props.name]} />;
}

/** Khung SVG chung cho mọi bộ hình (`toolIcons.tsx` dùng lại). */
export function IconFrame(props: {
    paths: () => JSX.Element;
    size?: number;
    class?: string;
}): JSX.Element {
    // `paths` thường tính từ prop đổi mỗi lần rê chuột (`reading.hidden` của dòng chú giải): chỉ dựng
    // lại hình khi đổi sang hình khác.
    const paths = createMemo(() => props.paths);
    return (
        <svg
            class={props.class === undefined ? 'icon' : `icon ${props.class}`}
            width={props.size ?? 16}
            height={props.size ?? 16}
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            stroke-width="1.3"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
        >
            {paths()()}
        </svg>
    );
}
