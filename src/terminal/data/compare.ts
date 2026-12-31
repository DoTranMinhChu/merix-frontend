import type { Bar, IChart, ILineSeries, LinePoint } from '@merix/chart';
import { aggregateBars, periodStart, type ChartTimeframe } from '@merix/market';
import type { CompareReading } from '../chartCell';
import type { CompareEntry } from '../workspace/storage';
import { BASIS_CHANGED, dailyHistory, sessionsPerBar, type DailyHistory } from './merixBars';

/**
 * Giá đóng cửa của mã kia ở từng nến của biểu đồ. Ghép theo thời gian, không theo vị trí: tải lịch
 * sử cũ đánh số lại nến, và hai mã có thể nghỉ khác ngày. Thiếu nến thì lấy giá gần nhất trước đó;
 * null trước khi mã kia giao dịch.
 */
export function alignedCloses(
    main: readonly { readonly time: number }[],
    other: readonly Bar[],
): (number | null)[] {
    const out: (number | null)[] = [];
    let next = 0;
    let carried: number | null = null;
    for (const bar of main) {
        while (next < other.length && other[next]!.time <= bar.time) {
            carried = other[next]!.close;
            next += 1;
        }
        out.push(carried);
    }
    return out;
}

/**
 * Đưa giá đóng cửa về cùng gốc với giá của biểu đồ ở nến `from` (nến đầu đang thấy), để hai đường
 * bắt đầu cùng chỗ và trục phần trăm đọc cả hai từ một gốc.
 */
export function rebasedPoints(
    main: readonly Bar[],
    closes: readonly (number | null)[],
    from: number,
): LinePoint[] {
    let at = closes.findIndex((close, index) => index >= from && close !== null);
    // Đã cuộn quá nến cuối của mã kia: lấy gốc ở nến cuối nó có.
    if (at < 0) at = closes.findLastIndex((close) => close !== null);
    const base = closes[at];
    const price = main[at]?.close;
    // Gốc bằng 0 kéo mọi giá khác lên vô cực.
    if (base == null || base === 0 || price === undefined) return [];
    const scale = price / base;

    const points: LinePoint[] = [];
    closes.forEach((close, index) => {
        if (close !== null) points.push({ index, value: close * scale });
    });
    return points;
}

/** Nến cuối có thời gian `<= time`, -1 khi trước nến đầu. */
export function indexAtOrBefore(bars: readonly Bar[], time: number): number {
    let low = 0;
    let high = bars.length;
    while (low < high) {
        const mid = (low + high) >>> 1;
        if (bars[mid]!.time <= time) low = mid + 1;
        else high = mid;
    }
    return low - 1;
}

/**
 * Giá đóng cửa của mã so sánh ở nến gần nhất không sau `time`, và mức đổi so với giá đóng trước đó.
 * null trước nến đầu.
 */
export function compareReading(
    other: readonly Bar[],
    time: number,
): { readonly close: number; readonly percent: number | null } | null {
    const at = indexAtOrBefore(other, time);
    const bar = other[at];
    if (bar === undefined) return null;
    const previous = other[at - 1]?.close;
    return {
        close: bar.close,
        percent: previous === undefined || previous === 0 ? null : (bar.close / previous - 1) * 100,
    };
}

/** Không trùng màu mặc định của chỉ báo nào. */
export const COMPARE_COLOURS = ['#FF9800', '#E040FB', '#00BFA5', '#FFEB3B', '#C6FF00'] as const;

/**
 * Màu theo mã, không theo chỗ: gỡ mã đầu không đổi màu các mã còn lại. Lấy màu mã đã có trong
 * `before`, hoặc màu đầu tiên chưa ai dùng.
 */
export function compareColours(
    symbols: readonly string[],
    before: ReadonlyMap<string, string>,
): Map<string, string> {
    const out = new Map<string, string>();
    for (const symbol of symbols) {
        const kept = before.get(symbol);
        if (kept !== undefined) out.set(symbol, kept);
    }
    for (const symbol of symbols) {
        if (out.has(symbol)) continue;
        const taken = new Set(out.values());
        // Hết bảng màu thì dùng lại, màu cũ nhất trước.
        out.set(
            symbol,
            COMPARE_COLOURS.find((colour) => !taken.has(colour)) ??
                COMPARE_COLOURS[out.size % COMPARE_COLOURS.length]!,
        );
    }
    return out;
}

export type CompareStatus = 'loading' | 'ready' | 'error';

export interface CompareLayer {
    /** Cùng mã và khung của ô; mục trùng mã của ô không vẽ. */
    set(entries: readonly CompareEntry[], symbol: string, timeframe: ChartTimeframe): void;
    /** Theo thứ tự danh sách. */
    readout(index: number): CompareReading[];
    /** Phát lại: bỏ điểm sau nến `last` (null: không bỏ). */
    cutAfter(last: number | null): void;
    /** Hỏi lại các mã đã hỏng; đổi dữ liệu thì không. */
    retry(): void;
    dispose(): void;
}

interface Item {
    readonly symbol: string;
    hidden: boolean;
    history: DailyHistory;
    status: CompareStatus;
    readonly controller: AbortController;
    /** Ở từng nến của ô; null khi chưa có nến. */
    closes: (number | null)[] | null;
    line: ILineSeries | null;
}

/**
 * Mỗi mã có lịch sử ngày riêng, gộp theo khung của ô, tải tới khi phủ nến đầu của ô. Vẽ lại tối đa
 * một lần mỗi khung hình.
 */
export function createCompareLayer(
    chart: IChart,
    onStatus: (status: ReadonlyMap<string, CompareStatus>) => void,
): CompareLayer {
    const items = new Map<string, Item>();
    let colours = new Map<string, string>();
    let timeframe: ChartTimeframe = '1D';
    /** Mã của ô ở lần `set` trước. */
    let owner = '';
    let main: readonly Bar[] = [];
    /** Nến đã đổi: tính lại `closes` trước lần đọc kế tiếp. */
    let dirty = true;
    /** Có gì đổi ngoài khoảng nhìn: lần vẽ tới phải vẽ dù mép trái không đổi. */
    let stale = true;
    let drawnFrom = -1;
    let last: number | null = null;
    let frame: number | null = null;

    let told = '';
    /** `always`: báo cả khi trạng thái không đổi, sau lần vẽ (phần trăm đổi theo khung nhìn). */
    const tell = (always = false) => {
        const now = [...items].map(([symbol, it]) => `${symbol}:${it.status}`).join();
        if (now === told && !always) return;
        told = now;
        onStatus(new Map([...items].map(([symbol, it]) => [symbol, it.status])));
    };
    const firstVisible = () => Math.max(0, Math.ceil(chart.timeScale().visibleLogicalRange().from));
    const cut = (closes: (number | null)[]) => (last === null ? closes : closes.slice(0, last + 1));
    // Danh sách rỗng thì không chép nến, không vẽ, không báo.
    const fresh = () => {
        if (!dirty || items.size === 0) return;
        dirty = false;
        stale = true;
        main = chart.bars();
        // Canh theo ngày mở đầu nhóm, không theo `time` của nến: mã nghỉ phiên đầu nhóm thì nến của
        // nó mang phiên sau đó, và sẽ bị coi là sau nến cùng nhóm của mã kia.
        const byPeriod = <T extends Bar>(bars: readonly T[]) =>
            bars.map((bar) => ({ ...bar, time: periodStart(bar.time, timeframe) }));
        const at = byPeriod(main);
        for (const it of items.values())
            it.closes =
                it.status === 'ready'
                    ? alignedCloses(at, byPeriod(aggregateBars(it.history.bars(), timeframe)))
                    : null;
    };
    const draw = () => {
        frame = null;
        if (items.size === 0) return;
        fresh();
        const from = firstVisible();
        if (!stale && from === drawnFrom) return;
        stale = false;
        drawnFrom = from;
        for (const it of items.values())
            if (it.line && it.closes) it.line.setPoints(rebasedPoints(main, cut(it.closes), from));
        // Phần trăm của dòng chú giải tính từ đầu khung nhìn: báo để ô đọc lại.
        tell(true);
    };
    const schedule = () => {
        frame ??= requestAnimationFrame(draw);
    };
    /** Đường có mặt khi mã đã tải và không ẩn; ẩn hay lỗi thì gỡ hẳn đường. */
    const showLine = (it: Item) => {
        const wanted = it.status === 'ready' && !it.hidden;
        if (wanted && !it.line) {
            it.line = chart.addLineSeries({
                style: { color: colours.get(it.symbol)!, lineWidth: 1.5 },
            });
            it.line.setAxisLabel('level');
            stale = true;
            schedule();
        } else if (!wanted && it.line) {
            it.line.remove();
            it.line = null;
        }
    };
    const load = async (it: Item) => {
        const first = chart.barAt(0)?.time;
        if (first === undefined) return;
        // Chỉ thay sau khi bản mới đã tải: trong lúc chờ, đường vẫn vẽ theo bản cũ thay vì chớp
        // tắt.
        const history = dailyHistory(it.symbol);
        try {
            // Đủ một nến trước nến đầu của ô, để nhóm chứa nến đầu không thiếu phiên.
            await history.ensure(first, sessionsPerBar(timeframe), it.controller.signal);
        } catch (error) {
            if (it.controller.signal.aborted || items.get(it.symbol) !== it) return;
            // Giá tính lại giữa hai trang: lịch sử cũ đã bị bỏ, tải lại từ đầu.
            if ((error as { code?: unknown } | null)?.code === BASIS_CHANGED) return load(it);
            if (it.status !== 'error') {
                it.status = 'error';
                showLine(it);
                tell();
            }
            return;
        }
        if (items.get(it.symbol) !== it) return;
        it.history = history;
        const was = it.status;
        it.status = 'ready';
        dirty = true;
        showLine(it);
        schedule();
        if (was !== 'ready') tell();
    };

    /** Lịch sử ngày không giữ lượt hỏng, nên mỗi lần gọi là một yêu cầu mới. */
    const retry = () => {
        for (const it of items.values())
            if (it.status === 'error') {
                it.status = 'loading';
                void load(it);
            }
        tell();
    };
    // Ô nối trang cũ hay thay nến: mã so sánh tải theo, rồi tính lại. Mã đã hỏng thì không: mỗi
    // bước phát lại cũng đổi dữ liệu, hỏi lại mỗi bước là dội API.
    const offData = chart.subscribeDataChange(() => {
        dirty = true;
        for (const it of items.values()) if (it.status !== 'error') void load(it);
        schedule();
    });
    const offView = chart.timeScale().onChange(schedule);

    return {
        set(entries, symbol, nextTimeframe) {
            // Ô đổi mã hay khung: mã đã hỏng được hỏi lại.
            const moved = symbol !== owner || nextTimeframe !== timeframe;
            owner = symbol;
            const wanted = entries.filter((entry) => entry.symbol !== symbol);
            const keep = new Set(wanted.map((entry) => entry.symbol));
            for (const [key, it] of items)
                if (!keep.has(key)) {
                    it.controller.abort();
                    it.line?.remove();
                    items.delete(key);
                }
            colours = compareColours([...keep], colours);
            if (nextTimeframe !== timeframe) dirty = true;
            timeframe = nextTimeframe;
            // Theo thứ tự danh sách: dựng lại Map giữ mục cũ.
            const before = new Map(items);
            items.clear();
            for (const entry of wanted) {
                let it = before.get(entry.symbol);
                if (!it) {
                    it = {
                        symbol: entry.symbol,
                        hidden: false,
                        history: dailyHistory(entry.symbol),
                        status: 'loading',
                        controller: new AbortController(),
                        closes: null,
                        line: null,
                    };
                    void load(it);
                }
                it.hidden = entry.hidden === true;
                items.set(entry.symbol, it);
                showLine(it);
            }
            if (moved) retry();
            else tell();
        },
        retry,
        readout(index) {
            fresh();
            const from = firstVisible();
            return [...items.values()].map((it) => {
                const closes = it.closes ? cut(it.closes) : [];
                const close = closes[index] ?? null;
                // Gốc như `rebasedPoints`: giá đầu tiên từ mép trái khung nhìn, không có thì giá
                // cuối.
                let base: number | null = null;
                for (let i = from; base === null && i < closes.length; i++) base = closes[i]!;
                base ??= closes.findLast((each) => each !== null) ?? null;
                return {
                    symbol: it.symbol,
                    color: colours.get(it.symbol)!,
                    close,
                    percent: close !== null && base ? (close / base - 1) * 100 : null,
                    hidden: it.hidden,
                    error: it.status === 'error',
                };
            });
        },
        cutAfter(index) {
            last = index;
            stale = true;
            schedule();
        },
        dispose() {
            if (frame !== null) cancelAnimationFrame(frame);
            offData();
            offView();
            for (const it of items.values()) {
                it.controller.abort();
                it.line?.remove();
            }
            items.clear();
        },
    };
}
