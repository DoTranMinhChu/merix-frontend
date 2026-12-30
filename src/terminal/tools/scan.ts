/** Phần không có giao diện của bảng lọc mã: một lượt quét, sàn của các mã, và nến cuối đã xong chưa. */
import type { ErrorPosition } from '@core/api/client';
import type { MarketSnapshot } from '@core/api/market';
import { periodStart, sessionTime } from '@merix/market';
import type { ToolsClient } from '../../tools/client';
import type { ScanRequest, ScanStatus } from '../../tools/types';
import { getMarket } from '../data/merixBars';
import { BATCH } from '../data/symbols';

export type ScanState =
    | { readonly phase: 'idle' }
    /** `null`: máy chủ chưa trả lời lần nào. */
    | { readonly phase: 'busy'; readonly status: ScanStatus | null }
    | { readonly phase: 'done'; readonly status: ScanStatus }
    /** `code`: mã lỗi của request hay lý do hỏng của lượt quét; `LOST` khi máy chủ không còn giữ nó. */
    | {
          readonly phase: 'failed';
          readonly code: string;
          readonly retryAfter?: number;
          readonly position?: ErrorPosition;
      };

const POLL_MS = 1000;
/** Số lần hỏi lại sau một lần hỏng, trước khi báo. */
const RETRIES = 3;

const unfinished = ({ state }: ScanStatus) => state === 'QUEUED' || state === 'RUNNING';

/** Mỗi lúc một lượt quét: lượt mới huỷ lượt cũ. Sau `dispose` thì không báo gì nữa. */
export function createScanRun(
    client: Pick<ToolsClient, 'startScan' | 'scan' | 'cancelScan'>,
    onChange: (state: ScanState) => void,
): { start(req: ScanRequest): void; cancel(): void; dispose(): void } {
    let turn = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    /** Lượt mà máy chủ có thể còn đang chạy. */
    let alive: string | null = null;
    let sending = false;
    /** Vừa bỏ một lượt chưa xong: lời huỷ có thể tới máy chủ sau lượt mới. */
    let replaced = false;

    function drop() {
        turn += 1;
        clearTimeout(timer);
        if (alive !== null) client.cancelScan(alive);
        if (alive !== null || sending) replaced = true;
        alive = null;
        sending = false;
    }

    async function send(req: ScanRequest, mine: number, tries: number) {
        sending = true;
        const res = await client.startScan(req);
        if (mine !== turn) {
            if (res.ok && unfinished(res.data)) client.cancelScan(res.data.scanId);
            return;
        }
        sending = false;
        if (!res.ok && res.code === 'SCAN_BUSY' && replaced && tries < RETRIES) {
            timer = setTimeout(() => void send(req, mine, tries + 1), POLL_MS);
            return;
        }
        replaced = false;
        settle(res, mine, RETRIES);
    }

    async function ask(id: string, mine: number, misses: number) {
        const res = await client.scan(id);
        if (mine === turn) settle(res, mine, misses);
    }

    function settle(
        res: Awaited<ReturnType<ToolsClient['scan']>>,
        mine: number,
        misses: number,
    ): void {
        const again = (id: string, next: number) => {
            timer = setTimeout(() => void ask(id, mine, next), POLL_MS);
        };
        if (!res.ok) {
            const passing = res.status === 0 || res.status >= 500;
            if (passing && alive !== null && misses < RETRIES) return again(alive, misses + 1);
            // Mất mạng thì máy chủ có thể vẫn đang chạy nó: giữ `alive` để lần sau huỷ.
            if (!passing) alive = null;
            const lost = res.status === 404 && res.code === 'NOT_FOUND';
            const { retryAfter, position } = res;
            return onChange({
                phase: 'failed',
                code: lost ? 'LOST' : res.code,
                ...(retryAfter !== undefined && { retryAfter }),
                ...(position !== undefined && { position }),
            });
        }
        const status = res.data;
        if (unfinished(status)) {
            alive = status.scanId;
            onChange({ phase: 'busy', status });
            return again(alive, 0);
        }
        alive = null;
        onChange(
            status.state === 'DONE'
                ? { phase: 'done', status }
                : { phase: 'failed', code: status.reason ?? 'UNKNOWN' },
        );
    }

    return {
        start(req) {
            drop();
            onChange({ phase: 'busy', status: null });
            void send(req, turn, 0);
        },
        cancel() {
            drop();
            onChange({ phase: 'idle' });
        },
        dispose: drop,
    };
}

/**
 * Nến tuần hay tháng chứa phiên mới nhất còn có thể thêm phiên. Ngày lễ ở cuối tuần không biết trước
 * được, nên tuần đó coi là chưa xong tới khi tuần sau bắt đầu.
 */
export function lastBarOpen(
    session: string,
    timeframe: ScanRequest['timeframe'],
    now: number,
): boolean {
    if (timeframe === '1D') return false;
    const last = sessionTime(session);
    const start = periodStart(last, timeframe);
    const friday = new Date(`${session}T00:00:00Z`).getUTCDay() === 5;
    const nextWeekday = last + (friday ? 3 : 1) * 86_400_000;
    return periodStart(now, timeframe) === start && periodStart(nextWeekday, timeframe) === start;
}

/** Số lô hỏi cùng lúc: bảng có thể có cả thị trường. */
const BATCHES_AT_ONCE = 4;
// Sàn ít đổi: nhớ cho cả phiên của trang. Mã không có sàn cũng được nhớ, kẻo hỏi mãi.
const exchanges = new Map<string, string | null>();

/** Sàn của từng mã (`HSX`, `HNX`, `UPCOM`); ném khi có lô không tải được. */
export async function loadExchanges(
    symbols: readonly string[],
): Promise<ReadonlyMap<string, string | null>> {
    const wanted = symbols.filter((symbol) => !exchanges.has(symbol));
    const batches: string[][] = [];
    for (let i = 0; i < wanted.length; i += BATCH) batches.push(wanted.slice(i, i + BATCH));
    for (let i = 0; i < batches.length; i += BATCHES_AT_ONCE)
        await Promise.all(
            batches.slice(i, i + BATCHES_AT_ONCE).map(async (batch) => {
                const page = await getMarket<MarketSnapshot>(
                    new URLSearchParams({
                        kind: 'snapshot',
                        level: 'STOCK',
                        symbols: batch.join(','),
                        limit: String(BATCH),
                    }),
                );
                for (const symbol of batch) exchanges.set(symbol, null);
                for (const { symbol, exchange } of page.items) exchanges.set(symbol, exchange);
            }),
        );
    return exchanges;
}
