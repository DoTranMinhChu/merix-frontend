// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';

import './submitOnce';

afterEach(() => vi.useRealTimers());

/** `true`: trình duyệt được gửi form. */
const press = (id: string) =>
    document
        .getElementById(id)!
        .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));

it('a second submit is ignored while the first is running', () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
        <form id="once" data-submit-once="Reading"><button type="submit">Read</button></form>
        <form id="other"><button type="submit">Save</button></form>`;
    const button = document.querySelector('#once button')!;
    expect(press('once')).toBe(true);
    expect(button.textContent).toBe('Reading');
    expect(button.getAttribute('aria-busy')).toBe('true');
    vi.advanceTimersByTime(29_000);
    expect(press('once')).toBe(false);
    // Lần gửi bị huỷ giữa chừng: sau hạn chờ thì gửi lại được.
    vi.advanceTimersByTime(1_000);
    expect(button.textContent).toBe('Read');
    expect(press('once')).toBe(true);

    expect(press('other')).toBe(true);
    expect(press('other')).toBe(true);
});

it('of several buttons the pressed one waits, and the others do too', () => {
    vi.useFakeTimers();
    document.body.innerHTML = `
        <form data-submit-once><button type="submit" id="hide">Hide</button><button type="submit" id="lock">Lock</button></form>`;
    const send = (id: string) => {
        const submitter = document.getElementById(id);
        return document
            .querySelector('form')!
            .dispatchEvent(
                new SubmitEvent('submit', { submitter, bubbles: true, cancelable: true }),
            );
    };
    expect(send('lock')).toBe(true);
    expect(document.getElementById('lock')!.getAttribute('aria-busy')).toBe('true');
    expect(document.getElementById('hide')!.getAttribute('aria-busy')).toBeNull();
    expect(send('hide')).toBe(false);
});
