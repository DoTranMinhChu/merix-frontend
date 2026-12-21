/**
 * Mép kéo đổi rộng thanh bên. Dựa trên broker_intelligence `components/Resizer.tsx` (`750b1eb`);
 * đã sửa: viết lại bằng Solid, chỉ còn trục dọc của thanh bên phải, kẹp trong
 * `[MIN_SIDEBAR_WIDTH, MAX_SIDEBAR_WIDTH]`, có `aria-valuenow/min/max`.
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
    width: number;
    label: string;
    /** `persist=false` trong lúc kéo; thả tay hay bấm phím thì `true` (mới ghi kho). */
    onResize(width: number, persist: boolean): void;
}

const clamp = (w: number) =>
    Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, Math.round(w)));

export function Resizer(props: ResizerProps): JSX.Element {
    let drag: { x: number; width: number; moved: boolean } | null = null;
    const onMove = (event: PointerEvent) => {
        if (!drag) return;
        event.preventDefault();
        drag.moved = true;
        // Thanh bên nằm bên phải: kéo mép sang trái là rộng ra.
        props.onResize(clamp(drag.width + drag.x - event.clientX), false);
    };
    const onUp = () => {
        if (drag?.moved) props.onResize(props.width, true);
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
            class="sidebar-resizer"
            role="separator"
            aria-orientation="vertical"
            aria-label={props.label}
            aria-valuenow={props.width}
            aria-valuemin={MIN_SIDEBAR_WIDTH}
            aria-valuemax={MAX_SIDEBAR_WIDTH}
            tabIndex={0}
            onPointerDown={(event) => {
                event.preventDefault();
                drag = { x: event.clientX, width: props.width, moved: false };
            }}
            onKeyDown={(event) => {
                const delta =
                    event.key === 'ArrowLeft'
                        ? RESIZE_STEP
                        : event.key === 'ArrowRight'
                          ? -RESIZE_STEP
                          : 0;
                if (delta === 0) return;
                event.preventDefault();
                props.onResize(clamp(props.width + delta), true);
            }}
        />
    );
}
