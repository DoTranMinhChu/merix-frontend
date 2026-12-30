// @vitest-environment happy-dom
import { createRoot } from 'solid-js';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SCAN_KEY } from '../../../account/editorBuffer';

/** Một lần mở trang: mã được nạp lại, chỉ kho của thẻ còn. */
async function visit(userId: number | null) {
    document.documentElement.dataset['account'] = userId === null ? '' : String(userId);
    vi.resetModules();
    const { createKept, createLasting } = await import('./kept');
    return createRoot(() => {
        const [found, setFound] = createLasting<string[] | null>('found', null);
        const [tested, setTested] = createKept('tester.tested', '');
        return { found, setFound, tested, setTested };
    });
}
/** Trang của lần trước trong cùng tệp cũng còn nghe: bỏ nó đi như trình duyệt làm. */
const heard: EventListener[] = [];
const leave = () => window.dispatchEvent(new Event('pagehide'));

beforeEach(() => {
    sessionStorage.clear();
    const listen = globalThis.addEventListener.bind(globalThis);
    vi.spyOn(globalThis, 'addEventListener').mockImplementation(((
        type: string,
        run: EventListener,
    ) => {
        for (const old of heard.splice(0)) globalThis.removeEventListener(type, old);
        if (type === 'pagehide') heard.push(run);
        listen(type, run);
    }) as typeof addEventListener);
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    delete document.documentElement.dataset['account'];
});

it('comes back after leaving the page, for the same person only', async () => {
    const first = await visit(1);
    first.setFound(['FPT']);
    first.setTested('a test');
    leave();
    const again = await visit(1);
    expect(again.found()).toEqual(['FPT']);
    // Phần chỉ nhớ trong trang thì không theo ra ngoài.
    expect(again.tested()).toBe('');
    expect((await visit(null)).found()).toBeNull();
    expect((await visit(2)).found()).toBeNull();
});

it.each(['{', '{"owner":1}', '7'])('an unreadable store is an empty one: %s', async (raw) => {
    sessionStorage.setItem(SCAN_KEY, raw);
    expect((await visit(1)).found()).toBeNull();
});

it('what another release or another language left is not read', async () => {
    (await visit(1)).setFound(['FPT']);
    leave();
    const stored = sessionStorage.getItem(SCAN_KEY)!;
    document.documentElement.lang = 'en';
    expect((await visit(1)).found()).toBeNull();
    document.documentElement.lang = '';
    expect((await visit(1)).found()).toEqual(['FPT']);
    sessionStorage.setItem(SCAN_KEY, stored.replace('"stamp":"1 ', '"stamp":"0 '));
    expect((await visit(1)).found()).toBeNull();
});

it('a full or blocked store loses the result and nothing else', async () => {
    const { setFound, found } = await visit(1);
    setFound(['FPT']);
    leave();
    setFound(['VCB']);
    const store = sessionStorage;
    const no = () => {
        throw new DOMException('no', 'QuotaExceededError');
    };
    vi.stubGlobal('sessionStorage', {
        removeItem: (key: string) => store.removeItem(key),
        setItem: no,
    });
    expect(leave).not.toThrow();
    // Không để lại kết quả của lượt trước.
    expect(store.getItem(SCAN_KEY)).toBeNull();
    expect(found()).toEqual(['VCB']);
    vi.stubGlobal('sessionStorage', { getItem: no });
    expect((await visit(1)).found()).toBeNull();
});
