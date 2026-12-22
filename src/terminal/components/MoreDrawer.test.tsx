// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { batch, createRoot, createSignal } from 'solid-js';
import { closeOnBack } from './MoreDrawer';

/** Lịch sử giả như trình duyệt: `back()` bỏ đỉnh và phát `popstate` ở lượt sau. */
let stack: unknown[];

beforeEach(() => {
    stack = [null];
    vi.spyOn(history, 'state', 'get').mockImplementation(() => stack.at(-1));
    vi.spyOn(history, 'pushState').mockImplementation((state) => void stack.push(state));
    vi.spyOn(history, 'back').mockImplementation(
        () =>
            void setTimeout(() => {
                stack.pop();
                window.dispatchEvent(new PopStateEvent('popstate'));
            }),
    );
});
afterEach(() => vi.restoreAllMocks());

const settle = () => new Promise((done) => setTimeout(done, 5));

describe('closeOnBack', () => {
    it('two sheets closing in one update give the entry back once', async () => {
        const [a, setA] = createSignal(true);
        const [b, setB] = createSignal(true);
        const dispose = createRoot((dispose) => {
            closeOnBack(a, () => setA(false));
            closeOnBack(b, () => setB(false));
            return dispose;
        });
        // Hai tấm dùng chung một mục lịch sử.
        expect(stack).toHaveLength(2);
        batch(() => {
            setA(false);
            setB(false);
        });
        await settle();
        expect(history.back).toHaveBeenCalledTimes(1);
        expect(stack).toEqual([null]);
        dispose();
    });

    it('a failed push still opens and closes the sheet, with no history entry', async () => {
        vi.mocked(history.pushState).mockImplementationOnce(() => {
            throw new Error('rate limited');
        });
        const [open, setOpen] = createSignal(true);
        const closed = vi.fn(() => setOpen(false));
        const failed = createRoot((dispose) => {
            closeOnBack(open, closed);
            return dispose;
        });
        expect(stack).toEqual([null]);
        // Effect không dừng giữa chừng: tấm vẫn lắng nghe `popstate` và có dọn dẹp.
        window.dispatchEvent(new PopStateEvent('popstate'));
        expect(closed).toHaveBeenCalledTimes(1);
        await settle();
        // Không có mục của tấm: đóng thì không lùi lịch sử.
        expect(history.back).not.toHaveBeenCalled();
        failed();
        // Tấm sau vẫn đẩy được mục của nó: số đếm đã về 0.
        const [next, setNext] = createSignal(true);
        const dispose = createRoot((dispose) => {
            closeOnBack(next, () => setNext(false));
            return dispose;
        });
        expect(stack).toHaveLength(2);
        dispose();
        await settle();
        expect(stack).toEqual([null]);
    });
});
