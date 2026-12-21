import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoot } from 'solid-js';
import { createNotices, NOTICE_ACTION_MS, NOTICE_MS } from './notices';

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const withNotices = (fn: (n: ReturnType<typeof createNotices>) => void) =>
    createRoot((dispose) => {
        try {
            fn(createNotices());
        } finally {
            dispose();
        }
    });

describe('createNotices', () => {
    it('push, expire, dismiss', () => {
        withNotices((n) => {
            n.push('drawing.notSaved');
            n.push('watchlist.removed', { symbol: 'FPT' });
            expect(n.list().map((x) => x.key)).toEqual(['drawing.notSaved', 'watchlist.removed']);
            expect(n.list()[1]!.params).toEqual({ symbol: 'FPT' });
            n.dismiss(n.list()[1]!.id);
            expect(n.list().map((x) => x.key)).toEqual(['drawing.notSaved']);
            vi.advanceTimersByTime(NOTICE_MS);
            expect(n.list()).toEqual([]);
        });
    });

    it('a notice can carry an action; two such notices never merge', () => {
        withNotices((n) => {
            const first = { labelKey: 'toast.undo' as const, run: vi.fn() };
            const second = { labelKey: 'toast.undo' as const, run: vi.fn() };
            const a = n.push('drawing.cleared', { count: 2 }, first);
            const b = n.push('drawing.cleared', { count: 2 }, second);
            // Hai lần xoá (có thể trên hai ô) là hai nút hoàn tác riêng.
            expect(n.list().map((x) => [x.id, x.action])).toEqual([
                [a, first],
                [b, second],
            ]);
            n.push('drawing.notSaved');
            expect(n.list()[2]!.action).toBeUndefined();
        });
    });

    it('a notice with an action lasts 10 s; a hold stops every clock', () => {
        withNotices((n) => {
            n.push('drawing.notSaved');
            n.push('drawing.cleared', { count: 2 }, { labelKey: 'toast.undo', run: vi.fn() });
            vi.advanceTimersByTime(NOTICE_MS);
            expect(n.list().map((x) => x.key)).toEqual(['drawing.cleared']);
            vi.advanceTimersByTime(NOTICE_ACTION_MS - NOTICE_MS - 1);
            n.hold(true);
            vi.advanceTimersByTime(60_000);
            expect(n.list()).toHaveLength(1);
            // Thả ra thì đồng hồ chạy lại từ đầu, không tắt ngay dưới tay người đọc.
            n.hold(false);
            vi.advanceTimersByTime(NOTICE_ACTION_MS - 1);
            expect(n.list()).toHaveLength(1);
            vi.advanceTimersByTime(1);
            expect(n.list()).toEqual([]);
        });
    });

    it('an action hears once when its notice closes, by timer or by hand', () => {
        withNotices((n) => {
            const expired = vi.fn();
            const closed = vi.fn();
            n.push(
                'drawing.cleared',
                { count: 2 },
                { labelKey: 'toast.undo', run() {}, onClose: expired },
            );
            const id = n.push('drawing.clearedOne', undefined, {
                labelKey: 'toast.undo',
                run() {},
                onClose: closed,
            });
            n.dismiss(id);
            n.dismiss(id);
            expect(closed).toHaveBeenCalledOnce();
            expect(expired).not.toHaveBeenCalled();
            vi.advanceTimersByTime(NOTICE_ACTION_MS);
            expect(expired).toHaveBeenCalledOnce();
        });
    });

    it('the same notice again restarts its time instead of stacking', () => {
        withNotices((n) => {
            n.push('drawing.notSaved');
            vi.advanceTimersByTime(NOTICE_MS - 100);
            n.push('drawing.notSaved');
            expect(n.list()).toHaveLength(1);
            vi.advanceTimersByTime(200);
            expect(n.list()).toHaveLength(1);
            vi.advanceTimersByTime(NOTICE_MS);
            expect(n.list()).toEqual([]);
        });
    });
});
