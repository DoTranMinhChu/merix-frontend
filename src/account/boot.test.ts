// @vitest-environment happy-dom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { SYNC_EVENT, SYNC_META_KEY } from './announce';
import { EDITOR_BUFFER_KEY } from './editorBuffer';
import { KEPT_MAX_AGE_MS, keptKeyOf } from './keptAge';
import type { SyncEvent } from './sync';

/** `loads` đếm số lần phần đồng bộ được nạp trong một ca. */
const fake = vi.hoisted(() => ({
    loads: 0,
    fail: false,
    start: vi.fn(async (_id: number, _deps: { pageConsumed: () => boolean }) => {}),
    cleanupSignedOut: vi.fn(),
}));
/** Gọi trước mỗi ca: `resetModules` giữ lại bản giả đã nạp, nên `vi.mock` chỉ đếm được lần đầu của cả file. */
const mockSync = () =>
    vi.doMock('./sync', () => {
        fake.loads += 1;
        if (fake.fail) throw new Error('chunk failed');
        const { start, cleanupSignedOut } = fake;
        return { start, cleanupSignedOut };
    });

const root = document.documentElement;
const listeners: [EventTarget, string, EventListenerOrEventListenerObject][] = [];
/** Tải lại luôn là một GET: `reload()` gửi lại form nếu trang là câu trả lời của một POST. */
const replace = vi.fn();
const reload = vi.fn();
const events: SyncEvent[] = [];
const collect = (e: Event) => events.push((e as CustomEvent<SyncEvent>).detail);

async function load(account?: string, meta?: string): Promise<typeof import('./boot')> {
    if (account) root.dataset.account = account;
    if (meta) localStorage.setItem(SYNC_META_KEY, meta);
    return import('./boot');
}
const never = () => new Promise<never>(() => {});
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
/** Cho mọi thứ chờ một `import()`: máy bận thì có lúc nó lâu hơn hạn 3 giây của `test-setup.ts`. */
const eventually = (check: () => void) => vi.waitFor(check, { timeout: 5000 });
const say = (detail: SyncEvent) => window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail }));
const mark = (userId: number, lastSyncAt: string | null = null) =>
    JSON.stringify({ version: 1, userId, docs: {}, lists: {}, lastSyncAt });
/** Như trình duyệt báo khi một thẻ khác ghi. */
const elsewhere = (oldValue: string | null, newValue: string | null) =>
    window.dispatchEvent(new StorageEvent('storage', { key: SYNC_META_KEY, oldValue, newValue }));
const terminal = () => (document.body.innerHTML = '<div id="terminal-root"></div>');
const alert = () => document.querySelector<HTMLElement>('[role="alert"]');
let hidden = false;
const setHidden = (now: boolean) => {
    hidden = now;
    document.dispatchEvent(new Event('visibilitychange'));
};
const { setItem } = Storage.prototype;
/** `localStorage` ở đây là bản giả, còn thứ trang bị chặn là hàm ghi chung của trình duyệt. */
const write = (to = localStorage) => Storage.prototype.setItem.call(to, 'merix.workspace', '{}');
// happy-dom gắn hàm vào từng kho ở lần đọc đầu: đọc trước để `sessionStorage` giữ hàm thật.
void sessionStorage.setItem;

vi.setConfig({ testTimeout: 20_000, hookTimeout: 20_000 });

// Lần nạp đầu phải biên dịch cả chuỗi import, máy bận thì lâu hơn hạn chờ của một ca.
beforeAll(async () => {
    // `prompts` kéo theo `boot`: bản này không được để lại bộ nghe.
    for (const target of [document, window])
        vi.spyOn(target as EventTarget, 'addEventListener').mockImplementation(() => {});
    await import('./prompts');
    vi.restoreAllMocks();
});
beforeEach(() => {
    vi.resetModules();
    mockSync();
    vi.clearAllMocks();
    fake.loads = 0;
    fake.fail = false;
    fake.start.mockImplementation(async () => {});
    fake.cleanupSignedOut.mockImplementation(() => {});
    delete root.dataset.account;
    root.lang = 'vi';
    document.body.innerHTML = '';
    document.body.removeAttribute('style');
    history.replaceState(null, '', '/');
    hidden = false;
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
        removeItem: (k: string) => void data.delete(k),
        key: (i: number) => [...data.keys()][i] ?? null,
        get length() {
            return data.size;
        },
    });
    Storage.prototype.setItem = () => {};
    sessionStorage.clear();
    // `boot.ts` gắn bộ nghe khi nạp: gỡ sau mỗi ca.
    for (const target of [document, window]) {
        const add = target.addEventListener.bind(target);
        vi.spyOn(target as EventTarget, 'addEventListener').mockImplementation((name, fn) => {
            listeners.push([target, name, fn!]);
            add(name, fn!);
        });
    }
    vi.spyOn(location, 'reload').mockImplementation(reload);
    vi.spyOn(location, 'replace').mockImplementation(replace);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    events.length = 0;
    window.addEventListener(SYNC_EVENT, collect);
});
afterEach(() => {
    vi.useRealTimers();
    for (const [target, name, fn] of listeners.splice(0)) target.removeEventListener(name, fn);
    Storage.prototype.setItem = setItem;
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

describe('accountReady', () => {
    it('signed out without meta never loads the sync chunk', async () => {
        const boot = await load();
        expect(boot.signedInUserId()).toBeNull();
        await boot.accountReady();
        await boot.waitForAccount(800);
        expect(fake.loads).toBe(0);
    });

    it('signed out without meta still drops kept work that is too old, and only that', async () => {
        const kept = (age: number) =>
            JSON.stringify({ version: 1, savedAt: new Date(Date.now() - age).toISOString() });
        localStorage.setItem(keptKeyOf(7), kept(KEPT_MAX_AGE_MS + 1000));
        localStorage.setItem(keptKeyOf(8), kept(1000));
        await (await load()).accountReady();
        expect(localStorage.getItem(keptKeyOf(7))).toBeNull();
        expect(localStorage.getItem(keptKeyOf(8))).not.toBeNull();
        expect(fake.loads).toBe(0);
    });

    it('signed out with meta left behind cleans up', async () => {
        const boot = await load(undefined, mark(7));
        await boot.accountReady();
        expect(fake.cleanupSignedOut).toHaveBeenCalledOnce();
        expect(fake.start).not.toHaveBeenCalled();
    });

    // Người mở trang này sắp đăng nhập: dọn trước thì thẻ kia của chính họ dừng đồng bộ.
    it.each(['/account/sign-in', '/en/account/sign-up', '/account'])(
        '%s signed out leaves the clean-up to the next page',
        async (path) => {
            history.replaceState(null, '', path);
            await (await load(undefined, mark(7))).accountReady();
            expect(fake.loads).toBe(0);
            expect(localStorage.getItem(SYNC_META_KEY)).toBe(mark(7));
        },
    );

    it('signed in starts sync once per page', async () => {
        const boot = await load('7');
        expect(boot.signedInUserId()).toBe(7);
        await Promise.all([boot.accountReady(), boot.waitForAccount(800), boot.accountReady()]);
        expect(fake.start).toHaveBeenCalledOnce();
        expect(fake.start).toHaveBeenCalledWith(7, { pageConsumed: boot.pageConsumed });
    });

    it('never rejects: chunk not loaded, sync failing, storage blocked', async () => {
        fake.fail = true;
        await expect((await load('7')).accountReady()).resolves.toBeUndefined();

        vi.resetModules();
        fake.fail = false;
        fake.start.mockRejectedValueOnce(new Error('x'));
        await expect((await load('7')).accountReady()).resolves.toBeUndefined();

        vi.resetModules();
        delete root.dataset.account;
        const blocked = () => {
            throw new DOMException('blocked', 'SecurityError');
        };
        vi.stubGlobal('localStorage', { getItem: blocked });
        await expect((await load()).accountReady()).resolves.toBeUndefined();
    });
});

describe('clean-up on a signed-out chart', () => {
    const wipe = () =>
        fake.cleanupSignedOut.mockImplementation(() => localStorage.removeItem(SYNC_META_KEY));

    it('reloads when the terminal had already read the last person’s layout', async () => {
        terminal();
        wipe();
        const boot = await load(undefined, mark(7));
        const waited = boot.waitForAccount(800);
        // Terminal gắn khi hết giờ chờ, còn chunk đồng bộ tới sau đó.
        boot.takeEarlyEvents();
        await waited;
        await boot.accountReady();
        expect(replace).toHaveBeenCalledOnce();
        // Trang đang rời đi không được ghi bố cục cũ trở lại.
        expect(write).toThrow(DOMException);
    });

    it.each(['in time', 'nothing removed', 'no terminal'])('%s: no reload', async (what) => {
        if (what !== 'no terminal') terminal();
        if (what !== 'nothing removed') wipe();
        const boot = await load(undefined, mark(7));
        if (what === 'in time') await boot.waitForAccount(800);
        await boot.accountReady();
        expect(fake.cleanupSignedOut).toHaveBeenCalledOnce();
        expect(replace).not.toHaveBeenCalled();
    });
});

describe('a chart opened over what another person left on this computer', () => {
    const order: string[] = [];
    beforeEach(() => {
        order.length = 0;
        fake.cleanupSignedOut.mockImplementation(() => {
            order.push('clean');
            localStorage.removeItem(SYNC_META_KEY);
        });
        fake.start.mockImplementation(async () => void order.push('start'));
    });

    it('is cleaned before the first pull, so the chart never shows it', async () => {
        terminal();
        await (await load('8', mark(7))).waitForAccount(800);
        expect(order).toEqual(['clean', 'start']);
        expect(replace).not.toHaveBeenCalled();
    });

    it('is loaded again when the chart had already read it', async () => {
        terminal();
        const boot = await load('8', mark(7));
        const waited = boot.waitForAccount(800);
        boot.takeEarlyEvents();
        await waited;
        expect(order).toEqual(['clean']);
        expect(replace).toHaveBeenCalledOnce();
        expect(write).toThrow(DOMException);
    });

    it.each([
        ['their own data', true, mark(8)],
        ['a new browser', true, undefined],
        ['a page without a chart', false, mark(7)],
    ])('%s: only starts', async (_name, chart, meta) => {
        if (chart) terminal();
        await (await load('8', meta)).waitForAccount(800);
        expect(order).toEqual(['start']);
    });
});

describe('a signed-out copy of the page from the browser cache, reached by Back after sign-in', () => {
    const arrive = (type: string) =>
        vi
            .spyOn(performance, 'getEntriesByType')
            .mockReturnValue([{ type } as unknown as PerformanceEntry]);

    it('asks the server again instead of cleaning up the account’s data', async () => {
        arrive('back_forward');
        const boot = await load(undefined, mark(7));
        await boot.accountReady();
        expect(replace).toHaveBeenCalledOnce();
        expect(fake.loads).toBe(0);
        expect(write).toThrow(DOMException);
    });

    it.each<[string, string | undefined, string | undefined]>([
        ['navigate', undefined, mark(7)],
        ['back_forward', undefined, undefined],
        ['back_forward', '7', mark(7)],
    ])('%s, signed in as %s, mark %s: carries on', async (type, account, meta) => {
        arrive(type);
        await (await load(account, meta)).accountReady();
        expect(replace).not.toHaveBeenCalled();
    });
});

describe('a page whose server could not ask who is signed in', () => {
    beforeEach(() => void (root.dataset.session = 'unknown'));
    afterEach(() => void delete root.dataset.session);

    it.each(['navigate', 'back_forward'])('%s: leaves the device alone', async (type) => {
        vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
            { type } as unknown as PerformanceEntry,
        ]);
        terminal();
        localStorage.setItem(keptKeyOf(8), JSON.stringify({ version: 1, savedAt: '2020-01-01' }));
        const boot = await load(undefined, mark(7));
        await boot.waitForAccount(800);
        boot.takeEarlyEvents();
        await boot.accountReady();
        expect(fake.loads).toBe(0);
        expect(localStorage.getItem(SYNC_META_KEY)).toBe(mark(7));
        expect(localStorage.getItem(keptKeyOf(8))).not.toBeNull();
        expect(replace).not.toHaveBeenCalled();
        expect(write).not.toThrow();
    });

    it('another tab of the same person syncing says nothing and the chart still saves', async () => {
        terminal();
        const boot = await load(undefined, mark(7, 'a'));
        elsewhere(mark(7, 'a'), mark(7, 'b'));
        expect(events).toEqual([]);
        expect(boot.leftBehind()).toBe(false);
        expect(write).not.toThrow();
    });

    it.each([mark(8), null])('but %s there is a real change', async (now) => {
        terminal();
        const boot = await load(undefined, mark(7));
        elsewhere(mark(7), now);
        expect(boot.leftBehind()).toBe(true);
        expect(write).toThrow(DOMException);
    });
});

describe('text the editor has not saved yet', () => {
    const buffer = () => sessionStorage.getItem(EDITOR_BUFFER_KEY);
    /** Trang của tài khoản 7 đã mở trong thẻ này, và người đó đang gõ dở. */
    const typed = async () => {
        await (await load('7')).accountReady();
        sessionStorage.setItem(EDITOR_BUFFER_KEY, 'typing');
        delete root.dataset.account;
        vi.resetModules();
    };

    it.each<[string, string | undefined, string | undefined]>([
        ['a visitor, after a sign-out in another tab', undefined, undefined],
        ['a visitor, after the session expired', undefined, mark(7)],
        ['the next account', '8', undefined],
        ['the next account, on a chart over what the last person left', '8', mark(7)],
    ])('%s does not see it, not even while sync is loading', async (_who, account, meta) => {
        await typed();
        terminal();
        fake.start.mockImplementation(never);
        const boot = await load(account, meta);
        // Terminal có thể đọc kho ngay khi hết giờ chờ: phải xong trước mọi lần chờ.
        const ready = boot.accountReady();
        expect(buffer()).toBeNull();
        // Phần đang nạp phải xong ở đây, kẻo nó chạy vào ca sau. `typed` đã gọi `start` một lần.
        if (account) await eventually(() => expect(fake.start).toHaveBeenCalledTimes(2));
        else await ready;
    });

    it('its owner still sees it', async () => {
        await typed();
        const ready = (await load('7')).accountReady();
        expect(buffer()).toBe('typing');
        await ready;
    });

    it('comes back to its owner after a chart that was cleaned and loaded again for someone else', async () => {
        fake.cleanupSignedOut.mockImplementation(() => localStorage.removeItem(SYNC_META_KEY));
        await typed();
        terminal();
        for (const meta of [mark(7), undefined]) {
            const boot = await load('8', meta);
            boot.takeEarlyEvents();
            await boot.accountReady();
            expect(buffer()).toBeNull();
            vi.resetModules();
        }
        expect(replace).toHaveBeenCalledOnce();
        const ready = (await load('7')).accountReady();
        expect(buffer()).toBe('typing');
        await ready;
    });

    describe('on a page whose server could not ask who is signed in', () => {
        const unknown = async (meta?: string) => {
            await typed();
            root.dataset.session = 'unknown';
            await (await load(undefined, meta)).accountReady();
            delete root.dataset.session;
            vi.resetModules();
        };

        it('is left alone', async () => {
            await unknown(mark(7));
            expect(buffer()).toBe('typing');
            const ready = (await load('8')).accountReady();
            expect(buffer()).toBeNull();
            await ready;
        });

        it.each([mark(8), undefined])(
            'is put away when nothing says that its owner is here, mark %s',
            async (meta) => {
                await unknown(meta);
                expect(buffer()).toBeNull();
                const ready = (await load('7')).accountReady();
                expect(buffer()).toBe('typing');
                await ready;
            },
        );

        it.each([null, '8'])(
            'typed there, it belongs to the owner of the data on this device; the tab was of %s',
            async (before) => {
                if (before) await (await load(before)).accountReady();
                delete root.dataset.account;
                vi.resetModules();
                root.dataset.session = 'unknown';
                const page = await load(undefined, mark(7));
                await page.accountReady();
                const { storeEditorBuffer } = await import('./editorBuffer');
                expect(storeEditorBuffer(page.signedInUserId(), 'typed')).toBe(true);
                delete root.dataset.session;
                // Người đó đăng xuất ở một thẻ khác.
                localStorage.removeItem(SYNC_META_KEY);
                expect(storeEditorBuffer(page.signedInUserId(), 'typed more')).toBe(true);
                for (const [account, text] of [
                    [undefined, null],
                    ['8', null],
                    ['7', 'typed more'],
                ] as const) {
                    vi.resetModules();
                    delete root.dataset.account;
                    const ready = (await load(account)).accountReady();
                    expect(buffer()).toBe(text);
                    await ready;
                }
            },
        );
    });
});

describe('waitForAccount', () => {
    it('resolves at the cap; the page is read only when the terminal mounts', async () => {
        const boot = await load('7');
        vi.useFakeTimers();
        fake.start.mockImplementation(never);
        const done = vi.fn();
        void boot.waitForAccount(800).then(done);
        await vi.advanceTimersByTimeAsync(799);
        expect(done).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(done).toHaveBeenCalledOnce();
        // Catalog tiếng Anh còn đang tải: bản kéo về lúc này vẫn hiện được ngay.
        await vi.advanceTimersByTimeAsync(5000);
        expect(boot.pageConsumed()).toBe(false);
        boot.takeEarlyEvents();
        expect(boot.pageConsumed()).toBe(true);
        vi.useRealTimers();
        await eventually(() => expect(fake.start).toHaveBeenCalledOnce());
    });

    it('pageConsumed is false from the call on, and true on a page that never waits', async () => {
        const boot = await load('7');
        expect(boot.pageConsumed()).toBe(true);
        const waiting = boot.waitForAccount(800);
        // Ngay lúc gọi, không đợi lượt kế.
        expect(boot.pageConsumed()).toBe(false);
        await waiting;
    });

    it('keeps the events of the first pull until the terminal takes them', async () => {
        terminal();
        const boot = await load('7');
        const conflict: SyncEvent = { type: 'conflict', keys: ['merix.watchlists'] };
        fake.start.mockImplementation(async () => void say(conflict));
        await boot.waitForAccount(800);
        expect(boot.takeEarlyEvents()).toEqual([conflict]);
        say(conflict);
        expect(boot.takeEarlyEvents()).toEqual([]);
    });
});

describe('what a page without a chart cannot show', () => {
    const conflict: SyncEvent = { type: 'conflict', keys: ['merix.watchlists'] };
    const tooLarge: SyncEvent = { type: 'tooLarge', key: 'merix.workspace' };
    const refused: SyncEvent = { type: 'rejected', key: 'merix.shortcuts', code: 'X' };
    /** Ngay lúc đăng nhập, thường là ở `/account`: việc của khách đã được cất cho người trước. */
    const dropped: SyncEvent = { type: 'dropped', keys: ['merix.workspace', 'merix.watchlists'] };
    /** Trang trước đã đi: bộ nghe của nó cũng vậy. */
    const nextPage = async (account?: string) => {
        for (const [target, name, fn] of listeners.splice(0)) target.removeEventListener(name, fn);
        vi.resetModules();
        delete root.dataset.account;
        return load(account);
    };

    it('waits for the next chart page of the same person, once', async () => {
        await load('7');
        const synced: SyncEvent = { type: 'synced' };
        for (const event of [dropped, conflict, synced, tooLarge, conflict, refused]) say(event);
        const chart = await nextPage('7');
        expect(chart.takeEarlyEvents()).toEqual([dropped, conflict, tooLarge, refused]);
        expect((await nextPage('7')).takeEarlyEvents()).toEqual([]);
    });

    it.each(['8', undefined])('is gone once a chart page is read as %s', async (reader) => {
        await load('7');
        say(conflict);
        expect((await nextPage(reader)).takeEarlyEvents()).toEqual([]);
        expect((await nextPage('7')).takeEarlyEvents()).toEqual([]);
    });

    it('waits on while the server cannot say who is signed in', async () => {
        await load('7');
        say(conflict);
        root.dataset.session = 'unknown';
        expect((await nextPage()).takeEarlyEvents()).toEqual([]);
        delete root.dataset.session;
        expect((await nextPage('7')).takeEarlyEvents()).toEqual([conflict]);
    });

    it('does not pass from one person to the next', async () => {
        await load('7');
        say(conflict);
        await nextPage('8');
        say(tooLarge);
        expect((await nextPage('8')).takeEarlyEvents()).toEqual([tooLarge]);
    });

    it('keeps the last ten, and survives a broken value', async () => {
        await load('7');
        for (let i = 0; i < 15; i += 1) say({ type: 'tooLarge', key: `merix.drawings.A${i}` });
        const kept = (await nextPage('7')).takeEarlyEvents();
        expect(kept).toHaveLength(10);
        expect(kept[9]).toEqual({ type: 'tooLarge', key: 'merix.drawings.A14' });

        for (const raw of ['{', '7', '{"owner":7}', '{"owner":7,"events":5}']) {
            sessionStorage.setItem('merix.syncNews', raw);
            expect((await nextPage('7')).takeEarlyEvents()).toEqual([]);
        }
    });

    it('the chart page shows them itself, so nothing is kept', async () => {
        terminal();
        await load('7');
        say(conflict);
        expect((await nextPage('7')).takeEarlyEvents()).toEqual([]);
    });
});

describe('a tab left behind by another tab', () => {
    const CHANGED: SyncEvent = { type: 'accountChanged' };
    const LEFT: [string, string | undefined, string | null, string | null][] = [
        ['signed out here, signed in there', undefined, null, mark(7)],
        ['signed in there again over kept work', undefined, mark(7, 'a'), mark(7, 'b')],
        ['another person there', '7', mark(7), mark(8)],
        ['signed out there', '7', mark(7), null],
    ];

    it.each(['/', '/asset/FPT', '/en'])('%s reloads by itself, but only unseen', async (path) => {
        history.replaceState(null, '', path);
        await load();
        elsewhere(null, mark(7));
        await eventually(() => expect(alert()).not.toBeNull());
        expect(replace).not.toHaveBeenCalled();
        setHidden(true);
        expect(replace).toHaveBeenCalledOnce();

        // Đang ẩn sẵn thì tải lại ngay, khỏi mời.
        vi.resetModules();
        document.body.innerHTML = '';
        replace.mockClear();
        for (const [target, name, fn] of listeners.splice(0)) target.removeEventListener(name, fn);
        await load();
        elsewhere(null, mark(7));
        expect(replace).toHaveBeenCalledOnce();
        await settle();
        expect(alert()).toBeNull();
    });

    it.each(['/account', '/admin/users', '/en/account/sign-in'])(
        '%s may hold a half-filled form: hidden or not, it only offers',
        async (path) => {
            history.replaceState(null, '', path);
            await load();
            hidden = true;
            elsewhere(null, mark(7));
            await eventually(() => expect(alert()).not.toBeNull());
            setHidden(true);
            expect(replace).not.toHaveBeenCalled();
        },
    );

    it.each(LEFT)('%s: offers a reload', async (_name, account, before, after) => {
        history.replaceState(null, '', '/account');
        const boot = await load(account);
        expect(boot.leftBehind()).toBe(false);
        elsewhere(before, after);
        expect(boot.leftBehind()).toBe(true);
        expect(events).toEqual([CHANGED]);
        await eventually(() =>
            expect(alert()?.querySelector('button')?.textContent).toBe('Tải lại'),
        );
        // Hộp nổi ở đáy: cuối trang phải cuộn lên trên được nó.
        expect(document.body.style.paddingBottom).not.toBe('');
        // Báo lại thì không chồng thêm, và trang có form thì không bao giờ tự tải lại.
        elsewhere(before, after);
        setHidden(true);
        await settle();
        expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
        expect(replace).not.toHaveBeenCalled();
        alert()!.querySelector('button')!.click();
        expect(replace.mock.calls).toEqual([[location.pathname + location.search]]);
        expect(reload).not.toHaveBeenCalled();
    });

    it.each([
        ['same person syncing', '7', mark(7, 'a'), mark(7, 'b')],
        ['first sync of the same person', '7', null, mark(7)],
        ['signed-out tab marking kept work', undefined, mark(7, 'a'), mark(7, 'a')],
        ['signed-out tab cleaning up', undefined, mark(7), null],
        ['unreadable', undefined, null, '{'],
    ])('%s: says nothing', async (_name, account, before, after) => {
        const boot = await load(account);
        elsewhere(before, after);
        expect(events).toEqual([]);
        expect(boot.leftBehind()).toBe(false);
    });

    it.each(LEFT)('%s: a hidden chart reloads at once', async (_name, account, before, after) => {
        terminal();
        await load(account);
        hidden = true;
        elsewhere(before, after);
        expect(replace).toHaveBeenCalledOnce();
    });

    it('a visible chart keeps its own notice and reloads when it is hidden', async () => {
        terminal();
        await load();
        elsewhere(null, mark(7));
        expect(events).toEqual([CHANGED]);
        await settle();
        expect(alert()).toBeNull();
        setHidden(false);
        expect(replace).not.toHaveBeenCalled();
        setHidden(true);
        expect(replace).toHaveBeenCalledOnce();
    });

    it('the same for a change the engine finds', async () => {
        terminal();
        const boot = await load('7');
        say(CHANGED);
        expect(boot.leftBehind()).toBe(true);
        setHidden(true);
        expect(replace).toHaveBeenCalledOnce();
    });

    it('the old chart can no longer write into storage that is now someone’s account', async () => {
        terminal();
        await load();
        expect(write).not.toThrow();
        elsewhere(null, mark(7));
        // Ném như khi kho đầy: mọi chỗ ghi đều đã xử lý lỗi đó.
        expect(write).toThrow(DOMException);
    });

    it('sessionStorage still works then: it is this tab’s own and outlives the reload', async () => {
        terminal();
        const original = vi.fn();
        Storage.prototype.setItem = original;
        await load();
        elsewhere(null, mark(7));
        // Báo lại thì chặn thêm lần nữa: vẫn chỉ `localStorage`.
        elsewhere(null, mark(7));
        expect(write).toThrow(DOMException);
        write(sessionStorage);
        expect(original.mock.calls).toEqual([['merix.workspace', '{}']]);
        expect(original.mock.contexts).toEqual([sessionStorage]);
    });

    it.each([
        ['a note', '<textarea>old</textarea>'],
        ['a search', '<input value="old">'],
        ['a text input', '<input type="text">'],
        ['an editor', '<div contenteditable="true"></div>'],
    ])('never reloads by itself over %s being typed', async (_name, html) => {
        history.replaceState(null, '', '/indicator/rsi');
        document.body.innerHTML = html;
        const field = document.body.firstElementChild as HTMLInputElement;
        const type = (text: string) =>
            'value' in field ? (field.value = text) : ((field as Element).textContent = text);
        const old = field.defaultValue ?? '';
        await load();
        type('half a sen');
        hidden = true;
        elsewhere(null, mark(7));
        await eventually(() => expect(alert()).not.toBeNull());
        setHidden(false);
        setHidden(true);
        expect(replace).not.toHaveBeenCalled();
        // Đã gửi hay bỏ đi thì lần ẩn sau tải lại.
        type(old);
        setHidden(true);
        expect(replace).toHaveBeenCalledOnce();
    });

    it('a ticked box or a hidden field is not typed text', async () => {
        document.body.innerHTML = '<input type="checkbox" checked><input type="hidden" value="a">';
        document.querySelector<HTMLInputElement>('[type=hidden]')!.value = 'b';
        await load();
        hidden = true;
        elsewhere(null, mark(7));
        expect(replace).toHaveBeenCalledOnce();
    });

    it('nor after a sign-out elsewhere: the layout would be back for the next visitor', async () => {
        terminal();
        await load('7');
        elsewhere(mark(7), null);
        expect(write).toThrow(DOMException);
    });

    it('and a page without a chart can: it writes what it has just read', async () => {
        await load();
        elsewhere(null, mark(7));
        expect(write).not.toThrow();
        // Lời mời còn đang nạp thì sẽ hiện ra trong ca sau.
        await eventually(() => expect(alert()).not.toBeNull());
    });
});

describe('the same person signs in again in another tab', () => {
    /** A đăng xuất (hay hết phiên và bị dọn) ở thẻ khác, rồi `next` đăng nhập ở đó. */
    const back = async (next: number) => {
        const boot = await load('7', mark(7));
        await boot.accountReady();
        elsewhere(mark(7), null);
        expect(boot.leftBehind()).toBe(true);
        await eventually(() => expect(alert()).not.toBeNull());
        elsewhere(null, mark(next));
        // Chưa đồng bộ lần nào: có thể chỉ là một thẻ cũ vừa ghi, không ai đăng nhập.
        expect(boot.leftBehind()).toBe(true);
        await settle();
        expect(alert()).not.toBeNull();
        expect(fake.start).toHaveBeenCalledOnce();
        elsewhere(mark(next), mark(next, 'a'));
        await settle();
        return boot;
    };

    it('A, nobody, A: the notice goes and sync starts again', async () => {
        const boot = await back(7);
        await eventually(() => {
            expect(alert()).toBeNull();
            expect(fake.start).toHaveBeenCalledTimes(2);
        });
        expect(document.body.style.paddingBottom).toBe('');
        expect(boot.leftBehind()).toBe(false);
        expect(fake.start).toHaveBeenLastCalledWith(7, { pageConsumed: boot.pageConsumed });
        setHidden(true);
        expect(replace).not.toHaveBeenCalled();
        // Đồng bộ tiếp thì không khởi động thêm lần nào; đổi người lần nữa thì lại báo.
        elsewhere(mark(7, 'a'), mark(7, 'b'));
        expect(fake.start).toHaveBeenCalledTimes(2);
        setHidden(false);
        elsewhere(mark(7), mark(8));
        await eventually(() => expect(alert()).not.toBeNull());
    });

    it('A is back before the notice has loaded: it never appears', async () => {
        const boot = await load('7', mark(7));
        await boot.accountReady();
        elsewhere(mark(7), null);
        elsewhere(null, mark(7, 'a'));
        await eventually(() => expect(fake.start).toHaveBeenCalledTimes(2));
        // Chỉ sau khi phần lời mời nạp xong thì "không hiện" mới có nghĩa.
        await import('./prompts');
        await settle();
        expect(alert()).toBeNull();
    });

    it('A, nobody, B: the notice stays and nothing starts', async () => {
        const boot = await back(8);
        expect(alert()).not.toBeNull();
        expect(boot.leftBehind()).toBe(true);
        expect(fake.start).toHaveBeenCalledOnce();
    });

    it('a chart keeps its notice and its reload', async () => {
        terminal();
        const boot = await load('7', mark(7));
        await boot.accountReady();
        elsewhere(mark(7), null);
        elsewhere(null, mark(7, 'a'));
        await settle();
        expect(boot.leftBehind()).toBe(true);
        expect(fake.start).toHaveBeenCalledOnce();
        expect(write).toThrow(DOMException);
        setHidden(true);
        expect(replace).toHaveBeenCalledOnce();
    });
});

describe('a page brought back by the Back button', () => {
    const leave = () => window.dispatchEvent(new Event('pagehide'));
    const comeBack = (persisted = true) =>
        window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted }));

    it('the chart reloads at once when the account changed meanwhile', async () => {
        terminal();
        await load();
        leave();
        localStorage.setItem(SYNC_META_KEY, mark(7));
        comeBack();
        expect(replace).toHaveBeenCalled();
        expect(write).toThrow(DOMException);
    });

    it('also when the browser delivered the storage event first', async () => {
        terminal();
        await load();
        leave();
        localStorage.setItem(SYNC_META_KEY, mark(7));
        elsewhere(null, mark(7));
        expect(replace).not.toHaveBeenCalled();
        comeBack();
        expect(replace).toHaveBeenCalled();
    });

    it('a page without a chart offers the reload', async () => {
        await load();
        leave();
        localStorage.setItem(SYNC_META_KEY, mark(7));
        comeBack();
        await eventually(() => expect(alert()).not.toBeNull());
        expect(replace).not.toHaveBeenCalled();
    });

    it('nothing changed, or a normal first show: nothing happens', async () => {
        terminal();
        // Dấu của việc chưa gửi còn lại sau khi đăng xuất: không phải là vừa đổi người.
        await load(undefined, mark(7));
        comeBack(false);
        leave();
        comeBack();
        expect(events).toEqual([]);
        expect(replace).not.toHaveBeenCalled();
    });
});
