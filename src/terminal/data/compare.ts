/**
 * Dựa trên broker_intelligence `frontend/src/data/compare.ts` (`750b1eb`); đã sửa: import
 * `@merix/chart`, thêm `createCompareLayer` (phần mới, cuối file): lớp đường so sánh của một ô, nạp
 * chậm qua tuỳ chọn `compare` của `mountChartCell`. `compareReading` là bản chép BI mà MERIX chưa
 * dùng ngoài test chép theo: để lại cho lần dọn bản chép sau.
 */
import type { Bar, IChart, ILineSeries, LinePoint } from '@merix/chart';
import { aggregateBars, timeframeCount, timeframeUnit, type ChartTimeframe } from '@merix/market';
import type { CompareReading } from '../chartCell';
import type { CompareEntry } from '../workspace/storage';
import { BASIS_CHANGED, dailyHistory, sessionsPerBar, type DailyHistory } from './merixBars';

/**
 * A second instrument's closes at each of the chart's bars.
 *
 * Matched by time, never by position: loading older history renumbers every
 * bar, two exchanges do not keep the same holidays, and an instrument that
 * listed later has no history to draw. Where a bar is missing the last known
 * close is carried (the nearest earlier one): the alternative draws a cliff
 * down to nothing and back. Null before the other has traded at all.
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
 * The closes rebased onto the chart's price at bar `from` (the first visible
 * one), so the line starts where the candles do and a percentage axis reads
 * both from the same place.
 *
 * Two instruments on one axis is a lie unless somebody rebases them: VCB at
 * 90 and FPT at 130 drawn together says FPT is "higher", which is not a
 * thing a price can be. A comparison is about shape.
 */
export function rebasedPoints(
    main: readonly Bar[],
    closes: readonly (number | null)[],
    from: number,
): LinePoint[] {
    let at = closes.findIndex((close, index) => index >= from && close !== null);
    // Scrolled past the other's last bar: rebase on the last one it has.
    if (at < 0) at = closes.findLastIndex((close) => close !== null);
    const base = closes[at];
    const price = main[at]?.close;
    // A zero price would scale every other one to infinity, and an instrument
    // that was never worth anything is not a comparison.
    if (base == null || base === 0 || price === undefined) return [];
    const scale = price / base;

    const points: LinePoint[] = [];
    closes.forEach((close, index) => {
        if (close !== null) points.push({ index, value: close * scale });
    });
    return points;
}

/**
 * The last bar at or before `time`, or -1 before the first: where a chart
 * reads a time it has no bar at (another chart's crosshair, a holiday).
 */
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
 * What the compared instrument itself read at a time: its close at the
 * nearest bar at or before it, and the move from the close before that (the
 * same "Chg" every other readout shows). Null before its first bar.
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

/**
 * Colours for compared instruments, in the order they are added: orange,
 * magenta, teal, yellow, lime. None is an indicator's default, so a
 * comparison is never mistaken for the SMA beside it.
 */
export const COMPARE_COLOURS = ['#FF9800', '#E040FB', '#00BFA5', '#FFEB3B', '#C6FF00'] as const;

/**
 * Each comparison's colour, by symbol: the one it had in `before`, or the
 * first the others have not taken. Kept by symbol rather than by place, so
 * removing the first comparison does not recolour the rest (WP-08 M-4).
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
        // Past the palette's length a colour repeats, the oldest first.
        out.set(
            symbol,
            COMPARE_COLOURS.find((colour) => !taken.has(colour)) ??
                COMPARE_COLOURS[out.size % COMPARE_COLOURS.length]!,
        );
    }
    return out;
}

// --- Phần mới của MERIX: lớp so sánh của một ô.

/**
 * Khung `nD`: mốc cuối của từng nến chính, để giá so sánh là giá ngày cuối không sau mốc ấy. Nhóm
 * `nD` của mã so sánh tự đếm lùi từ phiên cuối của chính nó, nên lệch nhóm khi hai mã khác phiên
 * (tạm ngừng, niêm yết sau): giá của nhóm có thể sau nến chính, lộ tương lai khi phát lại. Nến có
 * nến kế: ngay trước nến kế. Nến cuối (đang phát lại thì nến kế chưa vẽ): phiên thứ `n` của nó trong
 * lịch sử ngày `sessions` của mã chính, không có thì chính thời gian của nến.
 * shortcut: nhóm cũ nhất có thể thiếu phiên, nên phát lại đúng ở nến đầu vẫn có thể đọc trước tới
 * n−1 phiên; nâng cấp khi nguồn trả kèm phiên cuối của từng nhóm.
 */
export function groupEnds(
    main: readonly Bar[],
    sessions: readonly Bar[],
    n: number,
): { time: number }[] {
    return main.map((bar, i) => {
        const next = main[i + 1];
        if (next) return { time: next.time - 1 };
        const start = indexAtOrBefore(sessions, bar.time);
        const end = start < 0 ? undefined : sessions[Math.min(start + n - 1, sessions.length - 1)];
        return { time: end?.time ?? bar.time };
    });
}

export type CompareStatus = 'loading' | 'ready' | 'error';

export interface CompareLayer {
    /** Danh sách so sánh của ô, cùng mã và khung của ô (mục trùng mã của ô không vẽ). */
    set(entries: readonly CompareEntry[], symbol: string, timeframe: ChartTimeframe): void;
    /** Dòng của mỗi mã ở nến `index` của ô, theo thứ tự danh sách. */
    readout(index: number): CompareReading[];
    /** Phát lại: bỏ điểm sau nến `last` (null: không bỏ). */
    cutAfter(last: number | null): void;
    /** Hỏi lại các mã đã hỏng (nạp lại, người dùng bấm lên biểu đồ); đổi dữ liệu thì không. */
    retry(): void;
    dispose(): void;
}

interface Item {
    readonly symbol: string;
    hidden: boolean;
    history: DailyHistory;
    status: CompareStatus;
    readonly controller: AbortController;
    /** Giá đóng cửa của mã ở từng nến của ô; null khi chưa có nến. */
    closes: (number | null)[] | null;
    line: ILineSeries | null;
}

/**
 * Mỗi mã so sánh có lịch sử ngày riêng, gộp theo khung của ô, tải tới khi phủ nến đầu của ô. Đường
 * vẽ lại tối đa một lần mỗi khung hình (rAF), khi khoảng nhìn hay dữ liệu đổi.
 */
export function createCompareLayer(
    chart: IChart,
    onStatus: (status: ReadonlyMap<string, CompareStatus>) => void,
    /** Lịch sử ngày của mã chính, cho mốc nhóm của khung `nD` (`groupEnds`). */
    sessions: () => readonly Bar[] = () => [],
): CompareLayer {
    const items = new Map<string, Item>();
    let colours = new Map<string, string>();
    let timeframe: ChartTimeframe = '1D';
    /** Mã của ô ở lần `set` trước. */
    let owner = '';
    let main: readonly Bar[] = [];
    /** Nến của ô hay của mã so sánh đã đổi: tính lại `closes` trước lần đọc kế tiếp. */
    let dirty = true;
    /** Có gì đổi ngoài khoảng nhìn: lần vẽ tới phải vẽ dù mép trái không đổi. */
    let stale = true;
    let drawnFrom = -1;
    let last: number | null = null;
    let frame: number | null = null;

    let told = '';
    /** Báo khi trạng thái đổi; `always`: sau lần vẽ (phần trăm đổi theo khung nhìn). */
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
        const n = timeframeUnit(timeframe) === 'D' ? timeframeCount(timeframe) : 1;
        // Khung `nD` canh theo phiên của mã chính; ngày và tuần/tháng (mốc lịch cố định, chung cho
        // hai mã) thì gộp mã so sánh theo khung.
        const ends = n > 1 ? groupEnds(main, sessions(), n) : null;
        for (const it of items.values())
            it.closes =
                it.status !== 'ready'
                    ? null
                    : ends
                      ? alignedCloses(ends, it.history.bars())
                      : alignedCloses(main, aggregateBars(it.history.bars(), timeframe));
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
            // Giá trị cuối luôn có nhãn màu của nó trên trục, như BI.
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
        // Bản mới khi lịch sử cũ đã bị bỏ (tự làm mới, giá tính lại). Chỉ thay sau khi bản mới đã
        // tải: trong lúc chờ, đường vẫn vẽ theo bản cũ thay vì chớp tắt.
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

    /** Hỏi lại mã đã hỏng: lịch sử ngày không giữ lượt hỏng, nên mỗi lần gọi là một yêu cầu mới. */
    const retry = () => {
        for (const it of items.values())
            if (it.status === 'error') {
                it.status = 'loading';
                void load(it);
            }
        tell();
    };
    // Ô nối trang cũ hay thay nến: mã so sánh tải theo, rồi tính lại. Mã đã hỏng thì không: mỗi bước
    // phát lại cũng đổi dữ liệu, hỏi lại mỗi bước là dội API. Nó chỉ được hỏi lại qua `retry`.
    const offData = chart.subscribeDataChange(() => {
        dirty = true;
        for (const it of items.values()) if (it.status !== 'error') void load(it);
        schedule();
    });
    const offView = chart.timeScale().onChange(schedule);

    return {
        set(entries, symbol, nextTimeframe) {
            // Ô đổi mã hay khung: mã đã hỏng được hỏi lại (lượt mới, khung mới).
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
                // Gốc như `rebasedPoints`: giá đầu tiên từ mép trái khung nhìn, không có thì giá cuối.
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
