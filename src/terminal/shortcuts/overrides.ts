/**
 * Dựa trên broker_intelligence `frontend/src/shortcuts/overrides.ts` (`750b1eb`); đã sửa:
 * `Chord.key` là ký tự gõ ra (theo bố cục bàn phím), tổ hợp đặt sau thắng tổ hợp đặt trước, thêm lưu/đọc
 * `merix.shortcuts` và `conflictsOf`.
 */
import { isRecord } from '../../account/meta';
import { saveDoc, type SaveOutcome } from '../workspace/saveDoc';
import { SHORTCUTS, shortcutLabel, type Shortcut, type ShortcutId } from './registry';

export const SHORTCUTS_KEY = 'merix.shortcuts';

/**
 * A key combination, as data rather than a predicate: a chord a reader typed is exactly the keys
 * they held.
 */
export interface Chord {
    /** Ký tự gõ ra, chữ thường (`k`, `1`, `?`); phím không ra ký tự thì là `code` (`End`, `F2`). */
    readonly key: string;
    /** `code` lúc ghi: chỉ để so trùng với phím mặc định khớp theo vị trí; khớp phím theo `key`. */
    readonly code?: string;
    readonly ctrl: boolean;
    readonly meta: boolean;
    readonly alt: boolean;
    readonly shift: boolean;
}

/** Thứ tự khoá là thứ tự đặt: hai tổ hợp trùng nhau thì cái sau thắng. */
export type ShortcutOverrides = Readonly<Partial<Record<ShortcutId, Chord>>>;

/** The modifier keys alone are not a chord; they are half of one. */
const BARE_MODIFIERS = new Set(['Control', 'Meta', 'Alt', 'AltGraph', 'Shift']);

const PUNCTUATION: Readonly<Record<string, string>> = {
    BracketLeft: '[',
    BracketRight: ']',
    Slash: '/',
    Backslash: '\\',
    Minus: '-',
    Equal: '=',
    Semicolon: ';',
    Quote: "'",
    Comma: ',',
    Period: '.',
    Backquote: '`',
};

/**
 * Ký tự của phím, để ghi, khớp, hiện và so trùng cùng một dạng. Theo ký tự gõ ra nên đúng bố cục
 * bàn phím; chỉ dùng vị trí phím khi không có ký tự, hay khi Option trên Mac (hoặc AltGr) đổi ký
 * tự thành "¬", "†" (K-44): vị trí ấy đọc theo bàn phím US.
 */
function keyOf(event: KeyboardEvent): string {
    const { key, code = '' } = event;
    if (key.length === 1 && !(event.altKey && !/^[!-~]$/u.test(key))) return key.toLowerCase();
    if (/^Key[A-Z]$/u.test(code)) return code.slice(3).toLowerCase();
    if (/^Digit\d$/u.test(code)) return code.slice(5);
    return PUNCTUATION[code] ?? code;
}

/** What the reader just pressed, or null while they are still holding a modifier alone. */
export function chordFromEvent(event: KeyboardEvent): Chord | null {
    const key = BARE_MODIFIERS.has(event.key) ? '' : keyOf(event);
    if (key === '') return null;
    return {
        key,
        ...(event.code && { code: event.code }),
        ctrl: event.ctrlKey,
        meta: event.metaKey,
        alt: event.altKey,
        shift: event.shiftKey,
    };
}

/** Whether an event is exactly a chord — the same key and no more, no fewer, modifiers. */
export function matchesChord(chord: Chord, event: KeyboardEvent): boolean {
    return (
        keyOf(event) === chord.key &&
        event.ctrlKey === chord.ctrl &&
        event.metaKey === chord.meta &&
        event.altKey === chord.alt &&
        event.shiftKey === chord.shift
    );
}

const ARROWS: Readonly<Record<string, string>> = {
    ArrowLeft: '←',
    ArrowRight: '→',
    ArrowUp: '↑',
    ArrowDown: '↓',
};

/**
 * Phím đang dùng của phím tắt `id`, ghi như hộp phím tắt (⌘K trên Mac): tổ hợp người dùng đặt, không
 * thì phím mặc định; `undefined` khi không có phím tắt ấy.
 */
export function keysFor(id: string, overrides: ShortcutOverrides): string | undefined {
    const own = overrides[id as ShortcutId];
    const keys = own ? describeChord(own) : SHORTCUTS.find((each) => each.id === id)?.keys;
    return keys === undefined ? undefined : shortcutLabel({ keys });
}

/** How a chord reads in the shortcuts dialog. */
export function describeChord(chord: Chord): string {
    const parts: string[] = [];
    if (chord.ctrl) parts.push('Ctrl');
    if (chord.meta) parts.push('Cmd');
    if (chord.alt) parts.push('Alt');
    if (chord.shift) parts.push('Shift');
    parts.push(chord.key.length === 1 ? chord.key.toUpperCase() : (ARROWS[chord.key] ?? chord.key));
    return parts.join(' + ');
}

/**
 * Whether a shortcut fires for this event, honouring the reader's own remapping.
 *
 * A shortcut with its own override answers only to that chord — the default is gone. A shortcut
 * with no override gives way once some other shortcut has claimed its chord; between two overrides
 * the one set later wins.
 */
export function resolveShortcut(
    shortcut: Pick<Shortcut, 'id' | 'match'>,
    overrides: ShortcutOverrides,
    event: KeyboardEvent,
): boolean {
    const ids = Object.keys(overrides) as ShortcutId[];
    const own = overrides[shortcut.id];
    if (own !== undefined && !matchesChord(own, event)) return false;
    const later = own === undefined ? ids : ids.slice(ids.indexOf(shortcut.id) + 1);
    if (later.some((id) => matchesChord(overrides[id]!, event))) return false;
    return own !== undefined || shortcut.match(event);
}

/** Sự kiện mà một tổ hợp sinh ra, để hỏi `match` mặc định của các phím tắt khác. */
function eventOf(chord: Chord): KeyboardEvent {
    return {
        key: chord.key,
        code: chord.code ?? '',
        ctrlKey: chord.ctrl,
        metaKey: chord.meta,
        altKey: chord.alt,
        shiftKey: chord.shift,
    } as KeyboardEvent;
}

/** Các phím tắt khác đang (hay mặc định) dùng tổ hợp này. */
export function conflictsOf(
    id: ShortcutId,
    chord: Chord,
    overrides: ShortcutOverrides,
): ShortcutId[] {
    const event = eventOf(chord);
    return SHORTCUTS.filter((s) => {
        if (s.id === id) return false;
        const own = overrides[s.id];
        return own !== undefined ? matchesChord(own, event) : s.match(event);
    }).map((s) => s.id);
}

/** Kho hỏng, lạ phiên bản hay bị chặn thì như chưa đổi phím nào. */
export function loadShortcutOverrides(storage: Storage | null): ShortcutOverrides {
    const out: Partial<Record<ShortcutId, Chord>> = {};
    try {
        const data = JSON.parse(storage?.getItem(SHORTCUTS_KEY) ?? 'null') as {
            version?: unknown;
            overrides?: Record<string, Partial<Record<keyof Chord, unknown>> | null>;
        } | null;
        if (data?.version !== 1) return out;
        const known = new Set<string>(SHORTCUTS.map((s) => s.id));
        for (const [id, raw] of Object.entries(data.overrides ?? {})) {
            if (!known.has(id) || typeof raw?.key !== 'string' || raw.key === '') continue;
            out[id as ShortcutId] = {
                key: raw.key,
                ...(typeof raw.code === 'string' && raw.code !== '' && { code: raw.code }),
                ctrl: raw.ctrl === true,
                meta: raw.meta === true,
                alt: raw.alt === true,
                shift: raw.shift === true,
            };
        }
    } catch {
        /* Như chưa đổi. */
    }
    return out;
}

export const saveShortcutOverrides = (o: ShortcutOverrides, storage: Storage | null): SaveOutcome =>
    saveDoc(
        storage,
        SHORTCUTS_KEY,
        { version: 1, overrides: o },
        ({ overrides }) =>
            isRecord(overrides) &&
            Object.keys(overrides).length === Object.keys(loadShortcutOverrides(storage)).length,
    );
