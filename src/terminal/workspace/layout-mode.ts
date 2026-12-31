/**
 * Ghi vào `.terminal` thành `data-layout`; CSS và test chỉ đọc ở đó. Màn cảm ứng thấp dưới 500px
 * cũng là `phone`: điện thoại nằm ngang rộng quá 600px.
 * Cỡ chạm (`pointer: coarse`) và rê chuột (`hover: none`) là truy vấn riêng, vì máy tính bảng có
 * thể có chuột và laptop có thể có cảm ứng.
 */
export type LayoutMode = 'phone' | 'tablet' | 'desktop' | 'wide';

/** Xét `phone` trước. */
export const LAYOUT_QUERIES = {
    phone: '(max-width: 599px), (max-height: 499px) and (pointer: coarse)',
    tablet: '(max-width: 1099px)',
    wide: '(min-width: 2200px)',
} as const;

/** Cùng luật với `LAYOUT_QUERIES`, tính từ số. */
export function layoutModeFor(screen: {
    readonly width: number;
    readonly height: number;
    readonly coarse: boolean;
}): LayoutMode {
    if (screen.width <= 599 || (screen.height <= 499 && screen.coarse)) return 'phone';
    if (screen.width <= 1099) return 'tablet';
    if (screen.width >= 2200) return 'wide';
    return 'desktop';
}

type MatchMedia = (query: string) => { readonly matches: boolean };

/** Không có `matchMedia` (test chạy trong Node) thì là `desktop`. */
export function readLayoutMode(matchMedia: MatchMedia | undefined): LayoutMode {
    if (matchMedia === undefined) return 'desktop';
    if (matchMedia(LAYOUT_QUERIES.phone).matches) return 'phone';
    if (matchMedia(LAYOUT_QUERIES.tablet).matches) return 'tablet';
    if (matchMedia(LAYOUT_QUERIES.wide).matches) return 'wide';
    return 'desktop';
}

/** Thanh bên thành ngăn kéo phủ lên biểu đồ. */
export function isDrawerMode(mode: LayoutMode): boolean {
    return mode === 'phone' || mode === 'tablet';
}

function browserMatchMedia(): MatchMedia | undefined {
    const match = (globalThis as { matchMedia?: (query: string) => MediaQueryList }).matchMedia;
    return typeof match === 'function' ? (query) => match.call(globalThis, query) : undefined;
}

export function currentLayoutMode(): LayoutMode {
    return readLayoutMode(browserMatchMedia());
}

/** Chế độ đổi khi xoay máy hay kéo cửa sổ qua một ngưỡng. */
function subscribe(onChange: () => void): () => void {
    const matchMedia = (globalThis as { matchMedia?: (query: string) => MediaQueryList })
        .matchMedia;
    if (typeof matchMedia !== 'function') return () => undefined;
    const lists = Object.values(LAYOUT_QUERIES).map((query) => matchMedia.call(globalThis, query));
    for (const list of lists) list.addEventListener('change', onChange);
    return () => {
        for (const list of lists) list.removeEventListener('change', onChange);
    };
}

/** Gọi `onChange` với chế độ mới mỗi khi nó đổi; trả hàm huỷ nghe. */
export function watchLayoutMode(onChange: (mode: LayoutMode) => void): () => void {
    return subscribe(() => onChange(currentLayoutMode()));
}
