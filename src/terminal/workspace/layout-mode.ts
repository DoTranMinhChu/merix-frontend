// Chép nguyên từ broker_intelligence `frontend/src/workspace/layout-mode.ts` ở commit `750b1eb`; đã sửa: bỏ hook React, thêm `watchLayoutMode`.

/**
 * Which frame the terminal builds for this screen.
 *
 * - `phone`: under 600px wide, or a touch screen under 500px tall (a phone
 *   on its side is 750 wide but has a phone's height and fingers).
 * - `tablet`: 600 to 1099px. The sidebar becomes a drawer over the chart
 *   rather than a column beside it: at 810px a docked 354px sidebar left the
 *   chart 43% of the screen (RESP-1).
 * - `desktop`: 1100 to 2199px, the docked layout.
 * - `wide`: 2200px and up, the same frame with a larger base font.
 *
 * Written to `.terminal` as `data-layout`, the one place CSS and specs read
 * it from. Touch sizing (`pointer: coarse`) and hover (`hover: none`) stay
 * separate media queries: an iPad with a trackpad is a tablet with hover, a
 * touch laptop is a desktop with fingers.
 *
 * The thresholds live here and nowhere else; moving one is a one-line change.
 */
export type LayoutMode = 'phone' | 'tablet' | 'desktop' | 'wide';

/** The media queries behind each mode, checked phone first. */
export const LAYOUT_QUERIES = {
    phone: '(max-width: 599px), (max-height: 499px) and (pointer: coarse)',
    tablet: '(max-width: 1099px)',
    wide: '(min-width: 2200px)',
} as const;

/** The same rule as `LAYOUT_QUERIES`, from numbers: for tests and for reasoning. */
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

/**
 * The mode the browser's media queries describe now.
 *
 * Without `matchMedia` (a test running in plain Node) this is a desktop, the
 * frame every unit test was written against.
 */
export function readLayoutMode(matchMedia: MatchMedia | undefined): LayoutMode {
    if (matchMedia === undefined) return 'desktop';
    if (matchMedia(LAYOUT_QUERIES.phone).matches) return 'phone';
    if (matchMedia(LAYOUT_QUERIES.tablet).matches) return 'tablet';
    if (matchMedia(LAYOUT_QUERIES.wide).matches) return 'wide';
    return 'desktop';
}

/** Phones and tablets get the sidebar as a drawer over the chart. */
export function isDrawerMode(mode: LayoutMode): boolean {
    return mode === 'phone' || mode === 'tablet';
}

/** This page's `matchMedia`, or undefined where there is none. */
function browserMatchMedia(): MatchMedia | undefined {
    const match = (globalThis as { matchMedia?: (query: string) => MediaQueryList }).matchMedia;
    return typeof match === 'function' ? (query) => match.call(globalThis, query) : undefined;
}

/** The current mode, read straight from the browser. */
export function currentLayoutMode(): LayoutMode {
    return readLayoutMode(browserMatchMedia());
}

/**
 * Listen for the mode changing: rotation, a window dragged across a
 * breakpoint. Three media-query listeners per subscriber, which is cheap
 * enough for every menu button to close its own menu on a change.
 */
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

/** Thay cho `useLayoutMode`: gọi `onChange` với chế độ mới mỗi khi nó đổi; trả hàm huỷ nghe. */
export function watchLayoutMode(onChange: (mode: LayoutMode) => void): () => void {
    return subscribe(() => onChange(currentLayoutMode()));
}
