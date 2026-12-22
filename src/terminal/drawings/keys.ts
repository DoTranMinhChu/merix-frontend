/**
 * Dựa trên broker_intelligence `frontend/src/shortcuts/registry.ts` (`750b1eb`); đã sửa: chỉ lấy tổ
 * hợp phím của phần vẽ, viết thành một hàm thuần trả lệnh. Delete, Backspace, Enter và Esc không có
 * ở đây: engine tự xử lý khi biểu đồ có focus, terminal không xử lý lần hai.
 */
import type { DrawingKind } from '@merix/chart';

export type DrawingCommand =
    | 'undo'
    | 'redo'
    | 'copy'
    | 'paste'
    | 'bringToFront'
    | 'sendToBack'
    | 'toggleMagnet'
    | 'toggleStay'
    | { tool: DrawingKind };

/** The platform's own modifier: Cmd on a Mac, Ctrl everywhere else. */
function primary(event: KeyboardEvent): boolean {
    return event.metaKey || event.ctrlKey;
}

/**
 * The physical key a character sits on, as `KeyboardEvent.code` names it on
 * a US layout: "l" is `KeyL`, "0" is `Digit0`, "]" is `BracketRight`.
 */
function codeFor(key: string): string | null {
    if (/^[a-z]$/u.test(key)) return `Key${key.toUpperCase()}`;
    return ({ '[': 'BracketLeft', ']': 'BracketRight' } as Record<string, string>)[key] ?? null;
}

/**
 * Alt (Option) with a key, read by the key's position as well as its
 * character.
 *
 * On a Mac, Option changes the character: Option+L types "¬" and Option+0
 * "º", so a match on `event.key` never fired on macOS or an iPad keyboard
 * (K-44). The code still says which key it was. The character is accepted
 * too, so a layout whose L is elsewhere still reaches Alt+L by its letter.
 */
function alt(event: KeyboardEvent, key: string): boolean {
    if (!event.altKey || event.ctrlKey || event.metaKey) return false;
    const code = codeFor(key);
    return (code !== null && event.code === code) || event.key.toLowerCase() === key;
}

/** Ô nhập chữ giữ phím của nó: tìm mã, đổi tên, sửa chữ của hình. */
function inField(target: EventTarget | null): boolean {
    return (
        target instanceof HTMLElement &&
        (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
    );
}

const TOOL_KEYS: readonly (readonly [string, DrawingKind])[] = [
    ['t', 'trendline'],
    ['h', 'horizontal'],
    ['v', 'vertical'],
    ['f', 'fib'],
    ['r', 'rectangle'],
    ['w', 'text'],
];

/** Phím đã có chỗ nhận: ô nhập chữ, bộ gõ (Telex, VNI) đang ghép chữ (như guard của BI), hay ai đó đã chặn. */
function taken(e: KeyboardEvent): boolean {
    return e.defaultPrevented || inField(e.target) || e.isComposing || e.keyCode === 229;
}

/** Alt+I mở trình duyệt chỉ báo, cùng luật bỏ qua với `drawingCommandFor`. */
export function isIndicatorShortcut(e: KeyboardEvent): boolean {
    return !taken(e) && alt(e, 'i');
}

export function drawingCommandFor(e: KeyboardEvent): DrawingCommand | null {
    if (taken(e)) return null;
    const key = e.key.toLowerCase();
    if (primary(e)) {
        if (!e.shiftKey && key === 'z') return 'undo';
        if (e.shiftKey && key === 'z') return 'redo';
        // Ctrl+Y as well: it is redo in every Windows program, and a desk on
        // Windows presses it first (K-45). Cmd+Y is history in a Mac browser,
        // so only Ctrl takes it.
        const y = key === 'y' || e.code === 'KeyY';
        if (e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && y) return 'redo';
        // Chữ đang bôi đen trên trang thì Ctrl+C chép chữ.
        if (!e.shiftKey && key === 'c') return getSelection()?.toString() ? null : 'copy';
        if (!e.shiftKey && key === 'v') return 'paste';
        return null;
    }
    if (alt(e, ']')) return 'bringToFront';
    if (alt(e, '[')) return 'sendToBack';
    if (alt(e, 'm')) return 'toggleMagnet';
    if (alt(e, 's')) return 'toggleStay';
    for (const [k, tool] of TOOL_KEYS) if (alt(e, k)) return { tool };
    return null;
}
