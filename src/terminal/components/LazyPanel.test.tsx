// @vitest-environment happy-dom
import { lazy } from 'solid-js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@solidjs/testing-library';
import { LazyPanel } from './LazyPanel';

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
