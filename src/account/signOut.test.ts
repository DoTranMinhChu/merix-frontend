// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = {
    syncFails: false,
    /** Chunk câu hỏi: `hangs` là mạng kém, đúng lúc `signOut` trả `false`. */
    prompts: 'loads' as 'loads' | 'hangs' | 'fails',
    signOut: vi.fn(async () => true),
    state: 'signedOut',
    behind: false,
    reloadPage: vi.fn(),
};
/** Mỗi ca khai lại: `resetModules` không bỏ kết quả của một module giả đã nạp xong. */
function mockChunks(): void {
    vi.doMock('./boot', () => ({
        leftBehind: () => fake.behind,
        reloadPage: fake.reloadPage,
    }));
    vi.doMock('./sync', () => {
        if (fake.syncFails) throw new Error('chunk failed');
        return { signOut: fake.signOut, status: () => ({ state: fake.state }) };
    });
    vi.doMock('./prompts', async (original) => {
        if (fake.prompts === 'fails') throw new Error('chunk failed');
        if (fake.prompts === 'hangs') await never();
        return original();
    });
}

const submit = vi.fn();
const listeners: [string, EventListenerOrEventListenerObject][] = [];
const never = () => new Promise<never>(() => {});
const form = () => document.querySelector('form')!;
const button = () => document.querySelector('form button')!;
const alert = () => document.querySelector<HTMLElement>('[role="alert"]');
const press = () => {
    const event = new Event('submit', { bubbles: true, cancelable: true });
    form().dispatchEvent(event);
    return event;
};

beforeEach(async () => {
    vi.resetModules();
    mockChunks();
    vi.clearAllMocks();
    Object.assign(fake, { syncFails: false, prompts: 'loads', state: 'signedOut', behind: false });
    fake.signOut.mockImplementation(async () => true);
    document.documentElement.lang = 'vi';
    document.body.innerHTML =
        '<form data-sign-out="Đang đăng xuất…" action="/x"><button>Đăng xuất</button></form>';
    // Script gắn bộ nghe khi nạp: gỡ sau mỗi ca.
    const add = document.addEventListener.bind(document);
    vi.spyOn(document as EventTarget, 'addEventListener').mockImplementation((name, fn) => {
        listeners.push([name, fn!]);
        add(name, fn!);
    });
    vi.spyOn(HTMLFormElement.prototype, 'submit').mockImplementation(submit);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await import('./signOut');
});
afterEach(() => {
    vi.useRealTimers();
    for (const [name, fn] of listeners.splice(0)) document.removeEventListener(name, fn);
    vi.restoreAllMocks();
});

describe('sign-out form', () => {
    it('flushes then submits', async () => {
        let finish!: (clean: boolean) => void;
        fake.signOut.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
        expect(press().defaultPrevented).toBe(true);
        await vi.waitFor(() => expect(fake.signOut).toHaveBeenCalledOnce());
        expect(submit).not.toHaveBeenCalled();
        finish(true);
        await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
        expect(alert()).toBeNull();
    });

    it.each(['chunk', 'signOut', 'question'])('submits when the %s fails', async (what) => {
        if (what === 'chunk') fake.syncFails = true;
        else if (what === 'signOut') fake.signOut.mockRejectedValue(new Error('x'));
        else {
            fake.prompts = 'fails';
            fake.signOut.mockResolvedValue(false);
        }
        press();
        await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
        expect(alert()).toBeNull();
    });

    it.each(['signOut', 'question'])(
        'submits 5 seconds after the press: %s hangs',
        async (what) => {
            vi.useFakeTimers();
            if (what === 'signOut') fake.signOut.mockImplementation(never);
            else {
                fake.prompts = 'hangs';
                // Đã mất 4 giây cho lượt đẩy: câu hỏi chỉ còn một giây để tới.
                fake.signOut.mockImplementation(
                    () => new Promise((resolve) => setTimeout(() => resolve(false), 4000)),
                );
            }
            press();
            await vi.advanceTimersByTimeAsync(4999);
            expect(submit).not.toHaveBeenCalled();
            await vi.advanceTimersByTimeAsync(1);
            expect(submit).toHaveBeenCalledOnce();
        },
    );

    it('says it is signing out, and takes no second press meanwhile', async () => {
        let finish!: (clean: boolean) => void;
        fake.signOut.mockImplementation(() => new Promise((resolve) => (finish = resolve)));
        press();
        expect(button().textContent).toBe('Đang đăng xuất…');
        expect(button().getAttribute('aria-busy')).toBe('true');
        expect(press().defaultPrevented).toBe(true);
        await vi.waitFor(() => expect(fake.signOut).toHaveBeenCalled());
        finish(true);
        await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
        expect(fake.signOut).toHaveBeenCalledOnce();
    });

    it('works again when the submit did not leave the page', async () => {
        press();
        await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
        expect(button().textContent).toBe('Đăng xuất');
        expect(button().hasAttribute('aria-busy')).toBe(false);
        press();
        await vi.waitFor(() => expect(submit).toHaveBeenCalledTimes(2));
    });

    it('asks first when changes are kept: sign out anyway, or stay', async () => {
        fake.signOut.mockResolvedValue(false);
        press();
        await vi.waitFor(() => expect(alert()).not.toBeNull());
        expect(submit).not.toHaveBeenCalled();
        expect(form().nextElementSibling).toBe(alert());
        expect(alert()!.querySelector('p')!.textContent).toBe(
            'Một số thay đổi chưa được lưu lên tài khoản. Nếu đăng xuất, chúng ở lại máy này và được gửi khi bạn đăng nhập lại ở đây.',
        );
        expect(button().textContent).toBe('Đăng xuất');
        // Bấm lần nữa hỏi lại, không chồng thêm.
        press();
        await vi.waitFor(() => expect(fake.signOut).toHaveBeenCalledTimes(2));
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
        const [stay, leave] = alert()!.querySelectorAll('button');
        expect([stay!.textContent, leave!.textContent]).toEqual(['Ở lại', 'Vẫn đăng xuất']);
        expect(document.activeElement).toBe(stay);
        stay!.click();
        // Không phải `location.reload()`: trang này có thể là câu trả lời của một form.
        expect(fake.reloadPage).toHaveBeenCalledOnce();
        expect(submit).not.toHaveBeenCalled();
        leave!.click();
        expect(submit).toHaveBeenCalledOnce();
    });

    it('submits when no engine ever ran: there is nothing to keep', async () => {
        fake.signOut.mockResolvedValue(false);
        fake.state = 'idle';
        press();
        await vi.waitFor(() => expect(submit).toHaveBeenCalledOnce());
    });

    it('leaves other forms alone', () => {
        document.body.innerHTML = '<form></form>';
        expect(press().defaultPrevented).toBe(false);
        expect(fake.signOut).not.toHaveBeenCalled();
    });
});

describe('sign-out in a tab of a person who has been replaced', () => {
    it('only offers a reload: a submit would sign out the other person', async () => {
        fake.behind = true;
        press();
        await vi.waitFor(() => expect(alert()?.textContent).toContain('ở một thẻ khác'));
        expect(document.activeElement).toBe(alert()!.querySelector('button'));
        expect(alert()!.querySelectorAll('button')).toHaveLength(1);
        expect(fake.signOut).not.toHaveBeenCalled();
        expect(submit).not.toHaveBeenCalled();
    });

    it('also when the other person arrives during the flush', async () => {
        fake.signOut.mockImplementation(async () => (fake.behind = true));
        press();
        await vi.waitFor(() => expect(alert()?.textContent).toContain('ở một thẻ khác'));
        expect(submit).not.toHaveBeenCalled();
    });

    it('reloads when the offer cannot be loaded in time', async () => {
        vi.useFakeTimers();
        fake.behind = true;
        fake.prompts = 'hangs';
        press();
        await vi.advanceTimersByTimeAsync(5000);
        expect(fake.reloadPage).toHaveBeenCalledOnce();
        expect(submit).not.toHaveBeenCalled();
    });
});
