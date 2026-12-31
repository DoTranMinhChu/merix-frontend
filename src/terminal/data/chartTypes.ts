import type { Bar } from '@merix/chart';
import { aggregateBars, type ChartTimeframe } from '@merix/market';
// Kho chỉ import kiểu: chunk nạp chậm này không kéo theo `storage`.
import type { ChartDataType, ChartTypeParams, ChartTypeSize } from '../workspace/storage';
import { asMerix, TRANSFORMED_BARS, type DailyHistory, type MerixBar } from './merixBars';

/**
 * Các phép biến đổi thuần, `Bar[]` vào, `Bar[]` ra. Heikin Ashi giữ số nến và thời gian; Renko,
 * Kagi, P&F và Line Break bỏ thời gian, chỉ vẽ biến động giá.
 */

/**
 * Giá mở là điểm giữa của nến Heikin Ashi *trước*: đó là thứ nối phép làm trơn từ nến này sang nến
 * sau.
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

/** Đảo chiều ngay khi giá đi ngược một hộp, không phải hai hộp như một số nền tảng. */
export function renko(bars: readonly Bar[], boxSize: number): Bar[] {
    if (!(boxSize > 0) || bars.length === 0) return [];

    const stream = new RenkoStream([], boxSize);
    const bricks: Bar[] = [];
    for (const bar of bars) bricks.push(...stream.next(bar));
    return bricks;
}

/**
 * Viên đã vẽ thì không đổi, nên mỗi lần gọi chỉ trả các viên mới để nối vào.
 *
 * Một nến có thể vượt nhiều hộp, và mọi viên của nó sẽ cùng thời gian, mà kho chuỗi đòi thời gian
 * tăng ngặt: mỗi viên sau viên đầu lệch một mili giây.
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

    /** Đưa nến kế tiếp, nhận các viên vừa chốt. */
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
 * Một đường kéo dài khi giá còn lập cực trị mới theo chiều của nó; đường mới chỉ bắt đầu khi giá
 * đảo ít nhất `reversal` từ cực trị ấy. Không phân biệt nét dày, nét mảnh.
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
    /** `append`: nến mới; `update`: sửa nến cuối. */
    readonly action: 'append' | 'update';
    readonly bar: Bar;
}

/**
 * Đường hiện tại đổi theo từng nến (`update`), chỉ khi đảo chiều mới có đường mới (`append`). Thời
 * gian là của nến bắt đầu đường, không phải nến xác nhận nó, nên không đổi khi `update`.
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
 * Mỗi cột một nến, giá mở và đóng là giá đầu và cuối cột, thay cho từng hộp: chuỗi nến theo thời
 * gian không có chỗ cho chúng.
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
 * `null` tới khi giá đi đủ một hộp theo một chiều. Sau đó như `KagiStream`: `update` khi cột kéo
 * dài, `append` khi đảo chiều.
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
 * Nến đầu vẽ một đường từ giá mở tới giá đóng. Sau đó, giá đóng vượt đầu mút của đường cuối thì vẽ
 * tiếp cùng chiều; quay lại thì chỉ vẽ đường đảo khi vượt cực trị của `lines` đường cuối, bắt đầu
 * từ gốc của đường cuối. Đường đã vẽ không đổi, và mang thời gian của nến sinh ra nó.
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

/** Làm trơn kiểu Wilder, đọc ở nến cuối; null khi ít hơn `length` nến. */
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
 * Tính một lần khi dựng biểu đồ, để nến đang hình thành không đổi cỡ mọi viên bên dưới.
 *
 * shortcut: phần trăm tính theo giá đóng cửa mới nhất, không theo cực trị của từng đường; đổi sang
 * từng đường nếu có người đọc Kagi trên lịch sử giá đã tăng gấp đôi.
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

/** Kiểu giữ nguyên thời gian của từng nến: chỉ trên các kiểu này mới đặt được dấu sự kiện. */
export const KEEPS_TIME: ReadonlySet<ChartDataType> = new Set<ChartDataType>([
    'regular',
    'heikinAshi',
]);

/** Hộp nhỏ tới mức cho ra nhiều nến hơn thì không dựng (`TOO_FINE`). */
export const MAX_DRAWN_BARS = 20_000;
/** Hộp quá nhỏ so với biên độ giá. */
export const TOO_FINE = 'tooFine';

/**
 * Nến vẽ của một kiểu biến đổi, từ nến thật đã gộp theo khung.
 *
 * Chỉ Renko có vòng lặp theo `1 / hộp`: ước số viên trước khi dựng, quá `MAX_DRAWN_BARS` thì trả
 * `TOO_FINE`, nếu không hộp 1e-9 (lưu trong kho, đi theo liên kết) treo trang mỗi lần mở. Kagi, P&F
 * và Line Break cho nhiều nhất một nến mỗi nến thật.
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
 * Gọi sau khi ô đã nạp sẵn `TRANSFORMED_BARS` nến của khung (hoặc hết lịch sử). `real` là nến thật
 * đã gộp; `reason` nói vì sao có nến thật mà không vẽ được gì.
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
     * Nến vẽ khi chỉ biết `count` nến thật đầu, cho phát lại theo phiên. null với kiểu giữ thời
     * gian (phát lại cắt thẳng nến vẽ) và khi không vẽ được gì.
     */
    drawnUpTo: ((count: number) => Bar[]) | null;
    reason: 'tooFine' | 'nothing' | undefined;
} {
    const groups = aggregateBars(history.bars(), timeframe);
    // Nhóm cũ nhất có thể thiếu phiên ở trang chưa tải.
    const real = (history.exhausted ? groups : groups.slice(1))
        .slice(-TRANSFORMED_BARS)
        .map(asMerix);
    const drawn = transformBars(real, type, params);
    const tooFine = drawn === TOO_FINE;
    // Cỡ hộp chốt từ cả lịch sử, nếu không viên đổi cỡ giữa chừng phát lại. Phần đầu đi ít giá hơn
    // cả lịch sử nên không quá `MAX_DRAWN_BARS`.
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
