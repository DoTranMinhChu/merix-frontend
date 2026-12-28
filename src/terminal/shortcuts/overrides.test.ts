/**
 * Dựa trên broker_intelligence `frontend/test/shortcut-overrides.test.ts` và
 * `shortcut-overrides-store.test.ts` (`750b1eb`); đã sửa: `Chord.key` là `KeyboardEvent.code`, lưu ở
 * khoá riêng `merix.shortcuts`, thêm `conflictsOf`.
 */
import { describe, expect, it } from 'vitest';
import {
    chordFromEvent,
    conflictsOf,
    describeChord,
    loadShortcutOverrides,
    matchesChord,
    resolveShortcut,
    saveShortcutOverrides,
    SHORTCUTS_KEY,
    type Chord,
} from './overrides';
import { SHORTCUTS } from './registry';

function key(init: Partial<KeyboardEvent> = {}): KeyboardEvent {
    return {
        key: 'a',
        code: 'KeyA',
        ctrlKey: false,
        metaKey: false,
        altKey: false,
        shiftKey: false,
        ...init,
    } as KeyboardEvent;
}

const chord = (code: string, mods: Partial<Chord> = {}): Chord => ({
    key: code,
    ctrl: false,
    meta: false,
    alt: false,
    shift: false,
    ...mods,
});

const by = (id: string) => SHORTCUTS.find((s) => s.id === id)!;
const ctrlZ = () => key({ key: 'z', code: 'KeyZ', ctrlKey: true });
const ctrlU = () => key({ key: 'u', code: 'KeyU', ctrlKey: true });

function memory(initial?: string): Storage {
    const store = new Map<string, string>(initial === undefined ? [] : [[SHORTCUTS_KEY, initial]]);
    return {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => void store.set(k, v),
    } as unknown as Storage;
}

describe('reading a chord off an event', () => {
    it('keeps the physical key, so Option on a Mac records the same chord', () => {
        expect(chordFromEvent(key({ key: '¬', code: 'KeyL', altKey: true }))).toEqual(
            chord('KeyL', { alt: true }),
        );
    });

    it('keeps every modifier that was held', () => {
        expect(
            chordFromEvent(key({ key: 'S', code: 'KeyS', ctrlKey: true, shiftKey: true })),
        ).toEqual(chord('KeyS', { ctrl: true, shift: true }));
    });

    it('leaves a bare modifier key, and a key with no code, out', () => {
        expect(chordFromEvent(key({ key: 'Control', code: 'ControlLeft' }))).toBeNull();
        expect(chordFromEvent(key({ key: 'Shift', code: 'ShiftLeft' }))).toBeNull();
        expect(chordFromEvent(key({ key: 'Unidentified', code: '' }))).toBeNull();
    });
});

describe('matching a chord against an event', () => {
    const k = chord('KeyK', { ctrl: true });
    const press = (init: Partial<KeyboardEvent>) => key({ key: 'k', code: 'KeyK', ...init });

    it('wants the same key and exactly the same modifiers', () => {
        expect(matchesChord(k, press({ ctrlKey: true }))).toBe(true);
        expect(matchesChord(k, press({ ctrlKey: true, code: 'KeyJ' }))).toBe(false);
        expect(matchesChord(k, press({ ctrlKey: true, shiftKey: true }))).toBe(false);
        expect(matchesChord(k, press({}))).toBe(false);
    });
});

describe('describing a chord', () => {
    it('names every modifier held, in a fixed order', () => {
        expect(describeChord(chord('KeyK', { ctrl: true, alt: true }))).toBe('Ctrl + Alt + K');
    });

    it('names keys the way they are printed', () => {
        expect(describeChord(chord('Digit1', { alt: true }))).toBe('Alt + 1');
        expect(describeChord(chord('BracketRight'))).toBe(']');
        expect(describeChord(chord('Slash', { shift: true }))).toBe('Shift + /');
        expect(describeChord(chord('ArrowLeft'))).toBe('←');
        expect(describeChord(chord('F2'))).toBe('F2');
    });
});

describe('resolving a shortcut with overrides', () => {
    it("uses the shortcut's own match with no override", () => {
        expect(resolveShortcut(by('undo'), {}, ctrlZ())).toBe(true);
    });

    it('uses the override instead of the default once one is set', () => {
        const o = { undo: chord('KeyU', { ctrl: true }) };
        expect(resolveShortcut(by('undo'), o, ctrlZ())).toBe(false);
        expect(resolveShortcut(by('undo'), o, ctrlU())).toBe(true);
    });

    it('gives a chord to whoever claimed it', () => {
        const o = { redo: chord('KeyZ', { ctrl: true }) };
        expect(resolveShortcut(by('undo'), o, ctrlZ())).toBe(false);
        expect(resolveShortcut(by('redo'), o, ctrlZ())).toBe(true);
    });

    it('lets the chord set last win over an earlier override', () => {
        const o = { redo: chord('KeyU', { ctrl: true }), undo: chord('KeyU', { ctrl: true }) };
        expect(resolveShortcut(by('redo'), o, ctrlU())).toBe(false);
        expect(resolveShortcut(by('undo'), o, ctrlU())).toBe(true);
    });
});

describe('conflicts', () => {
    it('names the shortcuts a chord takes over', () => {
        expect(conflictsOf('redo', chord('KeyZ', { ctrl: true }), {})).toEqual(['undo']);
        expect(conflictsOf('undo', chord('KeyT', { alt: true }), {})).toEqual(['tool.trendline']);
        expect(conflictsOf('undo', chord('Slash', { shift: true }), {})).toEqual(['help']);
        expect(conflictsOf('undo', chord('ArrowLeft', { shift: true }), {})).toEqual(['panLeft']);
        expect(conflictsOf('undo', chord('End'), {})).toEqual(['goToRealtime']);
    });

    it("compares against another shortcut's own chord, not its default", () => {
        const o = { redo: chord('KeyU', { ctrl: true }) };
        expect(conflictsOf('undo', chord('KeyU', { ctrl: true }), o)).toEqual(['redo']);
        // Ctrl+Y là alias mặc định của redo: redo đã đổi phím thì alias cũng đi theo.
        expect(conflictsOf('undo', chord('KeyY', { ctrl: true }), o)).toEqual([]);
    });
});

describe('stored overrides', () => {
    it('starts with none, also on broken or foreign data', () => {
        for (const raw of [
            undefined,
            '{',
            'null',
            '[]',
            JSON.stringify({ version: 2, overrides: { undo: chord('KeyU') } }),
        ]) {
            expect(loadShortcutOverrides(memory(raw))).toEqual({});
        }
        expect(loadShortcutOverrides(null)).toEqual({});
        const blocked = {
            getItem: () => {
                throw new Error('blocked');
            },
        } as unknown as Storage;
        expect(loadShortcutOverrides(blocked)).toEqual({});
    });

    it('survives a reload, in the order they were set', () => {
        const storage = memory();
        const o = { redo: chord('KeyU', { ctrl: true }), undo: chord('KeyU', { ctrl: true }) };
        expect(saveShortcutOverrides(o, storage)).toBe(true);
        expect(Object.keys(loadShortcutOverrides(storage))).toEqual(['redo', 'undo']);
        expect(loadShortcutOverrides(storage)).toEqual(o);
    });

    it('drops unknown ids and chords with no key', () => {
        const raw = `{"version":1,"overrides":{"__proto__":{"key":"KeyA"},"nope":{"key":"KeyA"},
            "undo":{"ctrl":true},"redo":{"key":""},"copy":null,"paste":{"key":"KeyP","ctrl":1}}}`;
        expect(loadShortcutOverrides(memory(raw))).toEqual({ paste: chord('KeyP') });
    });

    it('says when saving failed', () => {
        const full = {
            setItem: () => {
                throw new Error('quota');
            },
        } as unknown as Storage;
        expect(saveShortcutOverrides({}, full)).toBe(false);
        expect(saveShortcutOverrides({}, null)).toBe(false);
    });
});
