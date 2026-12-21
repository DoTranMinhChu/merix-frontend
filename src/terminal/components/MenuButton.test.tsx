// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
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
