// @vitest-environment happy-dom
/**
 * Dựa trên broker_intelligence `frontend/test/shortcut-help.test.tsx` (`750b1eb`); đã sửa: thử
 * component riêng (mở bằng `?` và "phím nào cũng làm việc" thử ở `Terminal.test.tsx`).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@solidjs/testing-library';
import { createSignal } from 'solid-js';
import { en } from '../i18n';
import type { ShortcutOverrides } from '../shortcuts/overrides';
import { SHORTCUTS } from '../shortcuts/registry';
import { ShortcutHelp } from './ShortcutHelp';

afterEach(cleanup);

function setup() {
    const [overrides, setOverrides] = createSignal<ShortcutOverrides>({});
    const onClose = vi.fn();
    render(() => (
        <ShortcutHelp
            locale="en"
            overrides={overrides()}
            onRebind={(id, chord) => setOverrides((o) => ({ ...o, [id]: chord }))}
            onReset={(id) =>
                setOverrides((o) => {
                    const { [id]: _, ...rest } = o;
                    return rest;
                })
            }
            onClose={onClose}
        />
    ));
    return { onClose, overrides };
}

const row = (label: string) =>
    [...document.querySelectorAll<HTMLElement>('.shortcut-row')].find(
        (each) => each.querySelector('.shortcut-label')!.textContent === label,
    )!;
const button = (label: string, name: string) =>
    within(row(label)).getByRole<HTMLButtonElement>('button', { name: `${name} ${label}` });
const rebind = (label: string) => button(label, 'Change');
const reset = (label: string) => button(label, 'Reset to the default');
const kbd = (label: string) => row(label).querySelector('kbd')!.textContent;
const press = (init: KeyboardEventInit) => fireEvent.keyDown(document.body, init);

describe('ShortcutHelp', () => {
    it('is a modal dialog that lists every shortcut with its keys', () => {
        setup();
        const dialog = screen.getByRole('dialog', { name: en['shortcuts.title'] });
        expect(dialog.getAttribute('aria-modal')).toBe('true');
        expect(document.activeElement).toBe(dialog);
        for (const s of SHORTCUTS) expect(kbd(en[s.labelKey]), s.id).toBe(s.keys);
        for (const group of ['Chart', 'Drawing', 'Editing', 'Panels'])
            expect(within(dialog).getByRole('heading', { name: group })).toBeTruthy();
    });

    it('closes on Escape, the close button and the backdrop', () => {
        const { onClose } = setup();
        press({ key: 'Escape' });
        fireEvent.click(screen.getByRole('button', { name: 'Close' }));
        fireEvent.pointerDown(document.querySelector('.shortcut-backdrop')!);
        expect(onClose).toHaveBeenCalledTimes(3);
    });

    it('records the next chord; Escape cancels the recording only', () => {
        const { onClose, overrides } = setup();
        expect(reset('Undo').disabled).toBe(true);
        fireEvent.click(rebind('Undo'));
        expect(rebind('Undo').textContent).toBe(en['shortcuts.listening']);
        // Phím bổ trợ một mình chưa là tổ hợp.
        press({ key: 'Control', code: 'ControlLeft', ctrlKey: true });
        press({ key: 'Escape', code: 'Escape' });
        expect(rebind('Undo').textContent).toBe('Change');
        expect(overrides()).toEqual({});
        expect(onClose).not.toHaveBeenCalled();

        fireEvent.click(rebind('Undo'));
        expect(press({ key: 'u', code: 'KeyU', ctrlKey: true })).toBe(false);
        expect(overrides()['undo']?.key).toBe('KeyU');
        expect(kbd('Undo')).toBe('Ctrl + U');
    });

    it('resets a remapped shortcut back to its default', () => {
        setup();
        fireEvent.click(rebind('Undo'));
        press({ key: 'u', code: 'KeyU', ctrlKey: true });
        fireEvent.click(reset('Undo'));
        expect(kbd('Undo')).toBe('Ctrl/Cmd + Z');
    });

    it('says on the overridden row which shortcut took its keys', () => {
        setup();
        expect(document.querySelector('.shortcut-conflict')).toBeNull();
        fireEvent.click(rebind('Redo'));
        press({ key: 'z', code: 'KeyZ', ctrlKey: true });
        const note = en['shortcuts.conflict'].replace('{name}', 'Redo');
        expect(row('Undo').querySelector('.shortcut-conflict')!.textContent).toBe(note);
        expect(document.querySelectorAll('.shortcut-conflict')).toHaveLength(1);

        // Đặt cùng tổ hợp cho việc thứ ba: hai dòng kia bị đè, dòng mới nhất thắng.
        fireEvent.click(rebind('Undo'));
        press({ key: 'z', code: 'KeyZ', ctrlKey: true });
        expect(row('Undo').querySelector('.shortcut-conflict')).toBeNull();
        expect(row('Redo').querySelector('.shortcut-conflict')!.textContent).toBe(
            en['shortcuts.conflict'].replace('{name}', 'Undo'),
        );
    });
});
