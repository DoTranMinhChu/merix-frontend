/**
 * Dựa trên broker_intelligence `components/icons.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid và
 * chỉ giữ các hình thanh trên và thanh bên 1b dùng.
 *
 * Line-art icons, drawn rather than typed. Each is a 16×16 stroke path on
 * `currentColor`, so hover and active states come from CSS rather than from a
 * second asset.
 */
import type { JSX } from 'solid-js';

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
    info: () => (
        <>
            <circle cx="8" cy="8" r="6" />
            <path d="M8 7.2V11M8 5v.3" />
        </>
    ),
    plus: () => <path d="M8 3v10M3 8h10" />,
    more: () => <path d="M3.5 8h.5M7.75 8h.5M12 8h.5" />,
    close: () => <path d="M4 4l8 8M12 4l-8 8" />,
    chevronLeft: () => <path d="M10 3.5L5.5 8l4.5 4.5" />,
    chevronRight: () => <path d="M6 3.5l4.5 4.5L6 12.5" />,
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
            {props.paths()}
        </svg>
    );
}
