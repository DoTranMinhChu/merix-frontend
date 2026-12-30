// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
    ALERT_FORM_KEY,
    claimEditorBuffer,
    clearEditorBuffer,
    EDITOR_BUFFER_KEY,
    SCAN_KEY,
    storeEditorBuffer,
    takeSetAsideText,
} from './editorBuffer';

const [ME, OTHER] = [7, 8];
const type = (text: string) => sessionStorage.setItem(EDITOR_BUFFER_KEY, text);
const shown = () => sessionStorage.getItem(EDITOR_BUFFER_KEY);
/** Mở một trang trong thẻ này; trả chữ mà trình soạn sẽ đọc được. */
const open = (userId: number | null) => (claimEditorBuffer(userId), shown());

beforeEach(() => sessionStorage.clear());
afterEach(() => vi.unstubAllGlobals());

it('belongs to the person whose page it was typed on', () => {
    open(ME);
    type('mine');
    expect(open(ME)).toBe('mine');
    expect(open(null)).toBeNull();
    expect(open(null)).toBeNull();
    expect(open(OTHER)).toBeNull();
    expect(open(null)).toBeNull();
    expect(open(ME)).toBe('mine');
    // Đã trả lại: không còn bản thứ hai.
    expect(takeSetAsideText(ME)).toBeNull();
});

it('text typed by a visitor goes to the next person who signs in, then stays theirs', () => {
    open(null);
    type('visitor');
    expect(open(null)).toBe('visitor');
    expect(open(ME)).toBe('visitor');
    expect(open(null)).toBeNull();
    expect(open(OTHER)).toBeNull();
});

it('the last scan goes when its person signs out or somebody else comes', () => {
    const scan = () => sessionStorage.getItem(SCAN_KEY);
    for (const leave of [clearEditorBuffer, () => open(OTHER), () => open(null)]) {
        open(ME);
        sessionStorage.setItem(SCAN_KEY, 'mine');
        open(ME);
        expect(scan()).toBe('mine');
        leave();
        expect(scan()).toBeNull();
    }
});

it('two people in turn each find their own text', () => {
    for (const [who, text] of [
        [ME, 'A'],
        [OTHER, 'B'],
    ] as const) {
        open(who);
        type(text);
    }
    expect([open(ME), open(OTHER), open(ME)]).toEqual(['A', 'B', 'A']);
});

it('text set aside is not lost when something else is typed in the meantime', () => {
    for (const text of ['first', 'second', 'second', 'third']) {
        open(ME);
        type(text);
        open(null);
        type('visitor');
    }
    // Chữ vừa gõ ở lại trình soạn; phần cất lấy ra được từng cái, mới nhất trước.
    expect(open(ME)).toBe('visitor');
    const rest = [1, 2, 3, 4].map(() => takeSetAsideText(ME));
    expect(rest).toEqual(['third', 'second', 'first', null]);
    expect(shown()).toBe('visitor');
});

it('what is left set aside comes back once the editor is empty', () => {
    open(ME);
    type('old');
    open(null);
    type('new');
    expect(open(ME)).toBe('new');
    sessionStorage.removeItem(EDITOR_BUFFER_KEY);
    expect(open(ME)).toBe('old');
});

it('a clean sign-out removes the text; written again while the page closes, it is still known', () => {
    open(ME);
    type('mine');
    clearEditorBuffer();
    expect(shown()).toBeNull();
    type('mine');
    expect(open(null)).toBeNull();
    expect(open(OTHER)).toBeNull();
});

it('a clean sign-out also removes what was set aside, and leaves the text of others', () => {
    open(OTHER);
    type('theirs');
    open(ME);
    type('mine, older');
    open(null);
    type('visitor');
    open(ME);
    clearEditorBuffer();
    expect(takeSetAsideText(ME)).toBeNull();
    expect(open(OTHER)).toBe('theirs');
});

it('the unfinished alert goes at a clean sign-out and when the tab changes hands', () => {
    const alert = () => sessionStorage.getItem(ALERT_FORM_KEY);
    const fill = () => sessionStorage.setItem(ALERT_FORM_KEY, 'formula');
    open(null);
    fill();
    // Khách điền rồi mới đăng nhập; tải lại trang cũng vẫn là người ấy.
    open(ME);
    open(ME);
    expect(alert()).toBe('formula');
    clearEditorBuffer();
    expect(alert()).toBeNull();
    for (const next of [null, OTHER]) {
        open(ME);
        fill();
        open(next);
        expect(alert()).toBeNull();
    }
});

it('text stored by a page belongs to the account of that page', () => {
    open(ME);
    expect(storeEditorBuffer(ME, 'one')).toBe(true);
    open(null);
    // Trang cũ của ME, về lại từ bộ nhớ của trình duyệt, ghi chữ của nó khi thẻ đã là của khách.
    expect(storeEditorBuffer(ME, 'two')).toBe(true);
    expect(open(null)).toBeNull();
    // Trang của khách thì ngược lại.
    open(ME);
    expect(storeEditorBuffer(null, 'visitor')).toBe(true);
    expect(open(null)).toBe('visitor');
    // Đang gõ thì phần cất không chen vào, và cũng không mất.
    expect([1, 2, 3].map(() => takeSetAsideText(ME))).toEqual(['two', 'one', null]);
});

it('an old page never overwrites the unsaved text of a visitor', () => {
    open(null);
    expect(storeEditorBuffer(null, 'visitor')).toBe(true);
    expect(storeEditorBuffer(ME, 'mine')).toBe(true);
    expect(storeEditorBuffer(ME, 'mine, longer')).toBe(true);
    expect(open(null)).toBe('visitor');
    expect(storeEditorBuffer(ME, 'mine, later')).toBe(true);
    // Như mọi chữ của khách: thuộc về người đăng nhập kế tiếp, khi trình soạn của họ trống.
    expect(open(OTHER)).toBe('visitor');
    expect(open(null)).toBeNull();
    expect(open(ME)).toBe('mine, later');
    expect([1, 2].map(() => takeSetAsideText(ME))).toEqual(['mine, longer', null]);
});

it('no room to set the text of a visitor aside: it stays, and the old page is told', () => {
    open(null);
    type('visitor');
    const real = sessionStorage;
    vi.stubGlobal('sessionStorage', {
        getItem: (k: string) => real.getItem(k),
        removeItem: (k: string) => real.removeItem(k),
        setItem: () => {
            throw new DOMException('full', 'QuotaExceededError');
        },
    });
    expect(storeEditorBuffer(ME, 'mine')).toBe(false);
    expect(open(null)).toBe('visitor');
});

it('no room to set it aside: it is gone rather than shown to someone else', () => {
    open(ME);
    type('mine');
    const real = sessionStorage;
    vi.stubGlobal('sessionStorage', {
        getItem: (k: string) => real.getItem(k),
        removeItem: (k: string) => real.removeItem(k),
        setItem: () => {
            throw new DOMException('full', 'QuotaExceededError');
        },
    });
    expect(open(null)).toBeNull();
    expect(storeEditorBuffer(null, 'visitor')).toBe(false);
});

it('a broken set-aside value counts as empty, and blocked storage does nothing', () => {
    for (const raw of ['{', '"text"', '[1]', 'null']) {
        sessionStorage.setItem(`${EDITOR_BUFFER_KEY}.kept.${ME}`, raw);
        expect(open(ME)).toBeNull();
    }
    vi.stubGlobal('sessionStorage', {
        getItem: () => {
            throw new DOMException('blocked', 'SecurityError');
        },
    });
    expect(() => claimEditorBuffer(ME)).not.toThrow();
    expect(() => clearEditorBuffer()).not.toThrow();
    expect(takeSetAsideText(ME)).toBeNull();
});
