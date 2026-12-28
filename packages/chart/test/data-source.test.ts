import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { BarSeriesStore, InvalidBarError } from '../src/data/series-store.js';
import { HistoryLoader, type ChartDataSource } from '../src/data/data-source.js';
import { TimeScale } from '../src/scales/time-scale.js';
import type { Bar } from '../src/types.js';
import { ONE_DAY_MS, makeBars } from './helpers/fixtures.js';

const PAGE_SIZE = 200;
const BASE = { instrumentId: 'VN30', timeframe: '1D' } as const;

/** Bars immediately older than `before`, ending one step earlier. */
function olderThan(before: Bar, count: number): Bar[] {
    return makeBars(count, { startTime: before.time - count * ONE_DAY_MS, seed: 11 });
}

describe('BarSeriesStore.prepend', () => {
    let store: BarSeriesStore;

    beforeEach(() => {
        store = new BarSeriesStore();
        store.setData(makeBars(50, { startTime: Date.UTC(2026, 5, 1) }));
    });

    it('adds older bars before the existing ones', () => {
        const older = olderThan(store.at(0)!, 10);
        store.prepend(older);
        expect(store.length).toBe(60);
        expect(store.at(0)).toEqual(older[0]);
    });

    it('keeps the series strictly increasing', () => {
        store.prepend(olderThan(store.at(0)!, 10));
        for (let i = 1; i < store.length; i += 1) {
            expect(store.at(i)!.time).toBeGreaterThan(store.at(i - 1)!.time);
        }
    });

    it('rejects a page that overlaps the oldest loaded bar', () => {
        const oldest = store.at(0)!;
        const overlapping = [...olderThan(oldest, 5), oldest];
        expect(() => store.prepend(overlapping)).toThrow(InvalidBarError);
    });

    it('rejects a page that post-dates the oldest loaded bar', () => {
        const newer = makeBars(5, { startTime: store.at(49)!.time + ONE_DAY_MS });
        expect(() => store.prepend(newer)).toThrow(InvalidBarError);
    });

    it('rejects an invalid bar inside the page', () => {
        const older = olderThan(store.at(0)!, 5);
        older[2] = { ...older[2]!, high: NaN };
        expect(() => store.prepend(older)).toThrow(/high/);
    });

    it('leaves the series untouched when the page is rejected', () => {
        expect(() => store.prepend([store.at(0)!])).toThrow();
        expect(store.length).toBe(50);
    });

    it('accepts an empty page as a no-op', () => {
        store.prepend([]);
        expect(store.length).toBe(50);
    });

    it('prepends into an empty store', () => {
        const empty = new BarSeriesStore();
        empty.prepend(makeBars(5));
        expect(empty.length).toBe(5);
    });
});

describe('HistoryLoader', () => {
    let store: BarSeriesStore;
    let timeScale: TimeScale;
    let source: { loadHistory: Mock<ChartDataSource['loadHistory']> };
    let onLoaded: Mock<() => void>;
    let onStateChange: Mock<() => void>;
    let loader: HistoryLoader;

    function makeLoader(): HistoryLoader {
        return new HistoryLoader(source, BASE, PAGE_SIZE, {
            store,
            timeScale,
            onLoaded,
            onStateChange,
        });
    }

    beforeEach(() => {
        store = new BarSeriesStore();
        store.setData(makeBars(500, { startTime: Date.UTC(2026, 5, 1) }));

        timeScale = new TimeScale();
        timeScale.setWidth(900);
        timeScale.setVisibleLogicalRange({ from: 300, to: 400 });

        onLoaded = vi.fn<() => void>();
        onStateChange = vi.fn<() => void>();
        source = { loadHistory: vi.fn(async () => olderThan(store.at(0)!, PAGE_SIZE)) };
        loader = makeLoader();
    });

    describe('triggering', () => {
        it('does not request while the visible range is far from the left edge', async () => {
            await loader.maybeLoadOlder();
            expect(source.loadHistory).not.toHaveBeenCalled();
        });

        it('requests older bars when panning near the left edge', async () => {
            timeScale.setVisibleLogicalRange({ from: 10, to: 110 });
            await loader.maybeLoadOlder();
            expect(source.loadHistory).toHaveBeenCalledTimes(1);
        });

        it('does not prefetch a page larger than what is held while a screen of headroom remains', async () => {
            // Trang đầu nhỏ (500 nến), các trang sau lớn (1.500): nửa trang là 750 nến, lớn hơn cả
            // lịch sử đang có, nên ngưỡng nửa trang tải trang thứ hai ngay sau khung đầu tiên.
            loader = new HistoryLoader(source, BASE, 1500, {
                store,
                timeScale,
                onLoaded,
                onStateChange,
            });
            timeScale.setVisibleLogicalRange({ from: 380, to: 500 });
            await loader.maybeLoadOlder();
            expect(source.loadHistory).not.toHaveBeenCalled();
            timeScale.setVisibleLogicalRange({ from: 100, to: 220 });
            await loader.maybeLoadOlder();
            expect(source.loadHistory).toHaveBeenCalledTimes(1);
        });

        it('keeps half a page of headroom once more than a page is held', async () => {
            store.setData(makeBars(2000, { startTime: Date.UTC(2026, 5, 1) }));
            loader = new HistoryLoader(source, BASE, 1500, {
                store,
                timeScale,
                onLoaded,
                onStateChange,
            });
            // 700 nến tới mép trái, khung 120 nến: còn dưới nửa trang (750) thì tải tiếp.
            timeScale.setVisibleLogicalRange({ from: 700, to: 820 });
            await loader.maybeLoadOlder();
            expect(source.loadHistory).toHaveBeenCalledTimes(1);
        });

        it('asks for bars older than the oldest it holds', async () => {
            const oldest = store.at(0)!.time;
            timeScale.setVisibleLogicalRange({ from: 10, to: 110 });
            await loader.maybeLoadOlder();
            expect(source.loadHistory).toHaveBeenCalledWith({
                instrumentId: 'VN30',
                timeframe: '1D',
                to: oldest,
                count: PAGE_SIZE,
            });
        });

        it('does nothing when the store is empty', async () => {
            store.setData([]);
            timeScale.setVisibleLogicalRange({ from: 0, to: 100 });
            await loader.maybeLoadOlder();
            expect(source.loadHistory).not.toHaveBeenCalled();
        });
    });

    describe('paging to a target (K-38)', () => {
        it('pages regardless of where the view is until the target is held', async () => {
            const target = store.at(0)!.time - 500 * ONE_DAY_MS;
            const outcome = await loader.loadUntil(() => store.at(0)!.time <= target, 20);
            expect(outcome).toBe('done');
            expect(source.loadHistory).toHaveBeenCalledTimes(3);
        });

        it('stops at the page cap', async () => {
            const outcome = await loader.loadUntil(() => false, 4);
            expect(outcome).toBe('capped');
            expect(source.loadHistory).toHaveBeenCalledTimes(4);
        });

        it('stops when the source has no more', async () => {
            source.loadHistory.mockResolvedValueOnce(olderThan(store.at(0)!, PAGE_SIZE));
            source.loadHistory.mockResolvedValue([]);
            expect(await loader.loadUntil(() => false, 20)).toBe('exhausted');
            expect(source.loadHistory).toHaveBeenCalledTimes(2);
            expect(loader.isExhausted()).toBe(true);
        });

        it('waits for a page already in flight rather than asking twice for it', async () => {
            timeScale.setVisibleLogicalRange({ from: 10, to: 110 });
            const automatic = loader.maybeLoadOlder();
            const oldest = store.at(0)!.time;
            await loader.loadUntil(() => store.at(0)!.time < oldest, 20);
            await automatic;
            expect(source.loadHistory).toHaveBeenCalledTimes(1);
        });

        it('does not wait for a page in flight when the target is already held', async () => {
            let release!: () => void;
            source.loadHistory.mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        release = () => resolve(olderThan(store.at(0)!, PAGE_SIZE));
                    }),
            );
            timeScale.setVisibleLogicalRange({ from: 10, to: 110 });
            const automatic = loader.maybeLoadOlder();
            // Trang tự tải còn đang bay; đích đã có sẵn thì xong ngay, không chờ trang ấy (mốc
            // thời gian của ô được đặt trước khi hình vẽ gắn vào, chứ không nhảy sau đó).
            const outcome = await Promise.race([
                loader.loadUntil(() => true, 20),
                new Promise((resolve) => setTimeout(() => resolve('waited'), 50)),
            ]);
            expect(outcome).toBe('done');
            release();
            await automatic;
            expect(source.loadHistory).toHaveBeenCalledTimes(1);
        });

        it('asks for no more pages once cancelled, even with one in flight', async () => {
            let release!: () => void;
            source.loadHistory.mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        release = () => resolve(olderThan(store.at(0)!, PAGE_SIZE));
                    }),
            );
            const paging = loader.loadUntil(() => false, 20);
            loader.cancel();
            release();
            await paging;
            expect(source.loadHistory).toHaveBeenCalledTimes(1);
        });

        it('survives a source that throws before its first await', async () => {
            source.loadHistory.mockImplementationOnce(() => {
                throw new Error('down');
            });
            expect(await loader.loadUntil(() => false, 20)).toBe('failed');
            loader.retry();
            expect(await loader.loadUntil(() => false, 1)).toBe('capped');
            expect(source.loadHistory).toHaveBeenCalledTimes(2);
        });
    });

    describe('in-flight handling', () => {
        it('does not request again while a request is in flight', async () => {
            let release: (bars: Bar[]) => void = () => {};
            source.loadHistory.mockImplementation(
                () =>
                    new Promise<Bar[]>((resolve) => {
                        release = resolve;
                    }),
            );
            timeScale.setVisibleLogicalRange({ from: 10, to: 110 });

            const first = loader.maybeLoadOlder();
            await loader.maybeLoadOlder();
            await loader.maybeLoadOlder();

            expect(source.loadHistory).toHaveBeenCalledTimes(1);
            release([]);
            await first;
        });

        it('drops overlapping requests rather than queuing them', async () => {
            timeScale.setVisibleLogicalRange({ from: 10, to: 110 });
            await Promise.all([
                loader.maybeLoadOlder(),
                loader.maybeLoadOlder(),
                loader.maybeLoadOlder(),
            ]);
            expect(source.loadHistory).toHaveBeenCalledTimes(1);
        });
    });

    describe('applying a page', () => {
        beforeEach(() => {
            timeScale.setVisibleLogicalRange({ from: 10, to: 110 });
        });

        it('prepends the loaded bars', async () => {
            await loader.maybeLoadOlder();
            expect(store.length).toBe(500 + PAGE_SIZE);
        });

        it('keeps the visible range anchored to the same bars', async () => {
            const anchorBefore = store.at(50)!;
            await loader.maybeLoadOlder();
            const range = timeScale.visibleLogicalRange();
            expect(range.from).toBeCloseTo(10 + PAGE_SIZE, 9);
            expect(range.to).toBeCloseTo(110 + PAGE_SIZE, 9);
            expect(store.at(50 + PAGE_SIZE)).toEqual(anchorBefore);
        });

        it('notifies that data arrived', async () => {
            await loader.maybeLoadOlder();
            expect(onLoaded).toHaveBeenCalledTimes(1);
        });

        it('does not immediately request again after prepending', async () => {
            await loader.maybeLoadOlder();
            await loader.maybeLoadOlder();
            expect(source.loadHistory).toHaveBeenCalledTimes(1);
        });
    });

    /** Loading state changes are reported as events, not sampled on a timer. */
    describe('announcing its state', () => {
        beforeEach(() => {
            timeScale.setVisibleLogicalRange({ from: 10, to: 110 });
        });

        it('says so when a load begins, before it finishes', async () => {
            let release: (bars: Bar[]) => void = () => {};
            source.loadHistory.mockImplementation(
                () =>
                    new Promise<Bar[]>((resolve) => {
                        release = resolve;
                    }),
            );

            const pending = loader.maybeLoadOlder();
            expect(onStateChange).toHaveBeenCalled();
            expect(loader.isLoading()).toBe(true);

            release([]);
            await pending;
        });

        it('says so again when the load ends', async () => {
            await loader.maybeLoadOlder();
            expect(onStateChange.mock.calls.length).toBeGreaterThanOrEqual(2);
            expect(loader.isLoading()).toBe(false);
        });

        it('says so when the load fails', async () => {
            source.loadHistory.mockRejectedValue(new Error('network down'));
            await loader.maybeLoadOlder();
            expect(onStateChange).toHaveBeenCalled();
            expect(loader.lastError()).not.toBeNull();
        });

        it('stays quiet when a trigger is dropped', async () => {
            // A dropped trigger (nothing changed) does not announce a state change.
            timeScale.setVisibleLogicalRange({ from: 300, to: 400 });
            await loader.maybeLoadOlder();
            expect(onStateChange).not.toHaveBeenCalled();
        });

        it('stays quiet when a retry has nothing to clear', () => {
            loader.retry();
            expect(onStateChange).not.toHaveBeenCalled();
        });

        it('announces a retry that clears a failure', async () => {
            source.loadHistory.mockRejectedValue(new Error('network down'));
            await loader.maybeLoadOlder();
            onStateChange.mockClear();
            loader.retry();
            expect(onStateChange).toHaveBeenCalledTimes(1);
        });
    });

    describe('exhaustion and failure', () => {
        beforeEach(() => {
            timeScale.setVisibleLogicalRange({ from: 10, to: 110 });
        });

        it('stops requesting once the source returns an empty page', async () => {
            source.loadHistory.mockResolvedValue([]);
            await loader.maybeLoadOlder();
            await loader.maybeLoadOlder();
            expect(source.loadHistory).toHaveBeenCalledTimes(1);
            expect(loader.isExhausted()).toBe(true);
        });

        it('a rejected load leaves existing data intact', async () => {
            source.loadHistory.mockRejectedValue(new Error('network down'));
            await loader.maybeLoadOlder();
            expect(store.length).toBe(500);
        });

        it('a rejected load does not retry in a loop', async () => {
            source.loadHistory.mockRejectedValue(new Error('network down'));
            await loader.maybeLoadOlder();
            await loader.maybeLoadOlder();
            await loader.maybeLoadOlder();
            expect(source.loadHistory).toHaveBeenCalledTimes(1);
        });

        it('reports the failure rather than swallowing it', async () => {
            const failure = new Error('network down');
            source.loadHistory.mockRejectedValue(failure);
            await loader.maybeLoadOlder();
            expect(loader.lastError()).toBe(failure);
        });

        it('retry clears the failure and allows another attempt', async () => {
            source.loadHistory.mockRejectedValueOnce(new Error('network down'));
            await loader.maybeLoadOlder();
            loader.retry();
            await loader.maybeLoadOlder();
            expect(source.loadHistory).toHaveBeenCalledTimes(2);
            expect(loader.lastError()).toBeNull();
        });

        it('a page that overlaps existing data is treated as a failure, not applied', async () => {
            source.loadHistory.mockResolvedValue([store.at(0)!]);
            await loader.maybeLoadOlder();
            expect(store.length).toBe(500);
            expect(loader.lastError()).toBeInstanceOf(InvalidBarError);
        });
    });
});
