/**
 * Mép kéo đổi rộng thanh bên hay cao bảng dưới. Dựa trên broker_intelligence `components/Resizer.tsx` (`750b1eb`);
 * đã sửa: viết lại bằng Solid, thanh bên phải (`vertical`) và bảng dưới (`horizontal`), kẹp trong
 * `[min, max]` (mặc định của thanh bên), có `aria-valuenow/min/max`.
 *
 * Listens on the document rather than on itself once the drag starts: a
 * pointer moving faster than the browser repaints leaves the handle behind.
 * Arrow keys move it too: a pane that can only be resized by dragging cannot
 * be resized by anyone who does not use a mouse.
 */
import { onCleanup, type JSX } from 'solid-js';
import { MAX_SIDEBAR_WIDTH, MIN_SIDEBAR_WIDTH } from '../workspace/storage';

export const RESIZE_STEP = 16;

export interface ResizerProps {
    size: number;
    label: string;
    /** Hướng của thanh kéo: `vertical` đổi rộng (kéo trái là rộng), `horizontal` đổi cao. */
    orientation?: 'horizontal' | 'vertical';
    min?: number;
    max?: number;
    class?: string;
    /** `persist=false` trong lúc kéo; thả tay hay bấm phím thì `true` (mới ghi kho). */
    onResize(size: number, persist: boolean): void;
}

export function Resizer(props: ResizerProps): JSX.Element {
    const flat = () => props.orientation === 'horizontal';
    const min = () => props.min ?? MIN_SIDEBAR_WIDTH;
    const max = () => props.max ?? MAX_SIDEBAR_WIDTH;
    const clamp = (v: number) => Math.min(max(), Math.max(min(), Math.round(v)));
    const at = (event: PointerEvent) => (flat() ? event.clientY : event.clientX);
    let drag: { at: number; size: number; moved: boolean } | null = null;
    const onMove = (event: PointerEvent) => {
        if (!drag) return;
        event.preventDefault();
        drag.moved = true;
        // Thanh bên nằm bên phải, bảng nằm dưới: kéo mép sang trái hay lên trên là lớn ra.
        props.onResize(clamp(drag.size + drag.at - at(event)), false);
    };
    const onUp = () => {
        if (drag?.moved) props.onResize(props.size, true);
        drag = null;
    };
    document.addEventListener('pointermove', onMove);
    document.addEventListener('pointerup', onUp);
    document.addEventListener('pointercancel', onUp);
    onCleanup(() => {
        document.removeEventListener('pointermove', onMove);
        document.removeEventListener('pointerup', onUp);
        document.removeEventListener('pointercancel', onUp);
    });

    return (
        <div
            class={props.class ?? 'sidebar-resizer'}
            role="separator"
            aria-orientation={props.orientation ?? 'vertical'}
            aria-label={props.label}
            aria-valuenow={props.size}
            aria-valuemin={min()}
            aria-valuemax={max()}
            tabIndex={0}
            onPointerDown={(event) => {
                event.preventDefault();
                drag = { at: at(event), size: props.size, moved: false };
            }}
            onKeyDown={(event) => {
                const [grow, shrink] = flat()
                    ? ['ArrowUp', 'ArrowDown']
                    : ['ArrowLeft', 'ArrowRight'];
                const delta =
                    event.key === grow ? RESIZE_STEP : event.key === shrink ? -RESIZE_STEP : 0;
                if (delta === 0) return;
                event.preventDefault();
                props.onResize(clamp(props.size + delta), true);
            }}
        />
    );
}
