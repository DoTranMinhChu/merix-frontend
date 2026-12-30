import { scanHit } from '@merix/analysis';
import { aggregateBars, isDailyTimeframe, sessionDate } from '@merix/market';
import type { ColumnOutput } from '@merix/formula';
import { toColumns } from '../../../src/terminal/formula/columns';
import { readFrame, type Frame, type FrameHead } from './frames';
import {
    counted,
    isObject,
    isRoot,
    linker,
    open,
    refuse,
    type Counted,
    type Refusal,
    type Root,
} from './programs';
import { encodeWithin, MAX_REPLY_BYTES } from './run';

export interface ScanHead extends FrameHead {
    readonly root: Root;
    readonly params: Readonly<Record<string, unknown>>;
    /** Thoả trong bao nhiêu nến gần nhất, 1–20. */
    readonly within: number;
}

export type ScanColumn = Pick<ColumnOutput, 'name' | 'format' | 'decimals' | 'align'>;

export interface ScanRow {
    readonly symbol: string;
    /** `Bar.time` của nến thoả, theo giờ Việt Nam: với nến tuần, tháng là phiên đầu của nó. */
    readonly date: string;
    /** Đơn vị của biểu đồ. */
    readonly close: number;
    readonly volume: number | null;
    readonly values: readonly (number | null)[];
}

interface Scanned {
    readonly ok: true;
    /** Rỗng khi không mã nào chạy được. */
    readonly columns: readonly ScanColumn[];
    readonly rows: readonly ScanRow[];
    /** Số mã quá giờ, và số mã hỏng vì lý do khác. */
    readonly heavy: number;
    readonly failed: number;
}

export type ScanReply = (Scanned | Refusal) & Counted;

/** Thời gian của một mã theo {@link threadMs}, tính cả mọi chỉ báo nó gọi. */
export const SYMBOL_MS = 200;
/**
 * Mili giây bộ xử lý mà luồng này đã dùng. Theo giờ thật thì trên máy bận, một mã bị hệ điều hành
 * cho đứng chờ cũng thành mã nặng. Công thức không tự chờ được, nên việc của nó vẫn bị chặn; giờ thật
 * của cả lô thì `main.ts` chặn.
 */
export const threadMs = (): number => {
    const { user, system } = process.threadCpuUsage();
    return (user + system) / 1_000;
};
/** Quá ngần này mã nặng thì dừng: chạy tiếp là giữ tiến trình cho một công thức sẽ bị từ chối. */
const MAX_HEAVY = 5;
/** Cùng số với `MAX_COLUMNS` của `scan_jobs.rs` ở backend. */
const MAX_COLUMNS = 16;
const MAX_WITHIN = 20;

function scanJob(frame: Frame): ScanReply {
    const { root, programs, params, timeframe, within, symbols } =
        frame.head as unknown as ScanHead;
    const reply = counted((sealedCalls): Scanned | Refusal => {
        const opened = open(root, linker(programs));
        if (!opened.ok) return refuse(opened.reason);
        if (!opened.accepts(params)) return refuse('PARAMS');
        if (!opened.signals.some((signal) => signal === 'FILTER' || signal === 'COLUMN'))
            return refuse('NOTHING');
        // Nến cũ mà biết nến cuối thì dòng của nó chưa từng có vào ngày ấy.
        if (within > 1 && !opened.causal) return refuse('NOT_CAUSAL');

        let columns: ScanColumn[] = [];
        const rows: ScanRow[] = [];
        let heavy = 0;
        let failed = 0;
        let anyRan = false;
        let refused: Refusal['reason'] | null = null;
        for (const [index, { symbol }] of symbols.entries()) {
            try {
                const bars = aggregateBars(frame.bars(index), timeframe);
                // Mã chưa có nến thì không có gì để thoả, cũng không nói gì về công thức.
                if (bars.length === 0) continue;
                const prices = toColumns(bars);
                const ran = opened.run(params, prices, timeframe, sealedCalls, SYMBOL_MS, threadMs);
                if (!ran.ok) {
                    // Đối số có thể tính từ giá: mã này bị từ chối, mã khác thì không.
                    if (ran.reason === 'ARGUMENT' || ran.reason === 'CALLS') refused = ran.reason;
                    if (ran.reason === 'HEAVY') heavy += 1;
                    else failed += 1;
                    if (heavy > MAX_HEAVY) return refuse('HEAVY');
                    continue;
                }
                if (ran.columnCount > MAX_COLUMNS) return refuse('TOO_MANY_COLUMNS');
                anyRan = true;
                const own = ran.output.columns.map(({ name, format, decimals, align }) => ({
                    name,
                    format,
                    decimals,
                    align,
                }));
                if (columns.length === 0) columns = own;
                // `column()` trong một nhánh tuỳ giá: số của mã này không thuộc các cột đang có.
                if (own.length > 0 && JSON.stringify(own) !== JSON.stringify(columns)) {
                    failed += 1;
                    continue;
                }
                const hit = scanHit(ran.output, bars.length, within);
                if (hit === null) continue;
                const { time, close, volume = null } = bars[hit.index]!;
                rows.push({ symbol, date: sessionDate(time), close, volume, values: hit.values });
            } catch {
                failed += 1;
            }
        }
        if (!anyRan && refused !== null) return refuse(refused);
        // Mã không có cột nào thì để trống dưới các cột của mã khác.
        const blank = columns.map(() => null);
        const filled = rows.map((row) => (row.values.length > 0 ? row : { ...row, values: blank }));
        return { ok: true, columns, rows: filled, heavy, failed };
    });
    // Mã nào cũng gọi cùng một bộ tham số: nơi nhận đếm bộ, không đếm mã.
    const distinct = new Map(reply.sealedCalls.map((call) => [`${call.id} ${call.args}`, call]));
    return { ...reply, sealedCalls: [...distinct.values()] };
}

/** Thân `/scan` thành JSON của `ScanReply`; `null` khi thân sai dạng. */
export function scanBytes(bytes: Uint8Array): Buffer | null {
    const frame = readFrame(bytes);
    if (frame === null) return null;
    const { root, params, timeframe, within } = frame.head;
    const valid =
        isRoot(root) &&
        isObject(params) &&
        isDailyTimeframe(timeframe) &&
        Number.isInteger(within) &&
        (within as number) >= 1 &&
        (within as number) <= MAX_WITHIN;
    if (!valid) return null;
    const reply = scanJob(frame);
    const tooLong: ScanReply = { ...refuse('HEAVY'), sealedCalls: reply.sealedCalls };
    return encodeWithin(reply, MAX_REPLY_BYTES) ?? Buffer.from(JSON.stringify(tooLong));
}
