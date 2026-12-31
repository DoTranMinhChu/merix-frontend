import type { BarSeriesStore } from './series-store.js';
import type { TimeScale } from '../scales/time-scale.js';
import type { Bar, EpochMs } from '../types.js';

export interface HistoryRequest {
    readonly instrumentId: string;
    readonly timeframe: string;
    /** Không gồm mốc này. */
    readonly to: EpochMs;
    readonly count: number;
}

export interface ChartDataSource {
    loadHistory(request: HistoryRequest): Promise<readonly Bar[]>;
}

export type HistoryBase = Omit<HistoryRequest, 'to' | 'count'>;

export type LoadOutcome = 'done' | 'exhausted' | 'capped' | 'failed';

export interface HistoryLoaderDeps {
    readonly store: BarSeriesStore;
    readonly timeScale: TimeScale;
    readonly onLoaded: () => void;
    /** Gọi mỗi khi trạng thái tải, hết lịch sử hay lỗi đổi. */
    readonly onStateChange: () => void;
}

/**
 * Mỗi lúc một trang; lần gọi chồng lên thì bỏ, không xếp hàng, vì cuộn gọi liên tục. Tải lỗi thì
 * ngừng tự tải cho tới `retry()`, kẻo mỗi lần rê chuột lại gọi nguồn đang hỏng.
 */
export class HistoryLoader {
    readonly #source: ChartDataSource;
    readonly #base: HistoryBase;
    readonly #pageSize: number;
    readonly #deps: HistoryLoaderDeps;
    #inFlight = false;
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

    isExhausted(): boolean {
        return this.#exhausted;
    }

    lastError(): Error | null {
        return this.#lastError;
    }

    retry(): void {
        // Không có gì để xoá thì không báo.
        if (this.#lastError === null && !this.#exhausted) return;
        this.#lastError = null;
        this.#exhausted = false;
        this.#deps.onStateChange();
    }

    cancel(): void {
        this.#cancelled = true;
    }

    async maybeLoadOlder(): Promise<void> {
        if (this.#cancelled || this.#inFlight || this.#exhausted || this.#lastError !== null)
            return;
        if (this.#deps.store.at(0) === undefined) return;

        // Tải trước nửa trang. Không quá nửa số nến đang giữ (hay một màn hình, nếu lớn hơn), kẻo
        // trang đầu nhỏ đã kéo theo ngay trang thứ hai.
        const { from, to } = this.#deps.timeScale.visibleLogicalRange();
        const held = this.#deps.store.length;
        if (from > Math.min(this.#pageSize / 2, Math.max(to - from, held / 2))) return;

        await this.#loadPage();
    }

    /**
     * Dừng khi `done`, hết nguồn, lỗi, hay đủ `maxPages` trang. Trang đang tải thì chờ, không xin
     * lại.
     */
    async loadUntil(done: () => boolean, maxPages: number): Promise<LoadOutcome> {
        for (let pages = 0; ;) {
            // Nguồn đã bị gỡ: không xin thêm trang.
            if (this.#cancelled) return 'exhausted';
            // Đủ rồi thì không chờ trang tự tải đang bay: nó tới sau vẫn giữ nguyên khung nhìn
            // (`shiftBy`).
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

                // Đã gỡ trong lúc chờ.
                if (this.#cancelled) return;
                if (page.length === 0) {
                    this.#exhausted = true;
                    return;
                }

                this.#deps.store.prepend(page);
                // Nối trước làm đổi chỉ số: dời khung nhìn cùng số nến để hình đứng yên.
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
        // Xoá từ ngoài promise: nguồn ném lỗi trước `await` đầu tiên thì promise xong trước cả khi
        // được ghi vào `#current`.
        void page.then(() => {
            if (this.#current === page) this.#current = null;
        });
        return page;
    }
}
