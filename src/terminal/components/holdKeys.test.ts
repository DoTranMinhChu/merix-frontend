// @vitest-environment happy-dom
import { createRoot, createSignal } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { holdKeys } from './holdKeys';

let dispose = () => {};
afterEach(() => {
    dispose();
    document.body.replaceChildren();
    vi.useRealTimers();
});

/** Hộp đang chờ chunk: `reached` là phím tắt của trang hay engine đứng sau lớp giữ. */
function setup() {
    const cancel = vi.fn();
    const push = vi.fn();
    const reached = vi.fn();
    let field: Element | null = null;
    const [open, setOpen] = createSignal(true);
    const held = createRoot((done) => {
        dispose = done;
        return holdKeys(
            open,
            () => field,
            () => {
                cancel();
                setOpen(false);
            },
            { push },
        );
    });
    document.body.addEventListener('keydown', reached);
    /** `false`: trình duyệt cũng không nhận phím. */
    const press = (key: string, extra: KeyboardEventInit = {}) =>
        document.body.dispatchEvent(
            new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...extra }),
        );
    const stop = () => document.body.removeEventListener('keydown', reached);
    return { cancel, push, reached, held, press, stop, arrive: (el: Element) => (field = el) };
}

describe('holdKeys', () => {
    it('modified keys reach neither the engine nor the terminal; browser combos still work', () => {
        const { press, reached, held, stop } = setup();
        for (const key of ['Backspace', 'Delete', 'Enter']) {
            expect(press(key, { ctrlKey: true })).toBe(false);
            expect(press(key, { altKey: true })).toBe(false);
            expect(press(key, { metaKey: true })).toBe(false);
        }
        expect(press('k', { ctrlKey: true })).toBe(false);
        for (const key of ['r', 'w', 'l']) expect(press(key, { ctrlKey: true })).toBe(true);
        expect(press('F5')).toBe(true);
        expect(reached).not.toHaveBeenCalled();
        expect(held()).toEqual({ text: '', enter: false });
        stop();
    });

    it('Tab is dropped, so the focus does not move behind the dialog', () => {
        const { press, held, stop } = setup();
        expect(press('Tab')).toBe(false);
        expect(press('Tab', { shiftKey: true })).toBe(false);
        expect(held().text).toBe('');
        stop();
    });

    it('a click into another field cancels the open, so typing goes there', () => {
        const { press, cancel, stop } = setup();
        const other = document.body.appendChild(document.createElement('input'));
        document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        expect(cancel).not.toHaveBeenCalled();
        other.dispatchEvent(new Event('pointerdown', { bubbles: true }));
        expect(cancel).toHaveBeenCalledOnce();
        expect(press('a')).toBe(true);
        stop();
    });

    it('a chunk that hangs is given up after 10 s with the load failure notice', () => {
        vi.useFakeTimers();
        const { press, cancel, push, stop } = setup();
        vi.advanceTimersByTime(9999);
        expect(cancel).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(cancel).toHaveBeenCalledOnce();
        expect(push).toHaveBeenCalledWith('panel.loadFailed');
        expect(press('a')).toBe(true);
        stop();
    });

    it('the field arriving ends the hold and its timeout', () => {
        vi.useFakeTimers();
        const { press, cancel, arrive, stop } = setup();
        arrive(document.body);
        expect(press('a')).toBe(true);
        vi.advanceTimersByTime(15_000);
        expect(cancel).not.toHaveBeenCalled();
        stop();
    });

    it('unmounting removes the hold', () => {
        const { press, stop } = setup();
        expect(press('a')).toBe(false);
        dispose();
        expect(press('a')).toBe(true);
        stop();
    });
});
