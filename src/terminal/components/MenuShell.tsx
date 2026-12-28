/**
 * Khung chung của menu mở tại con trỏ (`drawing/ContextMenu`, `settings/PriceScaleMenu`): kẹp trong
 * khung nhìn, tiêu điểm vào mục đầu, mũi tên đi giữa các mục. Mỗi lúc một menu (sự kiện
 * `merix:menu-open`, như `MenuButton`). Đóng khi Esc, Tab, bấm hay cuộn ra ngoài, đổi cỡ cửa sổ.
 * `onClose(true)`: trả tiêu điểm về biểu đồ (Esc, Tab); bấm ra ngoài thì tiêu điểm đã sang chỗ bấm.
 * Chỉ nằm trong chunk nạp chậm.
 */
import { createEffect, onCleanup, onMount, type JSX } from 'solid-js';
import { Portal } from 'solid-js/web';

const OPEN_EVENT = 'merix:menu-open';
/** Khoảng chừa với mép khung nhìn. */
const MARGIN = 8;

export function MenuShell(props: {
    at: { x: number; y: number };
    label: string;
    class?: string;
    /** Đổi giá trị này (nội dung cao lên) thì đặt lại chỗ. */
    relayout?: unknown;
    onClose(refocus: boolean): void;
    children: JSX.Element;
}): JSX.Element {
    let menu: HTMLDivElement | undefined;
    const items = () =>
        [...(menu?.querySelectorAll<HTMLButtonElement>('button') ?? [])].filter(
            (el) => !el.disabled,
        );

    createEffect(() => {
        void props.relayout;
        if (!menu) return;
        const m = menu.getBoundingClientRect();
        menu.style.left = `${Math.max(MARGIN, Math.min(props.at.x, window.innerWidth - m.width - MARGIN))}px`;
        menu.style.top = `${Math.max(MARGIN, Math.min(props.at.y, window.innerHeight - m.height - MARGIN))}px`;
    });
    onMount(() => items()[0]?.focus());

    // Các menu khác đóng trước, rồi mới nghe.
    document.dispatchEvent(new CustomEvent(OPEN_EVENT));
    const onEscape = (event: KeyboardEvent): void => {
        if (event.key !== 'Escape') return;
        // Esc chỉ đóng menu: hình vẫn được chọn, engine và ngăn kéo không nhận.
        event.preventDefault();
        event.stopImmediatePropagation();
        props.onClose(true);
    };
    const onOutside = (event: Event): void => {
        if (menu?.contains(event.target as Node) !== true) props.onClose(false);
    };
    const onOther = () => props.onClose(false);
    document.addEventListener('keydown', onEscape, true);
    document.addEventListener('pointerdown', onOutside);
    document.addEventListener(OPEN_EVENT, onOther);
    document.addEventListener('scroll', onOutside, true);
    window.addEventListener('resize', onOther);
    onCleanup(() => {
        document.removeEventListener('keydown', onEscape, true);
        document.removeEventListener('pointerdown', onOutside);
        document.removeEventListener(OPEN_EVENT, onOther);
        document.removeEventListener('scroll', onOutside, true);
        window.removeEventListener('resize', onOther);
    });

    const onKey = (event: KeyboardEvent): void => {
        // Như menu của APG: Tab rời menu (đóng nó) thay vì đi qua từng mục; tiêu điểm về khung biểu
        // đồ rồi Tab của trình duyệt đi tiếp từ đó.
        if (event.key === 'Tab') return props.onClose(true);
        const list = items();
        const i = list.indexOf(document.activeElement as HTMLButtonElement);
        const next =
            event.key === 'ArrowDown'
                ? (i + 1) % list.length
                : event.key === 'ArrowUp'
                  ? (i - 1 + list.length) % list.length
                  : event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? list.length - 1
                      : null;
        if (next === null || list.length === 0) return;
        event.preventDefault();
        list[next]!.focus();
    };

    return (
        <Portal mount={(document.fullscreenElement as HTMLElement | null) ?? document.body}>
            <div
                ref={(el) => (menu = el)}
                class={`tool-flyout menu${props.class ? ` ${props.class}` : ''}`}
                role="menu"
                aria-label={props.label}
                style={{ position: 'fixed', left: `${props.at.x}px`, top: `${props.at.y}px` }}
                onKeyDown={onKey}
                onContextMenu={(e) => e.preventDefault()}
            >
                {props.children}
            </div>
        </Portal>
    );
}
