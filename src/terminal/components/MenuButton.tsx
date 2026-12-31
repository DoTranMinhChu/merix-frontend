/**
 * Sự kiện `merix:menu-open` để mỗi lúc chỉ mở một menu. Menu đóng khi cửa sổ đổi cỡ hay trang cuộn,
 * thay vì đặt lại chỗ.
 */
import {
    createContext,
    createSignal,
    createEffect,
    onCleanup,
    useContext,
    type JSX,
} from 'solid-js';
import { Portal } from 'solid-js/web';
import { trapTab } from './dialogFocus';

export interface MenuButtonProps {
    label: string;
    children: JSX.Element;
    /** `place` đặt lại chỗ khi nội dung tới muộn. */
    menu: (close: () => void, place: () => void) => JSX.Element;
    align?: 'left' | 'right';
    /** `right`: menu mở sang phải nút, mép trên ngang nút. */
    side?: 'below' | 'right';
    pressed?: boolean;
    disabled?: boolean;
    class?: string;
    /** Để người gọi trả tiêu điểm về nút. */
    ref?: (el: HTMLButtonElement) => void;
}

/** Phát để đóng mọi menu đang mở. */
export const OPEN_EVENT = 'merix:menu-open';
const MARGIN = 8;
const GAP = 2;
/** Cách đóng menu chứa: có giá trị nghĩa là nút này là `menuitem`, và menu của nó là menu con. */
const MenuContext = createContext<(() => void) | null>(null);
export const useInMenu = (): boolean => useContext(MenuContext) !== null;
/** Menu đang mở và nút của nó: thao tác trong menu con không được đóng menu chứa nút ấy. */
const openMenus = new Map<HTMLElement, HTMLElement>();

export function MenuButton(props: MenuButtonProps): JSX.Element {
    const [open, setOpen] = createSignal(false);
    let button: HTMLButtonElement | undefined;
    let menu: HTMLDivElement | undefined;
    const token = {};
    const closeParent = useContext(MenuContext);
    const inMenu = closeParent !== null;
    /** Tính cả menu con. */
    const holds = (node: Node): boolean =>
        menu?.contains(node) === true ||
        [...openMenus].some(([child, of]) => menu?.contains(of) === true && child.contains(node));
    const close = (): void => {
        setOpen(false);
    };
    // Mục có tiêu điểm sắp bị gỡ: trả tiêu điểm về nút, không để rơi xuống `body`.
    const pickClose = (): void => {
        const refocus = holds(document.activeElement!);
        close();
        if (refocus) button?.focus();
    };

    const items = () =>
        [...(menu?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? [])].filter(
            (el) => !(el as HTMLButtonElement).disabled,
        );

    /** Dưới nút nếu đủ chỗ, không thì trên nút; ngang thì kẹp trong khung nhìn. */
    const place = (): void => {
        if (!button || !menu) return;
        const r = button.getBoundingClientRect();
        const m = menu.getBoundingClientRect();
        if (props.side === 'right') {
            menu.style.left = `${Math.min(r.right + GAP, window.innerWidth - m.width - MARGIN)}px`;
            const maxTop = window.innerHeight - m.height - MARGIN;
            // Mũi tên của rail nằm ở góc dưới nút nhóm: mép trên menu ngang mép trên cả nhóm.
            const top = (button.closest('.tool-group') ?? button).getBoundingClientRect().top;
            menu.style.top = `${Math.max(MARGIN, Math.min(top, maxTop))}px`;
            return;
        }
        const left = props.align === 'right' ? r.right - m.width : r.left;
        const maxLeft = window.innerWidth - m.width - MARGIN;
        menu.style.left = `${Math.max(MARGIN, Math.min(left, maxLeft))}px`;
        const below = r.bottom + GAP;
        const top =
            below + m.height <= window.innerHeight - MARGIN
                ? below
                : Math.max(MARGIN, r.top - m.height - GAP);
        menu.style.top = `${top}px`;
    };

    createEffect(() => {
        if (!open()) return;
        place();
        items()[0]?.focus();
        const own = menu!;
        openMenus.set(own, button!);
        const onEscape = (event: KeyboardEvent): void => {
            if (event.key !== 'Escape') return;
            // Form trong menu có Esc riêng.
            const form = (event.target as Element).closest?.('[data-own-escape]');
            if (form && own.contains(form)) return;
            // Menu con đang mở thì Esc là của nó.
            if ([...openMenus.values()].some((of) => own.contains(of))) return;
            // Pha capture của document rồi chặn hẳn: Esc chỉ đóng menu, không tới listener nào
            // khác. `defaultPrevented` cũng báo cho ai cần kiểm.
            event.preventDefault();
            event.stopImmediatePropagation();
            close();
            button?.focus();
        };
        const onOutside = (event: Event): void => {
            const target = event.target as Node;
            if (holds(target) || button?.contains(target) === true) return;
            close();
        };
        const onOther = (event: Event): void => {
            const from = (event as CustomEvent).detail as
                { token: object; button: Node } | undefined;
            // Menu con vừa mở thì ở lại. Tiêu điểm đang ở trong menu thì về nút.
            if (from?.token === token || (from && own.contains(from.button))) return;
            pickClose();
        };
        // Cuộn bên trong menu thì giữ; cuộn chỗ khác làm nút trôi đi nên đóng.
        const onScroll = (event: Event): void => {
            if (!holds(event.target as Node)) close();
        };
        document.addEventListener('keydown', onEscape, true);
        document.addEventListener('pointerdown', onOutside);
        document.addEventListener(OPEN_EVENT, onOther);
        document.addEventListener('scroll', onScroll, true);
        window.addEventListener('resize', pickClose);
        onCleanup(() => {
            openMenus.delete(own);
            document.removeEventListener('keydown', onEscape, true);
            document.removeEventListener('pointerdown', onOutside);
            document.removeEventListener(OPEN_EVENT, onOther);
            document.removeEventListener('scroll', onScroll, true);
            window.removeEventListener('resize', pickClose);
        });
    });

    const onMenuKey = (event: KeyboardEvent): void => {
        // Phím từ menu con nổi lên qua `Portal`: menu con đã lo.
        if (!menu?.contains(event.target as Node)) return;
        // Theo mẫu menu của APG: Tab đóng menu; tiêu điểm về nút rồi Tab của trình duyệt đi tiếp từ
        // đó. Menu có ô nhập thì Tab đi vòng trong menu, để tiêu điểm không lọt ra ngoài mà menu
        // vẫn mở. Tab rời menu con thì rời cả menu chứa nó.
        if (event.key === 'Tab') {
            if (!menu?.querySelector('input, select')) return (closeParent ?? pickClose)();
            return trapTab(event, menu, 'button:not([disabled]), input, select');
        }
        // Ô nhập trong menu giữ phím mũi tên, Home, End của nó.
        if ((event.target as Element).closest('input, select')) return;
        menuArrowKey(event, items());
    };

    const toggle = (): void => {
        if (open()) return close();
        document.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: { token, button } }));
        setOpen(true);
    };

    return (
        <>
            <button
                ref={(el) => {
                    button = el;
                    props.ref?.(el);
                }}
                type="button"
                role={inMenu ? 'menuitem' : undefined}
                class={['menu-button', props.class, open() && 'open'].filter(Boolean).join(' ')}
                title={props.label}
                aria-label={props.label}
                aria-haspopup="menu"
                aria-expanded={open()}
                aria-pressed={props.pressed}
                disabled={props.disabled}
                onClick={toggle}
            >
                {props.children}
            </button>
            {open() && (
                <Portal mount={(document.fullscreenElement as HTMLElement | null) ?? document.body}>
                    <div
                        ref={(el) => (menu = el)}
                        class="tool-flyout menu"
                        role="menu"
                        aria-label={props.label}
                        style={{ position: 'fixed' }}
                        onKeyDown={onMenuKey}
                    >
                        <MenuContext.Provider value={pickClose}>
                            {props.menu(pickClose, place)}
                        </MenuContext.Provider>
                    </div>
                </Portal>
            )}
        </>
    );
}

/** Mũi tên lên/xuống (vòng quanh), Home, End đi giữa các mục. */
export function menuArrowKey(event: KeyboardEvent, list: readonly HTMLElement[]): void {
    const at = list.indexOf(document.activeElement as HTMLElement);
    const next =
        event.key === 'ArrowDown'
            ? (at + 1) % list.length
            : event.key === 'ArrowUp'
              ? (at - 1 + list.length) % list.length
              : event.key === 'Home'
                ? 0
                : event.key === 'End'
                  ? list.length - 1
                  : null;
    if (next === null || list.length === 0) return;
    event.preventDefault();
    list[next]!.focus();
}

export function MenuSeparator(): JSX.Element {
    return <div class="menu-separator" role="separator" />;
}
