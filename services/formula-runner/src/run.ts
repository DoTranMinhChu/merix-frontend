import {
    aggregateBars,
    isDailyTimeframe,
    parseChartTimeframe,
    toDailyBars,
    type DailyBarsPayload,
} from '@merix/market';
import { toColumns } from '../../../src/terminal/formula/columns';
import { SAMPLE } from '../../../src/terminal/formula/engine';
import type { SafeOutput } from '../../../src/terminal/formula/protocol';
import {
    counted,
    isObject,
    isRoot,
    linker,
    open,
    readObject,
    refuse,
    type Counted,
    type Refusal,
    type Root,
    type RunProgram,
} from './programs';
import { isTest, testJob, type TestBody, type TestInput } from './test-run';

export interface RunBody {
    readonly root: Root;
    readonly programs: readonly RunProgram[];
    readonly params: Readonly<Record<string, unknown>>;
    readonly timeframe: string;
    /** Nến ngày đúng như API nến trả; `null`: chỉ xin cấu trúc. */
    readonly bars: DailyBarsPayload | null;
    /** Có thì kiểm thử chiến lược thay vì trả các đường; cần nến, và khung `1D`, `1W` hay `1M`. */
    readonly test?: TestInput | null;
}

export interface RunResult {
    /** `Bar.time` của từng nến đã gộp. */
    readonly times: readonly number[];
    readonly causal: boolean;
    readonly output: SafeOutput;
}

export type RunReply = ({ readonly ok: true; readonly result: RunResult } | Refusal) & Counted;

export const MAX_REPLY_BYTES = 4_000_000;
/** Dài khoảng 200 kB khi mọi phần tử là số: bước nhảy của phép đếm trong `encodeWithin`. */
const CHUNK = 10_000;

/** Bỏ mọi giá trị tính trên nến giả, giữ số đường, tên và kiểu. */
function outline(output: SafeOutput): SafeOutput {
    const blank = (values: readonly unknown[]) => values.map(() => null);
    const unset = (flags: readonly boolean[] | null) => flags && flags.map(() => false);
    return {
        ...output,
        plots: output.plots.map((plot) => ({
            ...plot,
            values: blank(plot.values),
            colors: plot.colors && blank(plot.colors),
        })),
        fills: output.fills.map((fill) => ({
            ...fill,
            lower: blank(fill.lower),
            upper: blank(fill.upper),
        })),
        shapes: output.shapes.map((shape) => ({ ...shape, points: [] })),
        columns: output.columns.map((column) => ({ ...column, values: blank(column.values) })),
        filter: unset(output.filter),
        buy: unset(output.buy),
        sell: unset(output.sell),
    };
}

export const runJob = ({ root, programs, params, timeframe, bars }: RunBody): RunReply =>
    counted((sealedCalls) => {
        const opened = open(root, linker(programs));
        if (!opened.ok) return opened;
        const grouped = bars === null ? [] : aggregateBars(toDailyBars(bars), timeframe);
        const columns = bars === null ? SAMPLE : toColumns(grouped);
        const ran = opened.run(params, columns, timeframe, sealedCalls);
        if (!ran.ok) return ran;

        const shown = bars === null ? outline(ran.output) : ran.output;
        return {
            ok: true,
            result: {
                times: grouped.map((bar) => bar.time),
                causal: opened.causal,
                // Chỉ runner biết gốc có ẩn không, nên tín hiệu phải bị bỏ ngay ở đây.
                output: opened.sealed ? { ...shown, filter: null, buy: null, sell: null } : shown,
            },
        };
    });

/**
 * Đúng thứ `JSON.stringify` viết, hay `null` khi dài hơn `max` byte.
 *
 * Viết từng đoạn và dừng ngay khi quá: không bao giờ có cả chuỗi khổng lồ trong bộ nhớ. Giá trị là
 * dữ liệu thuần ngắn chữ (`sanitise` cắt tiêu đề và id còn 60 ký tự), không có `toJSON`.
 */
export function encodeWithin(value: unknown, max: number): Buffer | null {
    const parts: Buffer[] = [];
    let bytes = 0;
    const put = (text: string): boolean => {
        const part = Buffer.from(text);
        parts.push(part);
        bytes += part.length;
        return bytes <= max;
    };
    const write = (inner: unknown): boolean => {
        if (Array.isArray(inner)) {
            if (!put('[')) return false;
            const nested = inner.some((each) => typeof each === 'object' && each !== null);
            const step = nested ? 1 : CHUNK;
            for (let i = 0; i < inner.length; i += step) {
                if (i > 0 && !put(',')) return false;
                const done = nested
                    ? write(inner[i] ?? null)
                    : put(JSON.stringify(inner.slice(i, i + step)).slice(1, -1));
                if (!done) return false;
            }
            return put(']');
        }
        if (typeof inner !== 'object' || inner === null) return put(JSON.stringify(inner));
        const entries = Object.entries(inner).filter(([, each]) => each !== undefined);
        return (
            put('{') &&
            entries.every(
                ([key, each], i) =>
                    put(`${i > 0 ? ',' : ''}${JSON.stringify(key)}:`) && write(each),
            ) &&
            put('}')
        );
    };
    return write(value) ? Buffer.concat(parts) : null;
}

/** Chỉ soi lớp ngoài: sâu hơn mà sai thì `runJob` trả `FAILED`. */
function readBody(bytes: Uint8Array): RunBody | null {
    const body = readObject(bytes);
    if (body === null) return null;
    const { root, programs, params, timeframe, bars, test } = body;
    const valid =
        isRoot(root) &&
        Array.isArray(programs) &&
        isObject(params) &&
        typeof timeframe === 'string' &&
        parseChartTimeframe(timeframe) === timeframe &&
        (bars === null ||
            (isObject(bars) &&
                (bars.unit === 'VND' || bars.unit === 'POINT') &&
                Array.isArray(bars.bars))) &&
        (test == null || (isTest(test) && bars !== null && isDailyTimeframe(timeframe)));
    return valid ? (body as unknown as RunBody) : null;
}

/** Thân `/run` thành JSON của `RunReply`; `null` khi thân sai dạng. */
export function runBytes(bytes: Uint8Array): Buffer | null {
    const body = readBody(bytes);
    if (body === null) return null;
    const reply = body.test ? testJob(body as TestBody) : runJob(body);
    const tooLong: RunReply = { ...refuse('HEAVY'), sealedCalls: reply.sealedCalls };
    return encodeWithin(reply, MAX_REPLY_BYTES) ?? Buffer.from(JSON.stringify(tooLong));
}
