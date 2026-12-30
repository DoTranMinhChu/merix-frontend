// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const KEY = 'merix.unread';
const MIN = 60_000;

let hidden = false;
let reply: () => Response | Promise<Response>;
let calls: { url: string; headers: Record<string, string> }[];
/** Bộ nghe của trang trước, gỡ đi khi sang trang mới. */
let listeners: [EventTarget, string, EventListenerOrEventListenerObject][];
let timers: ReturnType<typeof setInterval>[];

const link = () => document.querySelector<HTMLAnchorElement>('a')!;
const badge = () => {
    const el = link().querySelector<HTMLElement>('[data-count]')!;
    return el.hidden ? null : el.textContent;
};
const settle = () => vi.advanceTimersByTimeAsync(0);
const stored = () => JSON.parse(sessionStorage.getItem(KEY) ?? 'null');

/** Như mở một trang mới trong cùng thẻ: module nạp lại, `sessionStorage` còn nguyên. */
async function open(account: string | null = '7') {
    for (const [target, name, fn] of listeners.splice(0)) target.removeEventListener(name, fn);
    timers.splice(0).forEach(clearInterval);
    const root = document.documentElement;
    if (account) root.dataset.account = account;
    else delete root.dataset.account;
    document.body.innerHTML =
        '<a href="/notifications" data-bell="Thông báo: {n} chưa đọc" aria-label="Thông báo"><span data-count hidden></span></a>';
    vi.resetModules();
    const bell = await import('./bell');
    bell.startBell(link());
    await settle();
    return bell;
}

async function setHidden(value: boolean) {
    hidden = value;
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
}

beforeEach(() => {
    vi.useFakeTimers({ now: Date.parse('2026-12-30T02:00:00Z') });
    sessionStorage.clear();
    hidden = false;
    calls = [];
    listeners = [];
    timers = [];
    reply = () => Response.json({ count: 3 });
    vi.spyOn(document, 'hidden', 'get').mockImplementation(() => hidden);
    for (const target of [document, window]) {
        const add = target.addEventListener.bind(target) as typeof window.addEventListener;
        vi.spyOn(target, 'addEventListener').mockImplementation(((
            name: string,
            fn: EventListenerOrEventListenerObject,
            options?: AddEventListenerOptions,
        ) => {
            listeners.push([target, name, fn]);
            add(name, fn, options);
        }) as never);
    }
    const every = globalThis.setInterval;
    vi.spyOn(globalThis, 'setInterval').mockImplementation(((fn: () => void, ms: number) => {
        const id = every(fn, ms);
        timers.push(id);
        return id;
    }) as never);
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string, init: RequestInit) => {
            calls.push({ url, headers: init.headers as Record<string, string> });
            return reply();
        }),
    );
});
afterEach(() => {
    for (const [target, name, fn] of listeners) target.removeEventListener(name, fn);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe('bell', () => {
    it('shows the count, also to a screen reader', async () => {
        await open();
        expect(calls).toEqual([
            { url: '/api/community/unread', headers: { 'X-Merix-Account': '7' } },
        ]);
        expect(badge()).toBe('3');
        expect(link().getAttribute('aria-label')).toBe('Thông báo: 3 chưa đọc');
        reply = () => Response.json({ count: 0 });
        await vi.advanceTimersByTimeAsync(5 * MIN);
        expect(badge()).toBeNull();
        expect(link().getAttribute('aria-label')).toBe('Thông báo');
    });

    it('asks once within 60 seconds across pages', async () => {
        await open();
        await vi.advanceTimersByTimeAsync(MIN - 1000);
        await open();
        expect(badge()).toBe('3');
        expect(calls).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(1000);
        await open();
        expect(calls).toHaveLength(2);
    });

    it('asks again when the tab returns', async () => {
        await open();
        await setHidden(true);
        reply = () => Response.json({ count: 4 });
        await setHidden(false);
        expect(calls).toHaveLength(2);
        expect(badge()).toBe('4');
    });

    it('asks every 5 minutes while the tab is shown', async () => {
        await open();
        await vi.advanceTimersByTimeAsync(15 * MIN);
        expect(calls).toHaveLength(4);
    });

    it('does not ask while hidden', async () => {
        hidden = true;
        await open();
        await vi.advanceTimersByTimeAsync(30 * MIN);
        expect(calls).toEqual([]);
        await setHidden(false);
        expect(calls).toHaveLength(1);
    });

    it('asks nothing for a signed-out visitor', async () => {
        await open(null);
        await vi.advanceTimersByTimeAsync(30 * MIN);
        await setHidden(false);
        expect(calls).toEqual([]);
        expect(sessionStorage.length).toBe(0);
    });

    it('the badge of another account is never shown', async () => {
        await open('7');
        expect(badge()).toBe('3');
        reply = () => new Promise<Response>(() => {});
        await open('8');
        expect(badge()).toBeNull();
        expect(link().getAttribute('aria-label')).toBe('Thông báo');
        // Số của người trước không được giữ lại để hỏi thưa đi.
        expect(calls).toHaveLength(2);
    });

    it('100 shows as 99+', async () => {
        reply = () => Response.json({ count: 100 });
        await open();
        expect(badge()).toBe('99+');
        expect(link().getAttribute('aria-label')).toBe('Thông báo: 99+ chưa đọc');
        reply = () => Response.json({ count: 99 });
        await vi.advanceTimersByTimeAsync(5 * MIN);
        expect(badge()).toBe('99');
    });

    // Phiên đã hết được hỏi lại một lần: có thể một thẻ khác vừa làm mới xong.
    it.each([
        ['UNAUTHORIZED', 3],
        ['ACCOUNT_MISMATCH', 2],
    ])('%s ends it: no count, no asking', async (code, asked) => {
        await open();
        reply = () => Response.json({ code }, { status: 401 });
        await setHidden(false);
        await vi.advanceTimersByTimeAsync(500);
        expect(badge()).toBeNull();
        expect(stored()).toBeNull();
        await vi.advanceTimersByTimeAsync(60 * MIN);
        await setHidden(false);
        expect(calls).toHaveLength(asked);
    });

    it.each([
        ['a network error', () => Promise.reject(new TypeError('down'))],
        ['a 503', () => new Response('{}', { status: 503 })],
        ['a broken answer', () => new Response('<html>')],
    ])('%s is silent, keeps the last count and backs off', async (_name, broken) => {
        const logged = vi.spyOn(console, 'error');
        await open();
        reply = broken;
        await setHidden(false);
        expect(badge()).toBe('3');
        for (let i = 0; i < 20; i++) await setHidden(false);
        await vi.advanceTimersByTimeAsync(1000);
        await open();
        expect(calls).toHaveLength(2);
        // Sau 1, 2, 4, 8… phút: trong một giờ chỉ vài lần, dù cứ mỗi phút lại quay lại thẻ.
        for (let i = 0; i < 60; i++) {
            await vi.advanceTimersByTimeAsync(MIN);
            await setHidden(false);
        }
        expect(calls.length).toBeLessThan(10);
        reply = () => Response.json({ count: 5 });
        await vi.advanceTimersByTimeAsync(65 * MIN);
        expect(badge()).toBe('5');
        const before = calls.length;
        await setHidden(false);
        expect(calls).toHaveLength(before + 1);
        expect(logged).not.toHaveBeenCalled();
    });

    it('waits as long as Retry-After says, also on the next page', async () => {
        reply = () => Response.json({}, { status: 429, headers: { 'Retry-After': '1200' } });
        await open();
        await vi.advanceTimersByTimeAsync(10 * MIN);
        await open();
        await setHidden(false);
        expect(calls).toHaveLength(1);
        await vi.advanceTimersByTimeAsync(10 * MIN);
        await setHidden(false);
        expect(calls).toHaveLength(2);
    });

    it('a request cut off by leaving the page is not a failure', async () => {
        let cut: (error: Error) => void = () => {};
        reply = () => new Promise<Response>((_, no) => (cut = no));
        await open();
        // Thứ tự của Edge: cắt trước, `pagehide` sau.
        cut(new TypeError('Failed to fetch'));
        await settle();
        window.dispatchEvent(new Event('pagehide'));
        await vi.advanceTimersByTimeAsync(5000);
        expect(stored()).toBeNull();
        reply = () => Response.json({ count: 3 });
        await open();
        expect(badge()).toBe('3');
    });

    it('never has two requests open', async () => {
        let answer: (res: Response) => void = () => {};
        reply = () => new Promise<Response>((ok) => (answer = ok));
        await open();
        await setHidden(false);
        await setHidden(false);
        expect(calls).toHaveLength(1);
        answer(Response.json({ count: 1 }));
        await settle();
        expect(badge()).toBe('1');
    });

    it('refreshBell asks at once and drops the answer that was on its way', async () => {
        const bell = await open();
        let late: (res: Response) => void = () => {};
        reply = () => new Promise<Response>((ok) => (late = ok));
        await setHidden(false);
        reply = () => Response.json({ count: 0 });
        bell.refreshBell();
        await settle();
        expect(badge()).toBeNull();
        late(Response.json({ count: 3 }));
        await settle();
        expect(badge()).toBeNull();
        expect(stored()).toMatchObject({ account: '7', count: 0 });
    });

    it.each([
        '{',
        'null',
        '{"account":"7","count":"9","at":0}',
        '{"account":"7","count":9,"at":9e15}',
    ])('a broken stored count is ignored: %s', async (raw) => {
        sessionStorage.setItem(KEY, raw);
        await open();
        expect(calls).toHaveLength(1);
        expect(badge()).toBe('3');
    });

    it('works when storage is blocked', async () => {
        vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new DOMException('blocked', 'SecurityError');
        });
        vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw new DOMException('blocked', 'SecurityError');
        });
        await open();
        expect(badge()).toBe('3');
    });
});
