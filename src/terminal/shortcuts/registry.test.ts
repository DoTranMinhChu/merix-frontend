// @vitest-environment happy-dom
/**
 * Dựa trên broker_intelligence `frontend/test/shortcuts.test.ts` (`750b1eb`); đã sửa: bảng phím của
 * MERIX (bỏ `editor`, `deleteSelected`, khung 4–9), ô nhập chỉ cho Ctrl/Cmd+K đi qua, và chuyển vào
 * đây mọi trường hợp của `drawings/keys.test.ts` cũ.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { vi as viCatalog } from '../i18n';
import { en } from '../i18n/en';
import { SHORTCUTS, shortcutFor, shortcutLabel, type ShortcutId } from './registry';

afterEach(() => {
    document.body.innerHTML = '';
    window.getSelection()?.removeAllRanges();
});

/** Bấm phím trên `target` và đọc phím tắt ở chính listener của nó. */
function press(init: KeyboardEventInit, target: HTMLElement = document.body): ShortcutId | null {
    let found: ShortcutId | null = null;
    const read = (e: KeyboardEvent) => (found = shortcutFor(e)?.id ?? null);
    target.addEventListener('keydown', read);
    target.dispatchEvent(
        new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }),
    );
    target.removeEventListener('keydown', read);
    return found;
}

const ctrl = { ctrlKey: true };
const meta = { metaKey: true };
const alt = { altKey: true };
const shift = { shiftKey: true };
const by = (id: ShortcutId) => SHORTCUTS.find((s) => s.id === id)!;

describe('the shortcut registry', () => {
    it('gives every shortcut a label in both catalogs', () => {
        for (const s of SHORTCUTS) {
            expect(viCatalog[s.labelKey], s.id).toBeTruthy();
            expect(en[s.labelKey], s.id).toBeTruthy();
        }
    });

    it('has no two shortcuts with the same id or the same keys', () => {
        expect(new Set(SHORTCUTS.map((s) => s.id)).size).toBe(SHORTCUTS.length);
        expect(new Set(SHORTCUTS.map((s) => s.keys)).size).toBe(SHORTCUTS.length);
    });

    it.each<[string, KeyboardEventInit, ShortcutId | null]>([
        ['?', { ...shift, key: '?', code: 'Slash' }, 'help'],
        ['Ctrl+K', { ...ctrl, key: 'k', code: 'KeyK' }, 'commandPalette'],
        ['Cmd+K', { ...meta, key: 'k', code: 'KeyK' }, 'commandPalette'],
        ['Alt+K', { ...alt, key: 'k', code: 'KeyK' }, 'symbolSearch'],
        ['Alt+I', { ...alt, key: 'i', code: 'KeyI' }, 'indicatorSearch'],
        ['Alt+B', { ...alt, key: 'b', code: 'KeyB' }, 'sidebar'],
        ['Ctrl+Z', { ...ctrl, key: 'z', code: 'KeyZ' }, 'undo'],
        ['Cmd+Z', { ...meta, key: 'z', code: 'KeyZ' }, 'undo'],
        ['Ctrl+Z on a Cyrillic layout', { ...ctrl, key: 'я', code: 'KeyZ' }, 'undo'],
        ['Ctrl+Shift+Z', { ...ctrl, ...shift, key: 'Z', code: 'KeyZ' }, 'redo'],
        ['Cmd+Shift+Z', { ...meta, ...shift, key: 'Z', code: 'KeyZ' }, 'redo'],
        ['Ctrl+Y', { ...ctrl, key: 'y', code: 'KeyY' }, 'redo'],
        ['Cmd+Y is browser history, not redo', { ...meta, key: 'y', code: 'KeyY' }, null],
        ['Ctrl+C', { ...ctrl, key: 'c', code: 'KeyC' }, 'copy'],
        ['Cmd+C', { ...meta, key: 'c', code: 'KeyC' }, 'copy'],
        ['Ctrl+V', { ...ctrl, key: 'v', code: 'KeyV' }, 'paste'],
        ['Cmd+V', { ...meta, key: 'v', code: 'KeyV' }, 'paste'],
        ['Alt+]', { ...alt, key: ']', code: 'BracketRight' }, 'bringToFront'],
        ['Alt+[', { ...alt, key: '[', code: 'BracketLeft' }, 'sendToBack'],
        ['Alt+M', { ...alt, key: 'm', code: 'KeyM' }, 'magnet'],
        ['Alt+S', { ...alt, key: 's', code: 'KeyS' }, 'stay'],
        ['Alt+T', { ...alt, key: 't', code: 'KeyT' }, 'tool.trendline'],
        ['Alt+H', { ...alt, key: 'h', code: 'KeyH' }, 'tool.horizontal'],
        ['Alt+V', { ...alt, key: 'v', code: 'KeyV' }, 'tool.vertical'],
        ['Alt+F', { ...alt, key: 'f', code: 'KeyF' }, 'tool.fib'],
        ['Alt+R', { ...alt, key: 'r', code: 'KeyR' }, 'tool.rectangle'],
        ['Alt+W', { ...alt, key: 'w', code: 'KeyW' }, 'tool.text'],
        ['Alt+1', { ...alt, key: '1', code: 'Digit1' }, 'timeframe1'],
        ['Alt+2', { ...alt, key: '2', code: 'Digit2' }, 'timeframe2'],
        ['Option+3 on a Mac', { ...alt, key: '£', code: 'Digit3' }, 'timeframe3'],
        ['Alt+4 is nothing', { ...alt, key: '4', code: 'Digit4' }, null],
        ['Alt+G', { ...alt, key: 'g', code: 'KeyG' }, 'goToDate'],
        ['End', { key: 'End', code: 'End' }, 'goToRealtime'],
        ['Home', { key: 'Home', code: 'Home' }, 'goToStart'],
        ['Shift+Left', { ...shift, key: 'ArrowLeft', code: 'ArrowLeft' }, 'panLeft'],
        ['Shift+Right', { ...shift, key: 'ArrowRight', code: 'ArrowRight' }, 'panRight'],
        ['Shift+Up', { ...shift, key: 'ArrowUp', code: 'ArrowUp' }, 'zoomIn'],
        ['Shift+Down', { ...shift, key: 'ArrowDown', code: 'ArrowDown' }, 'zoomOut'],
        ['a bare arrow', { key: 'ArrowLeft', code: 'ArrowLeft' }, null],
        ['Alt+0', { ...alt, key: '0', code: 'Digit0' }, 'resetViewport'],
        ['Alt+L', { ...alt, key: 'l', code: 'KeyL' }, 'logScale'],
        ['Alt+P', { ...alt, key: 'p', code: 'KeyP' }, 'percentScale'],
        ['Alt+Shift+R', { ...alt, ...shift, key: 'R', code: 'KeyR' }, 'replay'],
        ['Alt+C', { ...alt, key: 'c', code: 'KeyC' }, 'copyImage'],
        ['Alt+X', { ...alt, key: 'x', code: 'KeyX' }, 'exportCsv'],
        ['Alt+D', { ...alt, key: 'd', code: 'KeyD' }, 'dataWindow'],
        // Option trên máy Mac đổi ký tự (⌥T gõ "†"): đọc theo vị trí phím.
        ['Option+T on a Mac', { ...alt, key: '†', code: 'KeyT' }, 'tool.trendline'],
        ['Ctrl+Alt+T is not a tool', { ...alt, ...ctrl, key: 't', code: 'KeyT' }, null],
        ['a plain T', { key: 't', code: 'KeyT' }, null],
        ['a bare digit', { key: '1', code: 'Digit1' }, null],
    ])('%s', (_, init, expected) => {
        expect(press(init)).toBe(expected);
    });

    it('leaves text fields alone, except for the command palette', () => {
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
            expect(press({ ...alt, key: 't', code: 'KeyT' }, target)).toBeNull();
            expect(press({ ...alt, key: '¡', code: 'Digit1' }, target)).toBeNull();
            expect(press({ ...shift, key: '?', code: 'Slash' }, target)).toBeNull();
            expect(press({ ...ctrl, key: 'k', code: 'KeyK' }, target)).toBe('commandPalette');
        }
    });

    it('ignores a key that is composing text (Telex, VNI) or already handled', () => {
        expect(press({ ...ctrl, key: 'z', code: 'KeyZ', isComposing: true })).toBeNull();
        expect(press({ ...alt, key: 't', code: 'KeyT', keyCode: 229 })).toBeNull();
        const handled = (e: Event) => e.preventDefault();
        document.addEventListener('keydown', handled, { capture: true });
        expect(press({ ...ctrl, key: 'z', code: 'KeyZ' })).toBeNull();
        document.removeEventListener('keydown', handled, { capture: true });
    });

    it('copy yields to a text selection', () => {
        const p = document.createElement('p');
        p.textContent = 'FPT 123,4';
        document.body.append(p);
        window.getSelection()!.selectAllChildren(p);
        expect(press({ ...ctrl, key: 'c', code: 'KeyC' })).toBeNull();
        // Chỉ chép mới nhường: các phím khác vẫn chạy.
        expect(press({ ...ctrl, key: 'z', code: 'KeyZ' })).toBe('undo');
        window.getSelection()!.removeAllRanges();
        expect(press({ ...ctrl, key: 'c', code: 'KeyC' })).toBe('copy');
    });

    it('leaves Delete, Enter and Escape to the engine', () => {
        for (const key of ['Delete', 'Backspace', 'Enter', 'Escape']) {
            expect(press({ key, code: key }), key).toBeNull();
        }
    });

    it('writes Alt as ⌥ and Ctrl/Cmd as ⌘ on a Mac', () => {
        expect(shortcutLabel(by('logScale'), true)).toBe('⌥L');
        expect(shortcutLabel(by('undo'), true)).toBe('⌘Z');
        expect(shortcutLabel(by('replay'), true)).toBe('⌥⇧R');
        expect(shortcutLabel(by('logScale'), false)).toBe('Alt + L');
        expect(shortcutLabel(by('redo'), false)).toBe('Ctrl/Cmd + Shift + Z · Ctrl + Y');
    });
});
