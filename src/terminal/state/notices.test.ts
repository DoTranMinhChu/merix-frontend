import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createRoot } from 'solid-js';
import { createNotices, NOTICE_MS } from './notices';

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

    it('a notice can carry an action; the same notice again takes the newer one', () => {
        withNotices((n) => {
            const first = { labelKey: 'toast.undo' as const, run: vi.fn() };
            const second = { labelKey: 'toast.undo' as const, run: vi.fn() };
            n.push('drawing.cleared', { count: 2 }, first);
            expect(n.list()[0]!.action).toBe(first);
            n.push('drawing.cleared', { count: 2 }, second);
            expect(n.list()).toHaveLength(1);
            expect(n.list()[0]!.action).toBe(second);
            n.push('drawing.notSaved');
            expect(n.list()[1]!.action).toBeUndefined();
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
