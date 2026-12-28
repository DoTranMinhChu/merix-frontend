import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFreshnessWatch } from './freshness';

type Answer = { refreshedAt: string | null } | Error;

let answers: Answer[];
let doc: EventTarget & { visibilityState: DocumentVisibilityState };
let win: EventTarget;
const fetchStatus = vi.fn(async () => {
    const next = answers.shift() ?? { refreshedAt: 'A' };
    if (next instanceof Error) throw next;
    return next;
});
const onNewData = vi.fn();

const watch = () =>
    createFreshnessWatch({
        fetchStatus,
        onNewData,
        doc: doc as unknown as Document,
        win: win as unknown as Window,
    });
/** Chạy hết lời hứa đang chờ sau khi đồng hồ giả nhảy. */
const flush = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
    vi.useFakeTimers();
    answers = [];
    doc = Object.assign(new EventTarget(), { visibilityState: 'visible' as const });
    win = new EventTarget();
    fetchStatus.mockClear();
    onNewData.mockClear();
});
afterEach(() => vi.useRealTimers());

describe('createFreshnessWatch', () => {
    it('first answer is only remembered', async () => {
        answers = [{ refreshedAt: 'A' }, { refreshedAt: 'A' }];
        const w = watch();
        await flush();
        expect(fetchStatus).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(300_000);
        expect(fetchStatus).toHaveBeenCalledTimes(2);
        expect(onNewData).not.toHaveBeenCalled();
        w.dispose();
    });

    it('a new refreshedAt fires once', async () => {
        answers = [{ refreshedAt: 'A' }, { refreshedAt: 'B' }, { refreshedAt: 'B' }];
        const w = watch();
        await flush();
        await vi.advanceTimersByTimeAsync(300_000);
        expect(onNewData).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(300_000);
        expect(onNewData).toHaveBeenCalledTimes(1);
        // null không phải lần nạp mới.
        answers = [{ refreshedAt: null }];
        await vi.advanceTimersByTimeAsync(300_000);
        expect(onNewData).toHaveBeenCalledTimes(1);
        w.dispose();
        await vi.advanceTimersByTimeAsync(600_000);
        expect(fetchStatus).toHaveBeenCalledTimes(4);
    });

    it('hidden page does not poll', async () => {
        doc.visibilityState = 'hidden';
        const w = watch();
        await vi.advanceTimersByTimeAsync(900_000);
        expect(fetchStatus).not.toHaveBeenCalled();
        w.dispose();
    });

    it('coming back after a minute asks at once', async () => {
        const w = watch();
        await flush();
        expect(fetchStatus).toHaveBeenCalledTimes(1);
        doc.visibilityState = 'hidden';
        doc.dispatchEvent(new Event('visibilitychange'));
        // Quay lại sớm: chưa hỏi lại.
        await vi.advanceTimersByTimeAsync(30_000);
        doc.visibilityState = 'visible';
        doc.dispatchEvent(new Event('visibilitychange'));
        await flush();
        expect(fetchStatus).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(40_000);
        doc.dispatchEvent(new Event('visibilitychange'));
        await flush();
        expect(fetchStatus).toHaveBeenCalledTimes(2);
        // Có mạng lại cũng vậy.
        await vi.advanceTimersByTimeAsync(61_000);
        win.dispatchEvent(new Event('online'));
        await flush();
        expect(fetchStatus).toHaveBeenCalledTimes(3);
        w.dispose();
    });

    it('errors are quiet', async () => {
        answers = [new Error('offline'), { refreshedAt: 'A' }, { refreshedAt: 'B' }];
        const w = watch();
        await flush();
        // Lần đầu hỏng: lần trả lời đầu tiên (A) chỉ được ghi nhớ.
        await vi.advanceTimersByTimeAsync(300_000);
        expect(onNewData).not.toHaveBeenCalled();
        await vi.advanceTimersByTimeAsync(300_000);
        expect(onNewData).toHaveBeenCalledTimes(1);
        w.dispose();
    });
});
