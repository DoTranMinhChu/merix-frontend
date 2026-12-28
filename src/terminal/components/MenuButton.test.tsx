// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { MenuButton } from './MenuButton';

afterEach(cleanup);

const item = (name: string) => <button role="menuitem">{name}</button>;

describe('MenuButton', () => {
    it('opens and closes with Escape, focus back on the button', async () => {
        render(() => (
            <MenuButton label="Khung" menu={() => item('a')}>
                K
            </MenuButton>
        ));
        const button = screen.getByRole('button', { name: 'Khung' });
        expect(button.getAttribute('aria-haspopup')).toBe('menu');
        expect(button.getAttribute('aria-expanded')).toBe('false');
        fireEvent.click(button);
        expect(screen.getByRole('menu')).toBeTruthy();
        expect(button.getAttribute('aria-expanded')).toBe('true');
        fireEvent.keyDown(document, { key: 'Escape' });
        expect(screen.queryByRole('menu')).toBeNull();
        expect(document.activeElement).toBe(button);
    });

    it('Tab leaves the menu: it closes and focus goes on from the button', () => {
        render(() => (
            <MenuButton label="Khung" menu={() => [item('a'), item('b')]}>
                K
            </MenuButton>
        ));
        const button = screen.getByRole('button', { name: 'Khung' });
        fireEvent.click(button);
        const first = screen.getAllByRole('menuitem')[0]!;
        expect(document.activeElement).toBe(first);
        // Không chặn: Tab của trình duyệt đi tiếp từ nút, không sang mục thứ hai.
        expect(fireEvent.keyDown(first, { key: 'Tab' })).toBe(true);
        expect(screen.queryByRole('menu')).toBeNull();
        expect(document.activeElement).toBe(button);
    });

    it('a menu with fields keeps Tab inside: past the last stop wraps to the first, and back', () => {
        render(() => (
            <MenuButton
                label="Khung"
                menu={() => (
                    <>
                        {item('a')}
                        <input aria-label="Hộp" />
                    </>
                )}
            >
                K
            </MenuButton>
        ));
        fireEvent.click(screen.getByRole('button', { name: 'Khung' }));
        const first = screen.getByRole('menuitem');
        const field = screen.getByLabelText('Hộp');
        field.focus();
        expect(fireEvent.keyDown(field, { key: 'Tab' })).toBe(false);
        expect(document.activeElement).toBe(first);
        expect(fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })).toBe(false);
        expect(document.activeElement).toBe(field);
        expect(screen.getByRole('menu')).toBeTruthy();
    });

    it('closes on an outside pointerdown', () => {
        render(() => (
            <MenuButton label="Khung" menu={() => item('a')}>
                K
            </MenuButton>
        ));
        fireEvent.click(screen.getByRole('button', { name: 'Khung' }));
        fireEvent.pointerDown(document.body);
        expect(screen.queryByRole('menu')).toBeNull();
    });

    it('closes when the menu calls close()', () => {
        render(() => (
            <MenuButton
                label="Khung"
                menu={(close) => (
                    <button role="menuitem" onClick={close}>
                        a
                    </button>
                )}
            >
                K
            </MenuButton>
        ));
        fireEvent.click(screen.getByRole('button', { name: 'Khung' }));
        fireEvent.click(screen.getByRole('menuitem'));
        expect(screen.queryByRole('menu')).toBeNull();
    });

    it('Escape stays with the menu: other document listeners never see it', () => {
        const drawer = vi.fn();
        // Đăng ký trước khi menu mở, như ngăn kéo điện thoại (task 11).
        document.addEventListener('keydown', drawer);
        render(() => (
            <MenuButton label="Khung" menu={() => item('a')}>
                K
            </MenuButton>
        ));
        fireEvent.click(screen.getByRole('button', { name: 'Khung' }));
        const event = new KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
        });
        screen.getByRole('menuitem').dispatchEvent(event);
        document.removeEventListener('keydown', drawer);
        expect(screen.queryByRole('menu')).toBeNull();
        expect(drawer).not.toHaveBeenCalled();
        expect(event.defaultPrevented).toBe(true);
    });

    it('focus goes into the menu; arrows walk the items, wrapping', () => {
        render(() => (
            <MenuButton
                label="Khung"
                menu={() => (
                    <>
                        {item('a')}
                        <button role="menuitemcheckbox" disabled>
                            off
                        </button>
                        {item('b')}
                    </>
                )}
            >
                K
            </MenuButton>
        ));
        fireEvent.click(screen.getByRole('button', { name: 'Khung' }));
        const [a, , b] = screen.getByRole('menu').querySelectorAll<HTMLElement>('button');
        expect(document.activeElement).toBe(a);
        fireEvent.keyDown(a!, { key: 'ArrowDown' });
        expect(document.activeElement).toBe(b);
        fireEvent.keyDown(b!, { key: 'ArrowDown' });
        expect(document.activeElement).toBe(a);
        fireEvent.keyDown(a!, { key: 'ArrowUp' });
        expect(document.activeElement).toBe(b);
        fireEvent.keyDown(b!, { key: 'Home' });
        expect(document.activeElement).toBe(a);
    });

    it('stays inside the viewport', () => {
        const rect = (left: number, top: number, width: number, height: number) =>
            ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;
        vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
            this: HTMLElement,
        ) {
            return this.getAttribute('role') === 'menu'
                ? rect(0, 0, 200, 300)
                : rect(window.innerWidth - 30, window.innerHeight - 40, 30, 30);
        });
        render(() => (
            <MenuButton label="Khung" menu={() => item('a')}>
                K
            </MenuButton>
        ));
        fireEvent.click(screen.getByRole('button', { name: 'Khung' }));
        const menu = screen.getByRole('menu');
        vi.restoreAllMocks();
        expect(parseFloat(menu.style.left)).toBe(window.innerWidth - 200 - 8);
        // Không đủ chỗ dưới nút: mở lên trên nút.
        expect(parseFloat(menu.style.top)).toBe(window.innerHeight - 40 - 300 - 2);
    });

    it('closes when the window resizes, focus back on the button, or the page scrolls', () => {
        render(() => (
            <MenuButton label="Khung" menu={() => item('a')}>
                K
            </MenuButton>
        ));
        const button = screen.getByRole('button', { name: 'Khung' });
        fireEvent.click(button);
        window.dispatchEvent(new Event('resize'));
        expect(screen.queryByRole('menu')).toBeNull();
        // Mục có tiêu điểm vừa bị gỡ (như "Toàn màn hình"): tiêu điểm về nút, không rơi xuống body.
        expect(document.activeElement).toBe(button);
        fireEvent.click(button);
        document.dispatchEvent(new Event('scroll'));
        expect(screen.queryByRole('menu')).toBeNull();
    });

    it('picking an item gives focus back to the button', () => {
        render(() => (
            <MenuButton
                label="Khung"
                menu={(close) => (
                    <button role="menuitem" onClick={close}>
                        a
                    </button>
                )}
            >
                K
            </MenuButton>
        ));
        const button = screen.getByRole('button', { name: 'Khung' });
        fireEvent.click(button);
        const entry = screen.getByRole('menuitem');
        expect(document.activeElement).toBe(entry);
        fireEvent.click(entry);
        expect(document.activeElement).toBe(button);
    });

    it('one menu at a time', () => {
        render(() => (
            <>
                <MenuButton label="Một" menu={() => item('a')}>
                    1
                </MenuButton>
                <MenuButton label="Hai" menu={() => item('b')}>
                    2
                </MenuButton>
            </>
        ));
        fireEvent.click(screen.getByRole('button', { name: 'Một' }));
        expect(screen.getAllByRole('menu')).toHaveLength(1);
        fireEvent.click(screen.getByRole('button', { name: 'Hai' }));
        const menus = screen.getAllByRole('menu');
        expect(menus).toHaveLength(1);
        expect(menus[0]!.getAttribute('aria-label')).toBe('Hai');
    });
});
