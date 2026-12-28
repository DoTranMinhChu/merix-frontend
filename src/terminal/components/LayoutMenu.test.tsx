// @vitest-environment happy-dom
/**
 * Ô lưới tới sau khi menu "Lưới biểu đồ" đã mở. File riêng: `lazy()` của `TopBar` nhớ chunk đã tải,
 * nên chỉ ca đầu tiên nạp nó mới thấy nội dung tới muộn.
 */
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import type { WorkspaceActions } from '../state/workspace';
import { DEFAULT_WORKSPACE } from '../workspace/storage';
import { LayoutMenu } from './TopBar';

const picker = vi.hoisted(() => {
    let open!: () => void;
    const shut = new Promise<void>((resolve) => (open = resolve));
    return { shut, open };
});
vi.mock('./LayoutPicker', async (importOriginal) => {
    await picker.shut;
    return importOriginal();
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

it('places the menu again once the late grid arrives', async () => {
    // Nút sát mép phải; menu rỗng rộng 0, có ô lưới thì rộng 300.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
        this: HTMLElement,
    ) {
        const menu = this.getAttribute('role') === 'menu';
        const width = menu ? (this.querySelector('[role^="menuitem"]') ? 300 : 0) : 100;
        const left = menu ? 0 : window.innerWidth - 108;
        return DOMRect.fromRect({ x: left, y: menu ? 0 : 10, width, height: menu ? 120 : 30 });
    });
    render(() => (
        <LayoutMenu
            ws={DEFAULT_WORKSPACE}
            actions={{ setLayout: vi.fn() } as unknown as WorkspaceActions}
            locale="vi"
        />
    ));
    fireEvent.click(screen.getByRole('button', { name: 'Lưới biểu đồ' }));
    const menu = screen.getByRole('menu');
    expect(menu.querySelector('[role^="menuitem"]')).toBeNull();

    picker.open();
    const first = await screen.findByRole('menuitemradio', { name: '1 biểu đồ' });
    // Căn phải theo nút, với cỡ thật của menu: không tràn khỏi mép khung nhìn.
    await vi.waitFor(() => expect(menu.style.left).toBe(`${window.innerWidth - 8 - 300}px`));
    expect(document.activeElement).toBe(first);
});
