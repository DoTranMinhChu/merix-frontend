// @vitest-environment happy-dom
import { lazy, type JSX } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@solidjs/testing-library';
import { LazyMenu, LazyPanel } from './LazyPanel';

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
});

describe('LazyPanel', () => {
    // Mỗi ca một `lazy()` riêng: không phụ thuộc cache module hay thứ tự chạy.
    it('a chunk that fails to load closes the panel and says so', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        const Broken = lazy(() => Promise.reject(new Error('chunk failed')));
        const onFail = vi.fn();
        const notices = { push: vi.fn() };
        render(() => (
            <LazyPanel onFail={onFail} notices={notices}>
                <Broken />
            </LazyPanel>
        ));
        await vi.waitFor(() => expect(onFail).toHaveBeenCalledOnce());
        expect(notices.push).toHaveBeenCalledWith('panel.loadFailed');
        expect(logged).toHaveBeenCalled();
    });

    it('a chunk that loads shows the panel', async () => {
        const Fine = lazy(async () => ({ default: () => <p>bảng</p> }));
        const onFail = vi.fn();
        const { findByText } = render(() => (
            <LazyPanel onFail={onFail}>
                <Fine />
            </LazyPanel>
        ));
        expect(await findByText('bảng')).toBeTruthy();
        expect(onFail).not.toHaveBeenCalled();
    });
});

describe('LazyMenu', () => {
    /** Nút thật của chunk: đếm lần bấm. Mỗi lần nạp chờ `next` (hỏng hay tới). */
    function setup() {
        const clicks = vi.fn();
        const loads: { settle: (ok: boolean) => void }[] = [];
        const Real = lazy(
            () =>
                new Promise<{ default: () => JSX.Element }>((resolve, reject) =>
                    loads.push({
                        settle: (ok) =>
                            ok
                                ? resolve({
                                      default: () => (
                                          <button type="button" aria-label="Menu" onClick={clicks}>
                                              thật
                                          </button>
                                      ),
                                  })
                                : reject(new Error('chunk failed')),
                    }),
                ),
        );
        const notices = { push: vi.fn() };
        render(() => (
            <>
                <button type="button">trước</button>
                <LazyMenu label="Menu" class="tb-button" face={<i />} notices={notices}>
                    <Real />
                </LazyMenu>
            </>
        ));
        const button = () => screen.getByRole('button', { name: 'Menu' });
        return { clicks, loads, notices, button };
    }

    it('a click on the placeholder is replayed on the real button when the chunk arrives', async () => {
        const { clicks, loads, button } = setup();
        const placeholder = button();
        expect(placeholder.textContent).toBe('');
        placeholder.focus();
        fireEvent.click(placeholder);
        expect(clicks).not.toHaveBeenCalled();
        loads[0]!.settle(true);
        await vi.waitFor(() => expect(button().textContent).toBe('thật'));
        expect(clicks).toHaveBeenCalledOnce();
        expect(document.activeElement).toBe(button());
    });

    it('without a click the real button just takes its place', async () => {
        const { clicks, loads, button } = setup();
        loads[0]!.settle(true);
        await vi.waitFor(() => expect(button().textContent).toBe('thật'));
        expect(clicks).not.toHaveBeenCalled();
        expect(document.activeElement).not.toBe(button());
    });

    it('a failed chunk keeps the placeholder, and its click retries and opens', async () => {
        const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
        const { clicks, loads, notices, button } = setup();
        loads[0]!.settle(false);
        await vi.waitFor(() => expect(notices.push).toHaveBeenCalledWith('panel.loadFailed'));
        expect(logged).toHaveBeenCalled();
        // Nút giữ chỗ vẫn đứng đó: bấm là tải lại, tới thì menu mở.
        fireEvent.click(button());
        await vi.waitFor(() => expect(loads).toHaveLength(2));
        loads[1]!.settle(true);
        await vi.waitFor(() => expect(button().textContent).toBe('thật'));
        expect(clicks).toHaveBeenCalledOnce();
        expect(notices.push).toHaveBeenCalledOnce();
    });
});
