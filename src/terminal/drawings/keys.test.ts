// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { drawingCommandFor, type DrawingCommand } from './keys';

afterEach(() => {
    document.body.innerHTML = '';
    window.getSelection()?.removeAllRanges();
});

/** Bấm phím trên `target` và đọc lệnh ở chính listener của nó. */
function press(
    init: KeyboardEventInit,
    target: HTMLElement = document.body,
    handledFirst = false,
): DrawingCommand | null {
    let command: DrawingCommand | null | undefined;
    const before = (e: Event) => e.preventDefault();
    const read = (e: KeyboardEvent) => (command = drawingCommandFor(e));
    if (handledFirst) document.addEventListener('keydown', before, { capture: true });
    target.addEventListener('keydown', read);
    target.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }),
    );
    target.removeEventListener('keydown', read);
    document.removeEventListener('keydown', before, { capture: true });
    return command ?? null;
}

const ctrl = { ctrlKey: true };
const meta = { metaKey: true };

describe('drawingCommandFor', () => {
    it.each<[string, KeyboardEventInit, DrawingCommand | null]>([
        ['Ctrl+Z', { ...ctrl, key: 'z', code: 'KeyZ' }, 'undo'],
        ['Cmd+Z', { ...meta, key: 'z', code: 'KeyZ' }, 'undo'],
        ['Ctrl+Shift+Z', { ...ctrl, shiftKey: true, key: 'Z', code: 'KeyZ' }, 'redo'],
        ['Cmd+Shift+Z', { ...meta, shiftKey: true, key: 'Z', code: 'KeyZ' }, 'redo'],
        ['Ctrl+Y', { ...ctrl, key: 'y', code: 'KeyY' }, 'redo'],
        ['Cmd+Y is browser history, not redo', { ...meta, key: 'y', code: 'KeyY' }, null],
        ['Ctrl+C', { ...ctrl, key: 'c', code: 'KeyC' }, 'copy'],
        ['Cmd+C', { ...meta, key: 'c', code: 'KeyC' }, 'copy'],
        ['Ctrl+V', { ...ctrl, key: 'v', code: 'KeyV' }, 'paste'],
        ['Cmd+V', { ...meta, key: 'v', code: 'KeyV' }, 'paste'],
        ['Alt+]', { altKey: true, key: ']', code: 'BracketRight' }, 'bringToFront'],
        ['Alt+[', { altKey: true, key: '[', code: 'BracketLeft' }, 'sendToBack'],
        ['Alt+M', { altKey: true, key: 'm', code: 'KeyM' }, 'toggleMagnet'],
        ['Alt+S', { altKey: true, key: 's', code: 'KeyS' }, 'toggleStay'],
        ['Alt+T', { altKey: true, key: 't', code: 'KeyT' }, { tool: 'trendline' }],
        ['Alt+H', { altKey: true, key: 'h', code: 'KeyH' }, { tool: 'horizontal' }],
        ['Alt+V', { altKey: true, key: 'v', code: 'KeyV' }, { tool: 'vertical' }],
        ['Alt+F', { altKey: true, key: 'f', code: 'KeyF' }, { tool: 'fib' }],
        ['Alt+R', { altKey: true, key: 'r', code: 'KeyR' }, { tool: 'rectangle' }],
        ['Alt+W', { altKey: true, key: 'w', code: 'KeyW' }, { tool: 'text' }],
        // Option trên máy Mac đổi ký tự (⌥T gõ "†"): đọc theo vị trí phím.
        ['Option+T on a Mac', { altKey: true, key: '†', code: 'KeyT' }, { tool: 'trendline' }],
        ['Ctrl+Alt+T is not a tool', { altKey: true, ctrlKey: true, key: 't', code: 'KeyT' }, null],
        ['a plain T', { key: 't', code: 'KeyT' }, null],
    ])('%s', (_, init, expected) => {
        expect(press(init)).toEqual(expected);
    });

    it('ignores text fields', () => {
        const input = document.createElement('input');
        const area = document.createElement('textarea');
        const select = document.createElement('select');
        const editable = document.createElement('div');
        editable.setAttribute('contenteditable', 'true');
        const inside = document.createElement('span');
        editable.append(inside);
        document.body.append(input, area, select, editable);
        for (const target of [input, area, select, editable, inside]) {
            expect(press({ ...ctrl, key: 'z', code: 'KeyZ' }, target), target.tagName).toBeNull();
            expect(press({ altKey: true, key: 't', code: 'KeyT' }, target)).toBeNull();
        }
    });

    it('ignores a key that is composing text (Telex, VNI)', () => {
        expect(press({ ...ctrl, key: 'z', code: 'KeyZ', isComposing: true })).toBeNull();
        expect(press({ altKey: true, key: 't', code: 'KeyT', keyCode: 229 })).toBeNull();
    });

    it('ignores handled events', () => {
        expect(press({ ...ctrl, key: 'z', code: 'KeyZ' }, document.body, true)).toBeNull();
    });

    it('copy yields to a text selection', () => {
        const p = document.createElement('p');
        p.textContent = 'FPT 123,4';
        document.body.append(p);
        window.getSelection()!.selectAllChildren(p);
        expect(press({ ...ctrl, key: 'c', code: 'KeyC' })).toBeNull();
        // Chỉ chép mới nhường: các lệnh khác vẫn chạy.
        expect(press({ ...ctrl, key: 'z', code: 'KeyZ' })).toBe('undo');
        window.getSelection()!.removeAllRanges();
        expect(press({ ...ctrl, key: 'c', code: 'KeyC' })).toBe('copy');
    });

    it('leaves Delete and Enter to the engine', () => {
        for (const key of ['Delete', 'Backspace', 'Enter', 'Escape']) {
            expect(press({ key }), key).toBeNull();
        }
    });
});
