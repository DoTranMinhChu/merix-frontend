import type { BarSeriesStore } from './series-store.js';
import type { TimeScale } from '../scales/time-scale.js';
import type { Bar, EpochMs } from '../types.js';

export interface HistoryRequest {
    readonly instrumentId: string;
    readonly timeframe: string;
    /** Exclusive upper bound: return bars strictly older than this. */
    readonly to: EpochMs;
    readonly count: number;
}

/**
 * How the chart asks for history.
 *
 * This interface is the whole reason the package can stay provider-neutral:
 * the chart declares what it needs and the application supplies it, so no
 * market-data SDK ever enters the chart package. The demo implements it over
 * generated fixtures; production implements it over the firm's feed.
 */
export interface ChartDataSource {
    loadHistory(request: HistoryRequest): Promise<readonly Bar[]>;
}

export type HistoryBase = Omit<HistoryRequest, 'to' | 'count'>;

/** How a `loadUntil` ended. */
export type LoadOutcome = 'done' | 'exhausted' | 'capped' | 'failed';

export interface HistoryLoaderDeps {
    readonly store: BarSeriesStore;
    readonly timeScale: TimeScale;
    readonly onLoaded: () => void;
    /**
     * Called whenever loading, exhaustion or failure changes.
     *
     * Required rather than optional: a reader waiting on a page has to be told
     * they are waiting, and a notification a caller can forget to ask for is a
     * spinner that silently never appears.
     */
    readonly onStateChange: () => void;
}

/**
 * Loads older history as the user pans toward the start of the series.
 *
 * One request at a time, and overlapping triggers are **dropped rather than
 * queued**: panning fires continuously, and a queue would turn one gesture into
 * a burst of identical requests arriving after the user has stopped caring.
 *
 * Failure stops automatic loading instead of retrying. A provider that is down
 * would otherwise be hammered once per pointer move, and the user would see
 * nothing either way; `retry()` makes resuming an explicit act.
 */
export class HistoryLoader {
    readonly #source: ChartDataSource;
    readonly #base: HistoryBase;
    readonly #pageSize: number;
    readonly #deps: HistoryLoaderDeps;
    #inFlight = false;
    /** The page being fetched, for a caller that has to wait for it. */
    #current: Promise<void> | null = null;
    #exhausted = false;
    #lastError: Error | null = null;
    #cancelled = false;

    constructor(
        source: ChartDataSource,
        base: HistoryBase,
        pageSize: number,
        deps: HistoryLoaderDeps,
    ) {
        this.#source = source;
        this.#base = base;
        this.#pageSize = pageSize;
        this.#deps = deps;
    }

    isLoading(): boolean {
        return this.#inFlight;
    }

    /** True once the source has reported that no older bars exist. */
    isExhausted(): boolean {
        return this.#exhausted;
    }

    lastError(): Error | null {
        return this.#lastError;
    }

    /** Clear a recorded failure and allow automatic loading to resume. */
    retry(): void {
        // Nothing to clear is nothing to announce: a panel that re-rendered on
        // an idle retry would re-render for no reason a reader could see.
        if (this.#lastError === null && !this.#exhausted) return;
        this.#lastError = null;
        this.#exhausted = false;
        this.#deps.onStateChange();
    }

    /** Drop whatever page is still on its way, and load nothing more. */
    cancel(): void {
        this.#cancelled = true;
    }

    /** Load another page if the visible window has come close to the oldest bar held. */
    async maybeLoadOlder(): Promise<void> {
        if (this.#cancelled || this.#inFlight || this.#exhausted || this.#lastError !== null)
            return;
        if (this.#deps.store.at(0) === undefined) return;

        // Half a page of headroom: far enough ahead that the page usually lands
        // before the user reaches the edge, close enough not to prefetch forever.
        // Capped at half of what is held, or one screen if that is more: a small
        // first page under a large page size would otherwise sit inside the
        // headroom and fetch the second page at once. Once the store is large the
        // cap is the half page again, so a fling through history keeps it.
        const { from, to } = this.#deps.timeScale.visibleLogicalRange();
        const held = this.#deps.store.length;
        if (from > Math.min(this.#pageSize / 2, Math.max(to - from, held / 2))) return;

        await this.#loadPage();
    }

    /**
     * Page older history until `done` says enough is held, the source has no
     * more, a page fails, or `maxPages` have been asked for — whichever comes
     * first. For a jump to a date, a range preset or Home, which need bars the
     * reader has not panned to. Says which of those it was: `"done"` when
     * `done` was met, `"exhausted"` when the source has nothing older,
     * `"capped"` at the page limit, `"failed"` when a page failed.
     *
     * A page already in flight is waited for rather than doubled.
     */
    async loadUntil(done: () => boolean, maxPages: number): Promise<LoadOutcome> {
        for (let pages = 0; ;) {
            // Nguồn đã bị gỡ: không xin thêm trang nào (lệnh đi tới của biểu đồ đã bị thay).
            if (this.#cancelled) return 'exhausted';
            // Đủ rồi thì xong ngay, không chờ trang tự tải đang bay: trang ấy tới sau vẫn giữ
            // nguyên khung nhìn (`shiftBy`), còn chờ nó thì mốc thời gian nhảy sau khi ô đã dùng được.
            if (done()) return 'done';
            if (this.#current !== null) {
                await this.#current;
                continue;
            }
            if (this.#exhausted) return 'exhausted';
            if (this.#lastError !== null) return 'failed';
            if (pages >= maxPages) return 'capped';
            pages += 1;
            await this.#loadPage();
        }
    }

    /** One page older than the oldest bar held. */
    #loadPage(): Promise<void> {
        if (this.#current !== null) return this.#current;
        const oldest = this.#deps.store.at(0);
        if (oldest === undefined) return Promise.resolve();

        this.#inFlight = true;
        this.#deps.onStateChange();
        const run = async (): Promise<void> => {
            try {
                const page = await this.#source.loadHistory({
                    ...this.#base,
                    to: oldest.time,
                    count: this.#pageSize,
                });

                // Detached while it was on its way: the chart has moved on.
                if (this.#cancelled) return;
                if (page.length === 0) {
                    this.#exhausted = true;
                    return;
                }

                this.#deps.store.prepend(page);
                // Renumbering the series would otherwise move the chart out from under
                // the user; shifting the window by the same amount keeps it still.
                this.#deps.timeScale.shiftBy(page.length, 'renumber');
                this.#deps.onLoaded();
            } catch (error) {
                this.#lastError = error instanceof Error ? error : new Error(String(error));
            } finally {
                this.#inFlight = false;
                this.#deps.onStateChange();
            }
        };
        const page = run();
        this.#current = page;
        // Cleared by the promise itself rather than inside it: a source that
        // throws before its first await would otherwise finish before it was
        // ever recorded, and leave a settled page standing in for every later one.
        void page.then(() => {
            if (this.#current === page) this.#current = null;
        });
        return page;
    }
}
