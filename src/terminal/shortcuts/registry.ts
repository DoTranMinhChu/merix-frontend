/**
 * Một danh sách cho cả trình xử lý phím và hộp phím tắt. `match` là hàm vì phím chính khác nhau
 * giữa Windows (Ctrl) và Mac (Cmd).
 */
import type { TerminalKey } from '../i18n';

export type ShortcutGroup = 'chart' | 'drawing' | 'edit' | 'panel';

export type ShortcutId =
    | 'help'
    | 'commandPalette'
    | 'symbolSearch'
    | 'indicatorSearch'
    | 'sidebar'
    | 'undo'
    | 'redo'
    | 'copy'
    | 'paste'
    | 'bringToFront'
    | 'sendToBack'
    | 'magnet'
    | 'stay'
    | 'tool.trendline'
    | 'tool.horizontal'
    | 'tool.vertical'
    | 'tool.fib'
    | 'tool.rectangle'
    | 'tool.text'
    | 'timeframe1'
    | 'timeframe2'
    | 'timeframe3'
    | 'goToDate'
    | 'goToRealtime'
    | 'goToStart'
    | 'panLeft'
    | 'panRight'
    | 'zoomIn'
    | 'zoomOut'
    | 'resetViewport'
    | 'logScale'
    | 'percentScale'
    | 'replay'
    | 'copyImage'
    | 'exportCsv'
    | 'dataWindow';

export interface Shortcut {
    readonly id: ShortcutId;
    /** Cách viết trong hộp phím tắt. */
    readonly keys: string;
    /** Cách bấm thứ hai, hiện sau cách đầu (trừ trên Mac). */
    readonly alias?: string;
    readonly labelKey: TerminalKey;
    readonly group: ShortcutGroup;
    readonly match: (event: KeyboardEvent) => boolean;
}

/** Cmd trên Mac, Ctrl ở nơi khác. */
function primary(event: KeyboardEvent): boolean {
    return event.metaKey || event.ctrlKey;
}

/**
 * Theo ký tự; chỉ theo vị trí phím khi bố cục bàn phím không ra chữ Latinh ở đó (Cyrillic), nên
 * Ctrl+Z trên AZERTY vẫn là phím in chữ Z.
 */
function command(event: KeyboardEvent, letter: string, shift = false): boolean {
    if (!primary(event) || event.shiftKey !== shift || event.altKey) return false;
    const key = event.key.toLowerCase();
    if (/^[a-z]$/u.test(key)) return key === letter;
    return event.code === `Key${letter.toUpperCase()}`;
}

/**
 * Option trên Mac đổi ký tự (Option+L ra "¬") nên phải đọc cả vị trí phím. Vẫn nhận ký tự, cho bố
 * cục có chữ L ở chỗ khác.
 */
function alt(event: KeyboardEvent, key: string, shift = false): boolean {
    if (!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey !== shift) return false;
    const code = /^[a-z]$/u.test(key)
        ? `Key${key.toUpperCase()}`
        : /^[0-9]$/u.test(key)
          ? `Digit${key}`
          : key === '['
            ? 'BracketLeft'
            : 'BracketRight';
    return event.code === code || event.key.toLowerCase() === key;
}

const plain = (event: KeyboardEvent, key: string) =>
    !event.altKey && !primary(event) && !event.shiftKey && event.key === key;

const shifted = (event: KeyboardEvent, key: string) =>
    event.shiftKey && !event.altKey && !primary(event) && event.key === key;

/** Bàn phím Apple: Alt là ⌥, Ctrl là ⌘. */
export function isMac(): boolean {
    const nav = globalThis.navigator as
        (Navigator & { userAgentData?: { platform?: string } }) | undefined;
    const platform = nav?.userAgentData?.platform ?? nav?.platform ?? '';
    return /mac|iphone|ipad|ipod/iu.test(platform);
}

/** Ký hiệu trên Mac, chữ ở nơi khác. */
export function shortcutLabel(shortcut: Pick<Shortcut, 'keys' | 'alias'>, mac = isMac()): string {
    if (!mac)
        return shortcut.alias === undefined
            ? shortcut.keys
            : `${shortcut.keys} · ${shortcut.alias}`;
    return shortcut.keys
        .replace(/(Ctrl\/Cmd|Cmd) \+ /gu, '⌘')
        .replace(/Alt \+ /gu, '⌥')
        .replace(/Shift \+ /gu, '⇧');
}

const entry = (
    id: ShortcutId,
    keys: string,
    group: ShortcutGroup,
    labelKey: TerminalKey,
    match: Shortcut['match'],
): Shortcut => ({ id, keys, group, labelKey, match });

export const SHORTCUTS: readonly Shortcut[] = [
    entry(
        'help',
        '?',
        'panel',
        'shortcuts.help',
        // Phần lớn bố cục gõ `?` bằng Shift nên không loại Shift.
        (e) => !e.altKey && !primary(e) && (e.key === '?' || (e.shiftKey && e.code === 'Slash')),
    ),
    entry('commandPalette', 'Ctrl/Cmd + K', 'panel', 'shortcuts.commandPalette', (e) =>
        command(e, 'k'),
    ),
    entry('symbolSearch', 'Alt + K', 'panel', 'shortcuts.symbolSearch', (e) => alt(e, 'k')),
    entry('indicatorSearch', 'Alt + I', 'panel', 'shortcuts.indicatorSearch', (e) => alt(e, 'i')),
    entry('sidebar', 'Alt + B', 'panel', 'shortcuts.sidebar', (e) => alt(e, 'b')),

    entry('undo', 'Ctrl/Cmd + Z', 'edit', 'shortcuts.undo', (e) => command(e, 'z')),
    {
        ...entry(
            'redo',
            'Ctrl/Cmd + Shift + Z',
            'edit',
            'shortcuts.redo',
            // Ctrl+Y cũng là làm lại; Cmd+Y là lịch sử của trình duyệt trên Mac nên không nhận.
            (e) => command(e, 'z', true) || (!e.metaKey && command(e, 'y')),
        ),
        alias: 'Ctrl + Y',
    },
    entry(
        'copy',
        'Ctrl/Cmd + C',
        'edit',
        'shortcuts.copy',
        // Chữ đang bôi đen trên trang thì Ctrl+C chép chữ.
        (e) => command(e, 'c') && !globalThis.getSelection?.()?.toString(),
    ),
    entry('paste', 'Ctrl/Cmd + V', 'edit', 'shortcuts.paste', (e) => command(e, 'v')),

    entry('bringToFront', 'Alt + ]', 'drawing', 'shortcuts.bringToFront', (e) => alt(e, ']')),
    entry('sendToBack', 'Alt + [', 'drawing', 'shortcuts.sendToBack', (e) => alt(e, '[')),
    entry('magnet', 'Alt + M', 'drawing', 'shortcuts.magnet', (e) => alt(e, 'm')),
    entry('stay', 'Alt + S', 'drawing', 'shortcuts.stayInDrawingMode', (e) => alt(e, 's')),
    entry('tool.trendline', 'Alt + T', 'drawing', 'shortcuts.trendline', (e) => alt(e, 't')),
    entry('tool.horizontal', 'Alt + H', 'drawing', 'shortcuts.horizontal', (e) => alt(e, 'h')),
    entry('tool.vertical', 'Alt + V', 'drawing', 'shortcuts.vertical', (e) => alt(e, 'v')),
    entry('tool.fib', 'Alt + F', 'drawing', 'shortcuts.fib', (e) => alt(e, 'f')),
    entry('tool.rectangle', 'Alt + R', 'drawing', 'shortcuts.rectangle', (e) => alt(e, 'r')),
    entry('tool.text', 'Alt + W', 'drawing', 'shortcuts.text', (e) => alt(e, 'w')),

    entry('timeframe1', 'Alt + 1', 'chart', 'shortcuts.timeframe1', (e) => alt(e, '1')),
    entry('timeframe2', 'Alt + 2', 'chart', 'shortcuts.timeframe2', (e) => alt(e, '2')),
    entry('timeframe3', 'Alt + 3', 'chart', 'shortcuts.timeframe3', (e) => alt(e, '3')),
    entry('goToDate', 'Alt + G', 'chart', 'shortcuts.goToDate', (e) => alt(e, 'g')),
    entry('goToRealtime', 'End', 'chart', 'shortcuts.goToRealtime', (e) => plain(e, 'End')),
    entry('goToStart', 'Home', 'chart', 'shortcuts.goToStart', (e) => plain(e, 'Home')),
    // Kèm Shift vì phím mũi tên đơn thuộc về phần tử đang có tiêu điểm.
    entry('panLeft', 'Shift + ←', 'chart', 'shortcuts.panLeft', (e) => shifted(e, 'ArrowLeft')),
    entry('panRight', 'Shift + →', 'chart', 'shortcuts.panRight', (e) => shifted(e, 'ArrowRight')),
    entry('zoomIn', 'Shift + ↑', 'chart', 'shortcuts.zoomIn', (e) => shifted(e, 'ArrowUp')),
    entry('zoomOut', 'Shift + ↓', 'chart', 'shortcuts.zoomOut', (e) => shifted(e, 'ArrowDown')),
    entry('resetViewport', 'Alt + 0', 'chart', 'shortcuts.resetViewport', (e) => alt(e, '0')),
    entry('logScale', 'Alt + L', 'chart', 'shortcuts.logScale', (e) => alt(e, 'l')),
    entry('percentScale', 'Alt + P', 'chart', 'shortcuts.percentScale', (e) => alt(e, 'p')),
    entry('replay', 'Alt + Shift + R', 'chart', 'shortcuts.replay', (e) => alt(e, 'r', true)),
    entry('copyImage', 'Alt + C', 'chart', 'toolbar.copyImage', (e) => alt(e, 'c')),
    entry('exportCsv', 'Alt + X', 'chart', 'toolbar.exportCsv', (e) => alt(e, 'x')),
    entry('dataWindow', 'Alt + D', 'chart', 'shortcuts.dataWindow', (e) => alt(e, 'd')),
];

/** Phím rơi vào ô nhập chữ. */
export function inField(target: EventTarget | null): boolean {
    return (
        typeof HTMLElement !== 'undefined' &&
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
    );
}

/** Trong ô nhập chữ, phím (kể cả Ctrl+Z, Alt+chữ) là của ô: chỉ bảng lệnh đi qua. */
export function shortcutFor(
    event: KeyboardEvent,
    resolve: (shortcut: Shortcut, event: KeyboardEvent) => boolean = (s, e) => s.match(e),
): Shortcut | null {
    // Ai đó đã nhận, hay bộ gõ (Telex, VNI) đang ghép chữ.
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return null;
    const typing = inField(event.target);
    if (typing && !primary(event) && !event.altKey) return null;
    const found = SHORTCUTS.find((s) => resolve(s, event)) ?? null;
    return typing && found?.id !== 'commandPalette' ? null : found;
}
