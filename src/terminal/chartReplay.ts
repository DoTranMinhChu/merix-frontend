/** Phát lại của một ô: chụp mảng nến đang vẽ rồi chỉ vẽ tới con trỏ. */
import type { Bar, IChart, ICandlestickSeries } from '@merix/chart';

/** Chỉ số cuối có `timeAt(i) <= time` trong dãy tăng dần (tìm nhị phân); -1 khi không có. */
export function lastAtOrBefore(count: number, timeAt: (i: number) => number, time: number): number {
    let found = -1;
    for (let lo = 0, hi = count - 1; lo <= hi;) {
        const mid = (lo + hi) >> 1;
        if (timeAt(mid) <= time) {
            found = mid;
            lo = mid + 1;
        } else hi = mid - 1;
    }
    return found;
}

/** Nến của lượt nạp đang vẽ. */
export interface DrawnShape<B extends Bar = Bar> {
    /** Nến thật đã gộp theo khung dưới một kiểu biến đổi; null với kiểu `regular`. */
    readonly real: readonly B[] | null;
    /** Nến vẽ khi chỉ biết `count` phiên thật đầu; null: phát lại cắt nến vẽ. */
    readonly drawnUpTo: ((count: number) => Bar[]) | null;
}

export interface ReplayHost {
    shape(): DrawnShape;
    barIndexAt(time: number): number;
    /** Đổi nến mà không báo khung nhìn cho ô liên kết. */
    silently(run: () => void): void;
    /** Nến thật dưới nến vẽ đã đổi theo con trỏ. */
    showReal(): void;
    /** Bỏ kết quả chỉ báo đang giữ: chúng đã biết các nến sau con trỏ. */
    forgetIndicators(): void;
    /** Mã so sánh bỏ điểm sau nến vẽ `last`; null: hiện lại hết. */
    cutCompare(last: number | null): void;
}

interface Running {
    readonly bars: readonly Bar[];
    /** Số bước đang hiện. */
    cursor: number;
    /** Có lần nạp lại xin trong lúc phát lại. */
    deferred: boolean;
}

export function createReplay(chart: IChart, series: ICandlestickSeries, host: ReplayHost) {
    let running: Running | null = null;

    /**
     * Bước của phát lại: phiên thật khi nến vẽ được dựng lại mỗi bước, không thì nến vẽ đã chụp. null:
     * chưa phát lại, đọc nến đang vẽ.
     */
    const units = (): readonly Bar[] | null => {
        const { drawnUpTo, real } = host.shape();
        return drawnUpTo && real ? real : (running?.bars ?? null);
    };
    const total = () => units()?.length ?? chart.barCount();
    const countAt = (index: number) => Math.min(Math.max(Math.trunc(index), 0), total() - 1) + 1;
    /** Vẽ `bars` thay nến đang có, giữ khoảng nhìn theo chỉ số. */
    const redraw = (bars: readonly Bar[]) => {
        const view = chart.timeScale().visibleLogicalRange();
        host.silently(() => {
            series.setData(bars);
            chart.timeScale().setVisibleLogicalRange(view);
        });
        host.showReal();
    };
    /** Vẽ tới `count` bước đầu; `step`: tiến đúng một bước từ chỗ đang đứng. */
    const showUpTo = (now: Running, count: number, step: boolean) => {
        // Đọc trước khi vẽ thêm: đang ở nến mới nhất thì khung đi theo.
        const following = step && chart.isAtRealtime();
        const { drawnUpTo, real } = host.shape();
        now.cursor = count;
        if (drawnUpTo) redraw(drawnUpTo(count));
        else if (step) {
            series.update(now.bars[count - 1]!);
            if (real) host.showReal();
        } else redraw(now.bars.slice(0, count));
        // Theo nến vẽ, không theo bước: hai số này khác nhau khi mỗi bước là một phiên.
        host.cutCompare(chart.barCount() - 1);
        if (following) host.silently(() => chart.scrollToRealtime());
    };

    return {
        isOn: () => running !== null,
        /** Số bước đang hiện; null khi không phát lại. */
        shown: () => running?.cursor ?? null,
        /** Thời gian của bước ngay sau con trỏ; `Infinity` khi không có. */
        nextTime: () => (running && units()?.[running.cursor]?.time) ?? Infinity,
        total,
        timeAt: (index: number): number | null => {
            const list = units();
            return (list ? list[index] : chart.barAt(index))?.time ?? null;
        },
        indexAt(time: number): number {
            const list = units();
            return list
                ? lastAtOrBefore(list.length, (j) => list[j]!.time, time)
                : host.barIndexAt(time);
        },
        start(index: number): void {
            running = { bars: chart.bars(), cursor: 0, deferred: false };
            // Gỡ nguồn thì engine cũng bỏ lượt đặt khung đang chờ trang.
            chart.setDataSource(null);
            host.forgetIndicators();
            showUpTo(running, countAt(index), false);
        },
        to(index: number): void {
            if (!running || !Number.isFinite(index)) return;
            const { cursor } = running;
            const count = countAt(index);
            // Lùi về: nến cuối của Kagi, Renko có thể giữ nguyên giờ mà chỉ lùi giá, nên lớp chỉ báo
            // không tự nhận ra kết quả đang có đã cũ.
            if (count < cursor) host.forgetIndicators();
            if (count !== cursor) showUpTo(running, count, count === cursor + 1);
        },
        /** Nạp lại lúc này sẽ lộ nến sau con trỏ và đánh số lại bước: `true` khi đã hoãn tới lúc thoát. */
        deferReload(): boolean {
            if (!running) return false;
            running.deferred = true;
            return true;
        },
        /** Vẽ lại đủ nến. null khi không phát lại; `reload`: có lần nạp lại đã hoãn. */
        stop(): { reload: boolean } | null {
            if (!running) return null;
            const { bars, deferred } = running;
            running = null;
            redraw(bars);
            host.cutCompare(null);
            return { reload: deferred };
        },
    };
}
