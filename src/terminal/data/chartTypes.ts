// Dựa trên broker_intelligence `frontend/src/data/chartTypes.ts` (`750b1eb`); đã sửa: đổi import
// sang `@merix/chart`, `ChartTypeSize` lấy từ kho của ô, thêm `transformBars`, `KEEPS_TIME` và
// `shapeHistory` (phần nạp của ô biểu đồ, để trang mã không tải nó). Các lớp `*Stream` và
// `SeriesStep` vẫn xuất như BI nhưng MERIX chưa dùng ngoài test chép theo (chỉ gọi hàm dựng cả dãy):
// để lại cho lần dọn bản chép sau.
import type { Bar } from '@merix/chart';
import { aggregateBars, type ChartTimeframe } from '@merix/market';
// Kho chỉ import kiểu: chunk nạp chậm này không kéo theo `storage`.
import type { ChartDataType, ChartTypeParams, ChartTypeSize } from '../workspace/storage';
import { asMerix, TRANSFORMED_BARS, type DailyHistory, type MerixBar } from './merixBars';

/**
 * Extended chart types.
 *
 * Each one answers a different question about the same series. Heikin Ashi
 * smooths the noise out of a trend without changing how many bars there
 * are. Renko, Kagi, Point & Figure and Line Break throw time away and draw
 * only price movement — a quiet week and a wild one produce a different
 * number of marks, which is the entire reason a desk reaches for one of
 * them instead of a plain candle.
 *
 * Every function here is a pure transformation: none of them invents a
 * price, and none of them knows what a chart or a canvas is. A `Bar[]` in,
 * a `Bar[]` out, built from nothing but the bars already on the chart.
 */

/**
 * Heikin Ashi.
 *
 * The close is the average of the bar's own O/H/L/C; the open is the
 * midpoint of the *previous* Heikin Ashi bar, which is what chains the
 * smoothing from one bar to the next rather than resetting it every time.
 * Same count, same times — the one extended type that is a drop-in
 * replacement for a plain candle.
 */
export function heikinAshi(bars: readonly Bar[]): Bar[] {
    const result: Bar[] = [];
    let previousOpen: number | null = null;
    let previousClose: number | null = null;

    for (const bar of bars) {
        const close = (bar.open + bar.high + bar.low + bar.close) / 4;
        const open: number =
            previousOpen === null || previousClose === null
                ? (bar.open + bar.close) / 2
                : (previousOpen + previousClose) / 2;

        result.push({
            time: bar.time,
            open,
            high: Math.max(bar.high, open, close),
            low: Math.min(bar.low, open, close),
            close,
            ...(bar.volume === undefined ? {} : { volume: bar.volume }),
            isClosed: bar.isClosed,
        });

        previousOpen = open;
        previousClose = close;
    }

    return result;
}

/**
 * Renko.
 *
 * A fixed box size; a brick for every box the close has actually crossed,
 * chained from where the last one left off. Reverses the moment price moves
 * a box the other way — the simpler of the two conventions this tool is
 * built under, chosen because a box-counted reversal needs the same box
 * size as the input and nothing else, while the "two boxes to reverse"
 * convention some platforms use is a second number this tool does not ask
 * the reader for.
 */
export function renko(bars: readonly Bar[], boxSize: number): Bar[] {
    if (!(boxSize > 0) || bars.length === 0) return [];

    const stream = new RenkoStream([], boxSize);
    const bricks: Bar[] = [];
    for (const bar of bars) bricks.push(...stream.next(bar));
    return bricks;
}

/**
 * A Renko brick, once drawn, never changes — unlike Heikin Ashi's open or a
 * Kagi line's own extent, there is no "forming" brick to revise, only
 * whether the latest close has crossed into a new one yet. That makes this
 * the simplest of the four streams: every call either emits nothing or
 * emits brand-new, already-closed bricks to append.
 *
 * A single revision can cross several boxes at once, which would give every
 * brick from it the exact same timestamp — refused outright by a series
 * store that requires strictly increasing times. Each brick after the first
 * is nudged one millisecond past the one before it instead.
 */
export class RenkoStream {
    #level = 0;
    #boxSize: number;
    #lastTime: number | null = null;
    #started = false;

    constructor(seedBars: readonly Bar[], boxSize: number) {
        this.#boxSize = boxSize;
        for (const bar of seedBars) this.next(bar);
    }

    #nextTime(time: number): number {
        const own = this.#lastTime !== null && time <= this.#lastTime ? this.#lastTime + 1 : time;
        this.#lastTime = own;
        return own;
    }

    /** Feed the next raw bar and get back zero or more newly committed bricks. */
    next(bar: Bar): Bar[] {
        if (!this.#started) {
            this.#started = true;
            this.#level = bar.close;
            return [];
        }

        const bricks: Bar[] = [];
        while (bar.close - this.#level >= this.#boxSize) {
            bricks.push({
                time: this.#nextTime(bar.time),
                open: this.#level,
                high: this.#level + this.#boxSize,
                low: this.#level,
                close: this.#level + this.#boxSize,
                isClosed: true,
            });
            this.#level += this.#boxSize;
        }
        while (this.#level - bar.close >= this.#boxSize) {
            bricks.push({
                time: this.#nextTime(bar.time),
                open: this.#level,
                high: this.#level,
                low: this.#level - this.#boxSize,
                close: this.#level - this.#boxSize,
                isClosed: true,
            });
            this.#level -= this.#boxSize;
        }
        return bricks;
    }
}

/**
 * Kagi.
 *
 * One line, extended while price keeps making new extremes in its own
 * direction; a new line only once price reverses by at least the given
 * amount from that extreme. The thick/thin "shoulder and waist" distinction
 * a full Kagi chart draws is not represented here — this gives the line
 * itself, which is what decides where each one starts and ends.
 */
export function kagi(bars: readonly Bar[], reversal: number): Bar[] {
    if (!(reversal > 0) || bars.length === 0) return [];

    const stream = new KagiStream([], reversal);
    const lines: Bar[] = [];
    for (const bar of bars) {
        const step = stream.next(bar);
        if (step.action === 'append') lines.push(step.bar);
        else lines[lines.length - 1] = step.bar;
    }
    return lines;
}

export interface SeriesStep {
    /** "append" when this is a brand-new bar; "update" when it revises the one already last. */
    readonly action: 'append' | 'update';
    readonly bar: Bar;
}

/**
 * The live half of Kagi.
 *
 * Unlike a Renko brick, a Kagi line keeps changing — its own extreme moves
 * every bar it is not reversed — so unlike {@link RenkoStream} this has a
 * "current" line to revise in place (`update`) and only starts a new one
 * (`append`) on an actual reversal. Each line is timestamped by the bar that
 * started it, not the one that confirmed it, which is what lets the still-
 * forming line's own time stay fixed while `update` revises everything else
 * about it — exactly the same `time`-stability a forming candle already
 * relies on.
 */
export class KagiStream {
    #lineStart = 0;
    #lineStartTime = 0;
    #extreme = 0;
    #rising = true;
    #reversal: number;
    #started = false;

    constructor(seedBars: readonly Bar[], reversal: number) {
        this.#reversal = reversal;
        for (const bar of seedBars) this.next(bar);
    }

    next(bar: Bar): SeriesStep {
        if (!this.#started) {
            this.#started = true;
            this.#lineStart = bar.close;
            this.#lineStartTime = bar.time;
            this.#extreme = bar.close;
            return {
                action: 'append',
                bar: makeLine(this.#lineStartTime, this.#lineStart, this.#extreme),
            };
        }

        let reversed = false;
        if (this.#rising) {
            if (bar.close > this.#extreme) {
                this.#extreme = bar.close;
            } else if (this.#extreme - bar.close >= this.#reversal) {
                this.#lineStart = this.#extreme;
                this.#lineStartTime = bar.time;
                this.#extreme = bar.close;
                this.#rising = false;
                reversed = true;
            }
        } else {
            if (bar.close < this.#extreme) {
                this.#extreme = bar.close;
            } else if (bar.close - this.#extreme >= this.#reversal) {
                this.#lineStart = this.#extreme;
                this.#lineStartTime = bar.time;
                this.#extreme = bar.close;
                this.#rising = true;
                reversed = true;
            }
        }

        return {
            action: reversed ? 'append' : 'update',
            bar: makeLine(this.#lineStartTime, this.#lineStart, this.#extreme),
        };
    }
}

/**
 * Point and Figure.
 *
 * One column per direction, X rising and O falling, moved by a fixed box
 * size and reversed only once price crosses back by the given number of
 * boxes. Represented one bar per column — open and close are the column's
 * start and end price — rather than the individual boxes a full P&F chart
 * marks, which a time-indexed bar series has no room to carry.
 */
export function pointAndFigure(
    bars: readonly Bar[],
    boxSize: number,
    reversalBoxes: number,
): Bar[] {
    if (!(boxSize > 0) || bars.length === 0) return [];

    const stream = new PointAndFigureStream([], boxSize, reversalBoxes);
    const columns: Bar[] = [];
    for (const bar of bars) {
        const step = stream.next(bar);
        if (step === null) continue;
        if (step.action === 'append') columns.push(step.bar);
        else columns[columns.length - 1] = step.bar;
    }
    return columns;
}

/**
 * The live half of Point and Figure.
 *
 * Nothing is shown at all until the price has moved a full box in some
 * direction — `next` returns `null` for exactly that stretch, matching the
 * batch transform's own "nothing happened yet" reading. Once a column has
 * started, it behaves like {@link KagiStream}'s line: `update` while it
 * keeps extending, `append` only on a confirmed reversal.
 */
export class PointAndFigureStream {
    #columnStart = 0;
    #columnStartTime = 0;
    #extreme = 0;
    #rising = true;
    #moved = false;
    #boxSize: number;
    #reversal: number;
    #started = false;

    constructor(seedBars: readonly Bar[], boxSize: number, reversalBoxes: number) {
        this.#boxSize = boxSize;
        this.#reversal = boxSize * Math.max(1, reversalBoxes);
        for (const bar of seedBars) this.next(bar);
    }

    next(bar: Bar): SeriesStep | null {
        if (!this.#started) {
            this.#started = true;
            this.#columnStart = bar.close;
            this.#columnStartTime = bar.time;
            this.#extreme = bar.close;
            return null;
        }

        const wasMoved = this.#moved;
        let reversed = false;

        if (this.#rising) {
            if (bar.close - this.#extreme >= this.#boxSize) {
                this.#extreme = boxFloor(bar.close, this.#boxSize);
                this.#moved = true;
            } else if (this.#extreme - bar.close >= this.#reversal) {
                this.#columnStart = this.#extreme;
                this.#columnStartTime = bar.time;
                this.#extreme = boxFloor(bar.close, this.#boxSize);
                this.#rising = false;
                this.#moved = true;
                reversed = true;
            }
        } else {
            if (this.#extreme - bar.close >= this.#boxSize) {
                this.#extreme = boxFloor(bar.close, this.#boxSize);
                this.#moved = true;
            } else if (bar.close - this.#extreme >= this.#reversal) {
                this.#columnStart = this.#extreme;
                this.#columnStartTime = bar.time;
                this.#extreme = boxFloor(bar.close, this.#boxSize);
                this.#rising = true;
                this.#moved = true;
                reversed = true;
            }
        }

        if (!this.#moved) return null;
        const column = makeLine(this.#columnStartTime, this.#columnStart, this.#extreme);
        if (!wasMoved) return { action: 'append', bar: column };
        return { action: reversed ? 'append' : 'update', bar: column };
    }
}

/**
 * N-line break.
 *
 * The first bar draws a line from its open to its close. After that, each
 * close beyond the latest line's end draws a new line of the same colour
 * from there; a close that turns back draws a reversal line only once it
 * passes the extreme of the last `lines` lines, the latest included,
 * starting from where the latest line began. Anything in between draws
 * nothing. Lines never change once drawn, and each comes from one bar, so
 * every line's time is its own bar's.
 */
export function lineBreak(bars: readonly Bar[], lines: number): Bar[] {
    const count = Math.round(lines);
    if (count < 1) return [];

    const result: Bar[] = [];
    for (const bar of bars) {
        const last = result.at(-1);
        if (last === undefined) {
            if (bar.close !== bar.open) result.push(makeLine(bar.time, bar.open, bar.close));
            continue;
        }
        const window = result.slice(-count);
        if (last.close > last.open) {
            if (bar.close > last.close) result.push(makeLine(bar.time, last.close, bar.close));
            else if (bar.close < Math.min(...window.map((line) => line.low))) {
                result.push(makeLine(bar.time, last.open, bar.close));
            }
        } else if (bar.close < last.close) {
            result.push(makeLine(bar.time, last.close, bar.close));
        } else if (bar.close > Math.max(...window.map((line) => line.high))) {
            result.push(makeLine(bar.time, last.open, bar.close));
        }
    }
    return result;
}

/**
 * Average true range over `length` bars (Wilder's smoothing), at the last
 * bar; null with fewer bars than that.
 */
export function averageTrueRange(bars: readonly Bar[], length = 14): number | null {
    if (length < 1 || bars.length < length + 1) return null;
    let atr = 0;
    for (let i = 1; i < bars.length; i += 1) {
        const bar = bars[i]!;
        const previous = bars[i - 1]!.close;
        const range = Math.max(
            bar.high - bar.low,
            Math.abs(bar.high - previous),
            Math.abs(bar.low - previous),
        );
        atr = i <= length ? atr + range / length : (atr * (length - 1) + range) / length;
    }
    return atr;
}

/**
 * A size in price, from the bars it will be applied to: computed once when
 * the chart is built, so a forming bar cannot resize every brick under it.
 *
 * shortcut: percent is of the latest close, not of each line's own extreme;
 * make it per-line if anyone reads Kagi over a history that doubled.
 */
export function resolveSize(size: ChartTypeSize, bars: readonly Bar[]): number {
    switch (size.kind) {
        case 'atr':
            return averageTrueRange(bars, Math.round(size.value)) ?? 0;
        case 'percent':
            return ((bars.at(-1)?.close ?? 0) * size.value) / 100;
        case 'fixed':
            return size.value;
    }
}

/** Kiểu giữ nguyên thời gian của từng nến: dấu sự kiện chỉ đặt được trên các kiểu này. */
export const KEEPS_TIME: ReadonlySet<ChartDataType> = new Set<ChartDataType>([
    'regular',
    'heikinAshi',
]);

/** Số nến vẽ tối đa; hộp nhỏ hơn mức cho ra chừng ấy thì không dựng (`TOO_FINE`). */
export const MAX_DRAWN_BARS = 20_000;
/** Kết quả của `transformBars` khi hộp quá nhỏ so với biên độ giá. */
export const TOO_FINE = 'tooFine';

/**
 * Nến vẽ của một kiểu biến đổi, từ nến thật đã gộp theo khung. Kích thước hộp và mức đảo chiều tính
 * một lần từ chính `bars` (`resolveSize`), như BI dựng biểu đồ.
 *
 * Chỉ Renko có vòng lặp theo `1 / hộp` (một viên mỗi hộp giá vượt qua): ước số viên trước khi dựng,
 * quá `MAX_DRAWN_BARS` thì trả `TOO_FINE`, kẻo hộp 1e-9 (lưu trong kho, đi theo liên kết) treo trang
 * mỗi lần mở. Kagi, P&F và Line Break cho nhiều nhất một nến mỗi nến thật.
 */
export function transformBars(
    bars: readonly Bar[],
    type: Exclude<ChartDataType, 'regular'>,
    params: ChartTypeParams,
): Bar[] | typeof TOO_FINE {
    switch (type) {
        case 'heikinAshi':
            return heikinAshi(bars);
        case 'renko': {
            const box = resolveSize(params.renkoBox, bars);
            // Mỗi phiên thêm nhiều nhất |Δ đóng cửa| / hộp viên (cộng phần lẻ dưới một hộp).
            let moved = 0;
            for (let i = 1; i < bars.length; i += 1)
                moved += Math.abs(bars[i]!.close - bars[i - 1]!.close);
            return box > 0 && moved / box > MAX_DRAWN_BARS ? TOO_FINE : renko(bars, box);
        }
        case 'kagi':
            return kagi(bars, resolveSize(params.kagiReversal, bars));
        case 'pointAndFigure':
            return pointAndFigure(bars, resolveSize(params.pnfBox, bars), params.pnfReversal);
        case 'lineBreak':
            return lineBreak(bars, params.lineBreakLines);
    }
}

/**
 * Phần dựng của ô biểu đồ (`chartCell.ts`) cho kiểu biến đổi, sau khi ô đã nạp sẵn
 * `TRANSFORMED_BARS` nến của khung (hoặc hết lịch sử): gộp theo khung, giữ `TRANSFORMED_BARS` nến
 * cuối, rồi biến đổi. `real` là nến thật đã gộp; `reason` nói vì sao có nến thật mà không vẽ được
 * gì, thay cho "chưa có dữ liệu giá".
 */
export function shapeHistory(
    history: DailyHistory,
    timeframe: ChartTimeframe,
    type: Exclude<ChartDataType, 'regular'>,
    params: ChartTypeParams,
): {
    bars: Bar[];
    real: MerixBar[];
    keepsTime: boolean;
    /**
     * Phát lại theo phiên của kiểu không giữ thời gian: nến vẽ khi chỉ biết `count` nến thật đầu.
     * null với kiểu giữ thời gian (phát lại cắt thẳng nến vẽ) và khi không vẽ được gì.
     */
    drawnUpTo: ((count: number) => Bar[]) | null;
    reason: 'tooFine' | 'nothing' | undefined;
} {
    const groups = aggregateBars(history.bars(), timeframe);
    // Nhóm cũ nhất có thể thiếu phiên ở trang chưa tải, như `createMerixDataSource`.
    const real = (history.exhausted ? groups : groups.slice(1))
        .slice(-TRANSFORMED_BARS)
        .map(asMerix);
    const drawn = transformBars(real, type, params);
    const tooFine = drawn === TOO_FINE;
    // Cỡ hộp chốt từ cả lịch sử, kẻo viên đổi cỡ giữa chừng phát lại. Phần đầu đi ít giá hơn cả
    // lịch sử nên không bao giờ quá `MAX_DRAWN_BARS`.
    const fixed = (size: ChartTypeSize): ChartTypeSize => ({
        kind: 'fixed',
        value: resolveSize(size, real),
    });
    const sized: ChartTypeParams = {
        ...params,
        renkoBox: fixed(params.renkoBox),
        kagiReversal: fixed(params.kagiReversal),
        pnfBox: fixed(params.pnfBox),
    };
    const drawnUpTo = (count: number) => {
        const out = transformBars(real.slice(0, count), type, sized);
        return out === TOO_FINE ? [] : out;
    };
    return {
        bars: tooFine ? [] : drawn,
        real,
        keepsTime: KEEPS_TIME.has(type),
        drawnUpTo: KEEPS_TIME.has(type) || tooFine ? null : drawnUpTo,
        reason: tooFine ? 'tooFine' : real.length > 0 && drawn.length === 0 ? 'nothing' : undefined,
    };
}

function makeLine(time: number, from: number, to: number): Bar {
    return {
        time,
        open: from,
        high: Math.max(from, to),
        low: Math.min(from, to),
        close: to,
        isClosed: true,
    };
}

function boxFloor(price: number, boxSize: number): number {
    return Math.round(price / boxSize) * boxSize;
}
