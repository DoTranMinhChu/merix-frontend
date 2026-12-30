import {
    conditionFiredAt,
    firedAt,
    lineLevels,
    type AlertCondition,
    type LineGeometry,
} from '@merix/analysis';
import { sessionDate, sessionTime, type DailyBar } from '@merix/market';
import { toColumns } from '../../../src/terminal/formula/columns';
import { MAX_OFFSET } from '../../../src/terminal/indicators/catalogue';
import { readFrame, type Frame, type FrameHead } from './frames';
import { isObject, isRoot, linker, open, type Root } from './programs';
import { SYMBOL_MS, threadMs } from './scan';

/**
 * Một cảnh báo cần xét. Bốn loại:
 *
 * - giá: `level` và `condition`;
 * - hình vẽ: `geometry` và `condition`;
 * - đường của chỉ báo: `root`, `plotId`, `condition`; có `level` thì so đường với mức ấy, không có
 *   thì so giá đóng cửa với đường;
 * - công thức: `root`, `condition` là `null`, xét `filter()`.
 */
export interface AlertCheck {
    readonly id: number;
    /** Vị trí trong `symbols`. */
    readonly symbol: number;
    readonly condition: AlertCondition | null;
    readonly level: number | null;
    readonly geometry: LineGeometry | null;
    readonly root: Root | null;
    readonly params: Readonly<Record<string, unknown>>;
    readonly plotId: string | null;
    /** Phiên cuối đã xét, và phiên cuối đã đóng lúc đặt; `YYYY-MM-DD`. */
    readonly after: string;
    readonly armed: string;
}

export interface AlertHead extends FrameHead {
    readonly alerts: readonly AlertCheck[];
}

export interface AlertFire {
    readonly session: string;
    readonly close: number;
    /** Mức giá, hay giá trị của đường ở phiên ấy; `null` với công thức. */
    readonly level: number | null;
}

export interface AlertsReply {
    readonly results: readonly {
        readonly id: number;
        readonly fires: readonly AlertFire[];
        readonly problem: Problem | null;
    }[];
}

/** `CUMULATIVE`: so tổng cộng dồn với một mức cố định, xem `hasRunningTotal`. */
type Problem = 'FAILED' | 'HEAVY' | 'CUMULATIVE';

/** Nghỉ lâu rồi xét lại thì chỉ báo chuyện của ngần này phiên gần nhất. */
const MAX_SESSIONS = 5;

/**
 * Dừng trước khi tiến trình bị giết ở 15 giây (`main.ts`): lúc ấy mất câu trả lời của cả lô. Phần dư
 * đủ cho cảnh báo đang chạy dở trên một máy bận.
 */
const BATCH_MS = 12_000;

/** Nến cuối không muộn hơn một ngày; −1 khi mọi nến đều muộn hơn. */
function indexOf(date: string, bars: readonly DailyBar[]): number {
    const time = sessionTime(date);
    if (!Number.isFinite(time)) throw new RangeError('session');
    return bars.findLastIndex((bar) => bar.time <= time);
}

function firesOf(
    alert: AlertCheck,
    bars: readonly DailyBar[],
    links: ReturnType<typeof linker>,
): readonly AlertFire[] | Problem {
    const { condition, level, geometry, root, params, plotId } = alert;
    const armed = indexOf(alert.armed, bars);
    const after = Math.max(indexOf(alert.after, bars), bars.length - 1 - MAX_SESSIONS);
    const closes = bars.map((bar) => bar.close);
    const fires = (indexes: readonly number[], levels: readonly (number | null)[] | null) =>
        indexes.map((index) => ({
            session: sessionDate(bars[index]!.time),
            close: closes[index]!,
            level: levels === null ? null : levels[index]!,
        }));

    if (root === null) {
        if (condition === null || (level === null && geometry === null)) return 'FAILED';
        const levels = geometry === null ? bars.map(() => level) : lineLevels(geometry, bars);
        return fires(firedAt(closes, levels, condition, after, armed), levels);
    }

    const opened = open(root, links);
    // Công thức biết nến cuối thì hôm nay nói một đằng, mai xét lại cùng phiên ấy nói một nẻo.
    if (!opened.ok || !opened.causal) return 'FAILED';
    // Biểu đồ cộng từ nến đầu nó tải, ở đây từ nến đầu máy chủ gửi: người đặt mức nhìn một số khác.
    if (condition !== null && level !== null && opened.runningTotal) return 'CUMULATIVE';
    // Vòng nền không tính vào hạn mức của ai: số lượt gọi chỉ báo ẩn ở đây không được báo lại.
    const ran = opened.run(params, toColumns(bars), '1D', [], SYMBOL_MS, threadMs);
    if (!ran.ok) return ran.reason === 'HEAVY' ? 'HEAVY' : 'FAILED';

    if (condition === null) {
        if (ran.output.filter === null) return 'FAILED';
        return fires(conditionFiredAt(ran.output.filter, after, armed), null);
    }
    const plot = ran.output.plots.find((each) => each.plotId === plotId);
    if (plot === undefined) return 'FAILED';
    // Cùng chỗ biểu đồ vẽ đường ấy (`layer.ts`). Đường lùi về sau thì không có số ở các phiên mới
    // nhất: nói là hỏng còn hơn để cảnh báo nằm đó mà không bao giờ báo.
    const shift = Math.min(MAX_OFFSET, Math.trunc(plot.style.offset ?? 0));
    if (shift < 0) return 'FAILED';
    const line = bars.map((_, index) => plot.values[index - shift] ?? null);
    const indexes =
        level === null
            ? firedAt(closes, line, condition, after, armed)
            : firedAt(
                  line,
                  bars.map(() => level),
                  condition,
                  after,
                  armed,
              );
    return fires(indexes, line);
}

/** Mỗi cảnh báo một câu trả lời, đúng thứ tự: cái hỏng không kéo theo cái khác. */
function alertsJob(frame: Frame): AlertsReply {
    const { alerts, programs } = frame.head as unknown as AlertHead;
    const deadline = Date.now() + BATCH_MS;
    const links = linker(programs);
    const loaded = new Map<number, DailyBar[]>();
    const barsOf = (symbol: number) => {
        const bars = loaded.get(symbol) ?? frame.bars(symbol);
        loaded.set(symbol, bars);
        return bars;
    };
    return {
        results: alerts.map((alert) => {
            if (Date.now() >= deadline) return { id: alert.id, fires: [], problem: 'HEAVY' };
            let found: ReturnType<typeof firesOf>;
            try {
                found = firesOf(alert, barsOf(alert.symbol), links);
            } catch {
                found = 'FAILED';
            }
            return typeof found === 'string'
                ? { id: alert.id, fires: [], problem: found }
                : { id: alert.id, fires: found, problem: null };
        }),
    };
}

/** Thân `/alerts` thành JSON của `AlertsReply`; `null` khi thân sai dạng. */
export function alertsBytes(bytes: Uint8Array): Buffer | null {
    const frame = readFrame(bytes);
    if (frame === null) return null;
    const { timeframe, alerts } = frame.head;
    const valid =
        timeframe === '1D' &&
        Array.isArray(alerts) &&
        alerts.every(
            (alert) =>
                isObject(alert) &&
                Number.isSafeInteger(alert.id) &&
                isObject(alert.params) &&
                (alert.root === null || isRoot(alert.root)),
        );
    return valid ? Buffer.from(JSON.stringify(alertsJob(frame))) : null;
}
