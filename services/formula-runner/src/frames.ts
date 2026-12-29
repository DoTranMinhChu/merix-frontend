import { toDailyBars, type DailyBar } from '@merix/market';
import { isObject, readObject, type RunProgram } from './programs';

/**
 * Đầu mục JSON của một lô nhiều mã. Thân là `[u32 LE độ dài đầu mục][đầu mục][cột của từng mã]`: mỗi
 * mã sáu cột Float64 LE dài `count`: ngày tính từ 1970, mở, cao, thấp, đóng, khối lượng; thiếu là
 * `NaN`. Giá theo đơn vị của API nến (đồng, hay điểm).
 */
export interface FrameHead {
    readonly programs: readonly RunProgram[];
    readonly timeframe: string;
    readonly symbols: readonly {
        readonly symbol: string;
        readonly unit: 'VND' | 'POINT';
        readonly count: number;
    }[];
}

export interface Frame {
    readonly head: FrameHead & Record<string, unknown>;
    /**
     * Nến ngày của mã thứ `index`, dựng lúc gọi: mỗi lúc chỉ một mã nằm trong bộ nhớ. Ném lỗi khi có
     * ngày hay giá đóng cửa không phải là số.
     */
    bars(index: number): DailyBar[];
}

const COLUMNS = 6;
const CELL = Float64Array.BYTES_PER_ELEMENT;
const DAY_MS = 86_400_000;

/** `null` khi khung hỏng: cụt, thừa, hay `count` không khớp với số byte có thật. */
export function readFrame(bytes: Uint8Array): Frame | null {
    if (bytes.length < 4) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let end = 4 + view.getUint32(0, true);
    if (end > bytes.length) return null;
    const head = readObject(bytes.subarray(4, end));
    if (head === null) return null;
    const { programs, symbols } = head;
    if (!Array.isArray(programs) || !programs.every(isObject) || !Array.isArray(symbols))
        return null;

    const starts: number[] = [];
    for (const each of symbols as unknown[]) {
        if (!isObject(each)) return null;
        const { symbol, unit, count } = each;
        const known = typeof symbol === 'string' && (unit === 'VND' || unit === 'POINT');
        if (!known || !Number.isSafeInteger(count) || (count as number) < 0) return null;
        starts.push(end);
        end += (count as number) * COLUMNS * CELL;
    }
    // Đủ từng byte mới đọc: sau dòng này không còn chỗ nào phải cấp bộ nhớ theo `count` chưa kiểm.
    if (end !== bytes.length) return null;

    const frame = head as Frame['head'];
    // Các mã chung ngày giao dịch, và viết một ngày thành chữ là phần chậm nhất của việc dựng nến.
    const dates = new Map<number, string>();
    const dateOf = (days: number) => {
        const known = dates.get(days) ?? new Date(days * DAY_MS).toISOString().slice(0, 10);
        dates.set(days, known);
        return known;
    };
    return {
        head: frame,
        bars(index) {
            const { unit, count } = frame.symbols[index]!;
            const column = (at: number) => {
                const start = bytes.byteOffset + starts[index]! + at * count * CELL;
                // Chép ra: cột nằm sau một đầu mục dài tuỳ ý nên không thẳng hàng 8 byte.
                return new Float64Array(bytes.buffer.slice(start, start + count * CELL));
            };
            const [day, open, high, low, close, volume] = Array.from({ length: COLUMNS }, (_, at) =>
                column(at),
            ) as [
                Float64Array,
                Float64Array,
                Float64Array,
                Float64Array,
                Float64Array,
                Float64Array,
            ];
            // Giá đóng cửa là số bắt buộc trong mọi câu trả lời, mà JSON viết `NaN` thành `null`.
            if (!close.every(Number.isFinite)) throw new RangeError('close');
            return toDailyBars({
                unit,
                bars: Array.from(day, (days, i) => {
                    // Cùng cách lấp với API nến: phiên thiếu giá nào thì giá ấy là giá đóng cửa.
                    const price = (values: Float64Array) =>
                        Number.isNaN(values[i]) ? close[i]! : values[i]!;
                    return {
                        date: dateOf(days),
                        open: price(open),
                        high: price(high),
                        low: price(low),
                        close: close[i]!,
                        volume: Number.isNaN(volume[i]) ? null : volume[i]!,
                        ohlcFilled: [open, high, low].some((values) => Number.isNaN(values[i])),
                    };
                }),
            });
        },
    };
}
