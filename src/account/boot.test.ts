// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SYNC_EVENT, SYNC_META_KEY } from './announce';
import type { SyncEvent } from './sync';

/** Mỗi ca nạp lại `boot.ts`, nên phần đồng bộ giả cũng được nạp lại: `loads` đếm số lần đó. */
const fake = vi.hoisted(() => ({
    loads: 0,
    fail: false,
    start: vi.fn(async (_id: number, _deps: { pageConsumed: () => boolean }) => {}),
    cleanupSignedOut: vi.fn(),
    signOut: vi.fn(async () => true),
    state: 'signedOut',
}));
vi.mock('./sync', () => {
    fake.loads += 1;
    if (fake.fail) throw new Error('chunk failed');
    const { start, cleanupSignedOut, signOut } = fake;
    return { start, cleanupSignedOut, signOut, status: () => ({ state: fake.state }) };
});

const root = document.documentElement;
const listeners: [EventTarget, string, EventListenerOrEventListenerObject][] = [];
const submit = vi.fn();
const reload = vi.fn();
const events: SyncEvent[] = [];
const collect = (e: Event) => events.push((e as CustomEvent<SyncEvent>).detail);

async function load(account?: string, meta?: object): Promise<typeof import('./boot')> {
    if (account) root.dataset.account = account;
    if (meta) localStorage.setItem(SYNC_META_KEY, JSON.stringify(meta));
    return import('./boot');
}
const never = () => new Promise<never>(() => {});
const mark = (userId: number, lastSyncAt: string | null = null) =>
    JSON.stringify({ version: 1, userId, docs: {}, lists: {}, lastSyncAt });
/** Như trình duyệt báo khi một thẻ khác ghi. */
const elsewhere = (oldValue: string | null, newValue: string | null) =>
    window.dispatchEvent(new StorageEvent('storage', { key: SYNC_META_KEY, oldValue, newValue }));

beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    fake.loads = 0;
    fake.fail = false;
    fake.state = 'signedOut';
    fake.start.mockImplementation(async () => {});
    fake.signOut.mockImplementation(async () => true);
    delete root.dataset.account;
    root.lang = 'vi';
    document.body.innerHTML = '';
    const data = new Map<string, string>();
    vi.stubGlobal('localStorage', {
        getItem: (k: string) => data.get(k) ?? null,
        setItem: (k: string, v: string) => void data.set(k, v),
        removeItem: (k: string) => void data.delete(k),
    });
    // `boot.ts` gắn bộ nghe khi nạp: gỡ sau mỗi ca.
    for (const target of [document, window]) {
        const add = target.addEventListener.bind(target);
        vi.spyOn(target as EventTarget, 'addEventListener').mockImplementation((name, fn) => {
            listeners.push([target, name, fn!]);
            add(name, fn!);
        });
    }
    vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(submit);
    vi.spyOn(location, 'reload').mockImplementation(reload);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    events.length = 0;
    window.addEventListener(SYNC_EVENT, collect);
});
afterEach(() => {
    vi.useRealTimers();
    for (const [target, name, fn] of listeners.splice(0)) target.removeEventListener(name, fn);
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

    it('signed out with meta left behind cleans up', async () => {
        const boot = await load(undefined, { userId: 7 });
        await boot.accountReady();
        expect(fake.cleanupSignedOut).toHaveBeenCalledOnce();
        expect(fake.start).not.toHaveBeenCalled();
    });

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

describe('waitForAccount', () => {
    it('resolves at the cap and marks the page consumed', async () => {
        const boot = await load('7');
        vi.useFakeTimers();
        fake.start.mockImplementation(never);
        const done = vi.fn();
        void boot.waitForAccount(800).then(done);
        await vi.advanceTimersByTimeAsync(799);
        expect(done).not.toHaveBeenCalled();
        expect(boot.pageConsumed()).toBe(false);
        await vi.advanceTimersByTimeAsync(1);
        expect(done).toHaveBeenCalledOnce();
        expect(boot.pageConsumed()).toBe(true);
    });

    it('pageConsumed is false only while waiting', async () => {
        const boot = await load('7');
        expect(boot.pageConsumed()).toBe(true);
        const waiting = boot.waitForAccount(800);
        // Ngay lúc gọi, không đợi lượt kế.
        expect(boot.pageConsumed()).toBe(false);
        await waiting;
        expect(boot.pageConsumed()).toBe(true);
    });

    it('keeps the events of the first pull until the terminal takes them', async () => {
        const boot = await load('7');
        const conflict: SyncEvent = { type: 'conflict', keys: ['merix.watchlists'] };
        const say = () => window.dispatchEvent(new CustomEvent(SYNC_EVENT, { detail: conflict }));
        fake.start.mockImplementation(async () => void say());
        await boot.waitForAccount(800);
        expect(boot.takeEarlyEvents()).toEqual([conflict]);
        say();
        expect(boot.takeEarlyEvents()).toEqual([]);
    });
});

describe('sign-out form', () => {
    const press = () => {
        document.body.innerHTML =
            '<form data-sign-out action="/account/sign-out"><button>x</button></form>';
        const event = new Event('submit', { bubbles: true, cancelable: true });
        document.querySelector('form')!.dispatchEvent(event);
        return event;
    };
    const alert = () => document.querySelector<HTMLElement>('[role="alert"]');

    it('flushes then submits, even when sync fails', async () => {
        await load('7');
        let finish!: (clean: boolean) => void;
        fake.signOut.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
        expect(press().defaultPrevented).toBe(true);
        await vi.waitFor(() => expect(fake.signOut).toHaveBeenCalledOnce());
        expect(submit).not.toHaveBeenCalled();
        finish(true);
        await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
        expect(alert()).toBeNull();
    });

    it.each(['chunk', 'signOut'])('submits when the %s fails', async (what) => {
        await load('7');
        if (what === 'chunk') fake.fail = true;
        else fake.signOut.mockRejectedValue(new Error('x'));
        press();
        await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
        expect(alert()).toBeNull();
    });

    it('submits after 5 seconds when sync hangs', async () => {
        await load('7');
        vi.useFakeTimers();
        fake.signOut.mockImplementation(never);
        press();
        await vi.advanceTimersByTimeAsync(4999);
        expect(submit).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(1);
        expect(submit).toHaveBeenCalledOnce();
    });

    it('asks first when changes are kept: sign out anyway, or stay', async () => {
        await load('7');
        fake.signOut.mockResolvedValue(false);
        press();
        await vi.waitFor(() => expect(alert()).not.toBeNull());
        expect(submit).not.toHaveBeenCalled();
        expect(document.querySelector('form')!.nextElementSibling).toBe(alert());
        expect(alert()!.querySelector('p')!.textContent).toBe(
            'Một số thay đổi chưa được lưu lên tài khoản. Nếu đăng xuất, chúng ở lại máy này và được gửi khi bạn đăng nhập lại ở đây.',
        );
        const [stay, leave] = alert()!.querySelectorAll('button');
        expect([stay!.textContent, leave!.textContent]).toEqual(['Ở lại', 'Vẫn đăng xuất']);
        expect(document.activeElement).toBe(stay);
        // Bấm nút đăng xuất lần nữa không hỏi chồng thêm.
        document
            .querySelector('form')!
            .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
        expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
        stay!.click();
        expect(reload).toHaveBeenCalledOnce();
        expect(submit).not.toHaveBeenCalled();
        leave!.click();
        expect(submit).toHaveBeenCalledOnce();
    });

    it('submits when no engine ever ran: there is nothing to keep', async () => {
        await load('7');
        fake.signOut.mockResolvedValue(false);
        fake.state = 'idle';
        press();
        await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
    });

    it('leaves other forms alone', async () => {
        await load('7');
        document.body.innerHTML = '<form></form>';
        const event = new Event('submit', { bubbles: true, cancelable: true });
        document.querySelector('form')!.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
        expect(fake.loads).toBe(0);
    });
});

describe('a tab left behind by another tab', () => {
    const CHANGED: SyncEvent = { type: 'accountChanged' };

    it.each([
        ['signed out here, signed in there', undefined, null, mark(7)],
        ['signed in there again over kept work', undefined, mark(7, 'a'), mark(7, 'b')],
        ['another person there', '7', mark(7), mark(8)],
        ['signed out there', '7', mark(7), null],
    ])('%s: offers a reload', async (_name, account, before, after) => {
        await load(account);
        elsewhere(before, after);
        expect(events).toEqual([CHANGED]);
        await vi.waitFor(() =>
            expect(document.querySelector('[role="alert"] button')?.textContent).toBe('Tải lại'),
        );
        // Báo lại thì không chồng thêm.
        elsewhere(before, after);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
        document.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
        expect(reload).toHaveBeenCalledOnce();
    });

    it.each([
        ['same person syncing', '7', mark(7, 'a'), mark(7, 'b')],
        ['first sync of the same person', '7', null, mark(7)],
        ['signed-out tab marking kept work', undefined, mark(7, 'a'), mark(7, 'a')],
        ['signed-out tab cleaning up', undefined, mark(7), null],
        ['unreadable', undefined, null, '{'],
    ])('%s: says nothing', async (_name, account, before, after) => {
        await load(account);
        elsewhere(before, after);
        expect(events).toEqual([]);
    });

    it('the terminal shows its own notice, not the page one', async () => {
        await load('7');
        document.body.innerHTML = '<div id="terminal-root"></div>';
        elsewhere(mark(7), mark(8));
        expect(events).toEqual([CHANGED]);
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(document.querySelector('[role="alert"]')).toBeNull();
    });
});
