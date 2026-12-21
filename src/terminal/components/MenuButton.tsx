/**
 * Dựa trên broker_intelligence `components/MenuButton.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid
 * (signal thay `useState`, `onCleanup` gỡ listener), bỏ `placePopover`, `caret`, `MenuHeading`,
 * theo dõi chế độ bố cục, và dùng sự kiện `merix:menu-open` để mỗi lúc chỉ mở một menu.
 */
import { createSignal, createEffect, onCleanup, type JSX } from 'solid-js';
import { Portal } from 'solid-js/web';

export interface MenuButtonProps {
    /** Tên truy cập được và tooltip của nút. */
    label: string;
    /** Nội dung nút: icon, chữ, hoặc cả hai. */
    children: JSX.Element;
    /** Nội dung menu; `close` đóng menu sau khi chọn. */
    menu: (close: () => void) => JSX.Element;
    /** Menu căn theo mép nào của nút. */
    align?: 'left' | 'right';
    pressed?: boolean;
    disabled?: boolean;
    class?: string;
}

const OPEN_EVENT = 'merix:menu-open';

export function MenuButton(props: MenuButtonProps): JSX.Element {
    const [rect, setRect] = createSignal<DOMRect | null>(null);
    let button: HTMLButtonElement | undefined;
    let menu: HTMLDivElement | undefined;
    const token = {};
    const close = (): void => {
        setRect(null);
    };

    createEffect(() => {
        if (rect() === null) return;
        const onEscape = (event: KeyboardEvent): void => {
            if (event.key !== 'Escape') return;
            // Esc chỉ đóng menu, không kéo theo ngăn kéo chứa nó.
            event.preventDefault();
            close();
            button?.focus();
        };
        const onOutside = (event: Event): void => {
            const target = event.target as Node;
            if (menu?.contains(target) === true || button?.contains(target) === true) return;
            close();
        };
        const onOther = (event: Event): void => {
            if ((event as CustomEvent).detail !== token) close();
        };
        document.addEventListener('keydown', onEscape);
        document.addEventListener('pointerdown', onOutside);
        document.addEventListener(OPEN_EVENT, onOther);
        onCleanup(() => {
            document.removeEventListener('keydown', onEscape);
            document.removeEventListener('pointerdown', onOutside);
            document.removeEventListener(OPEN_EVENT, onOther);
        });
    });

    const open = (): void => {
        if (button === undefined) return;
        document.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: token }));
        setRect(button.getBoundingClientRect());
    };

    const placement = (): JSX.CSSProperties => {
        const r = rect();
        if (r === null) return {};
        return props.align === 'right'
            ? { position: 'fixed', top: `${r.bottom}px`, right: `${window.innerWidth - r.right}px` }
            : { position: 'fixed', top: `${r.bottom}px`, left: `${r.left}px` };
    };

    return (
        <>
            <button
                ref={button}
                type="button"
                class={`menu-button ${props.class ?? ''} ${rect() === null ? '' : 'open'}`.trim()}
                title={props.label}
                aria-label={props.label}
                aria-haspopup="menu"
                aria-expanded={rect() !== null}
                aria-pressed={props.pressed}
                disabled={props.disabled}
                onClick={() => (rect() === null ? open() : close())}
            >
                {props.children}
            </button>
            {rect() !== null && (
                <Portal>
                    <div
                        ref={menu}
                        class="tool-flyout menu"
                        role="menu"
                        aria-label={props.label}
                        style={placement()}
                    >
                        {props.menu(close)}
                    </div>
                </Portal>
            )}
        </>
    );
}

export function MenuSeparator(): JSX.Element {
    return <div class="menu-separator" role="separator" />;
}
