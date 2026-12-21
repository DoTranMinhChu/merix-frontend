/**
 * Nối API nến của MERIX với engine biểu đồ: đổi đơn vị, đổi ngày sang `Bar.time`, và tải lùi
 * từng trang theo con trỏ `before`.
 */
import type { Bar, ChartDataSource, HistoryRequest } from '@merix/chart';
import { aggregateBars, sessionTime, toDisplayUnit, type DailyTimeframe } from '@merix/market';
import type { ChartBars } from '@core/api/types';

/** Số phiên ngày mỗi trang mà trang mã nên xin engine. */
export const PAGE_SIZE = 1500;
const MIN_LIMIT = 500;
/** Backend trả 400 khi `limit` vượt mức này. */
const MAX_LIMIT = 5000;
const VN_OFFSET_MS = 7 * 3600 * 1000;
const DAY_MS = 86_400_000;

export interface MerixBar extends Bar {
    readonly ohlcFilled: boolean;
    readonly raw: {
        open: number | null;
        high: number | null;
        low: number | null;
        close: number | null;
    };
}

export function toEngineBars(dto: ChartBars): MerixBar[] {
    const unit = (v: number) => toDisplayUnit(v, dto.unit);
    // null là phiên không có giá gốc: giữ null, không đổi thành 0.
    const raw = (v: number | null | undefined) => (v == null ? null : unit(v));
    return dto.bars.map((b) => ({
        time: sessionTime(b.date),
        open: unit(b.open),
        high: unit(b.high),
        low: unit(b.low),
        close: unit(b.close),
        // Khối lượng là số cổ phiếu, không đổi đơn vị.
        ...(b.volume != null ? { volume: b.volume } : {}),
        isClosed: true,
        ohlcFilled: b.ohlcFilled,
        raw: {
            open: raw(b.openRaw),
            high: raw(b.highRaw),
            low: raw(b.lowRaw),
            close: raw(b.closeRaw),
        },
    }));
}

export async function fetchBarsPage(
    symbol: string,
    before: string | null,
    limit: number,
    signal?: AbortSignal,
): Promise<{
    bars: MerixBar[];
    nextBefore: string | null;
    priceBasis: string | null;
    unit: 'VND' | 'POINT';
}> {
    const query = new URLSearchParams({ kind: 'bars', symbol });
    if (before !== null) query.set('before', before);
    query.set('limit', String(limit));
    const response = await fetch(`/api/market?${query}`, {
        ...(signal ? { signal } : {}),
        headers: { Accept: 'application/json' },
    });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
        const err = (body ?? {}) as { code?: string; detail?: string };
        throw Object.assign(new Error(err.detail ?? `HTTP ${response.status}`), {
            code: err.code ?? 'UNAVAILABLE',
        });
    }
    const dto = body as ChartBars;
    return {
        bars: toEngineBars(dto),
        nextBefore: dto.nextBefore,
        priceBasis: dto.priceBasis,
        unit: dto.unit,
    };
}

/** Ngày giờ Việt Nam `YYYY-MM-DD` của một `Bar.time`. */
function dayOf(time: number): string {
    return new Date(time + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * `to` là cận trên loại trừ; phiên ngày D có `time` là nửa đêm D, nên `before` là ngày làm tròn
 * lên. `to` vô hạn (trang đầu) thì không có `before`.
 */
function beforeOf(to: number): string | null {
    const day = new Date(Math.ceil((to + VN_OFFSET_MS) / DAY_MS) * DAY_MS);
    return Number.isNaN(day.getTime()) ? null : day.toISOString().slice(0, 10);
}

/**
 * Nguồn lịch sử cho engine, tải lùi từng trang.
 *
 * Trang đầu cũng đi qua `loadHistory` (với `to = Infinity`): với `1W`/`1M` nhóm cũ nhất của mỗi
 * trang có thể bị cắt ngang ở chỗ nối, nên các phiên của nhóm đó được giữ lại và ghép vào trang
 * sau rồi mới gộp — một tuần hay một tháng không bao giờ ra hai nến.
 */
export function createMerixDataSource(
    symbol: string,
    timeframe: DailyTimeframe,
): ChartDataSource & { readonly exhausted: boolean } {
    let held: MerixBar[] = [];
    let exhausted = false;
    return {
        get exhausted() {
            return exhausted;
        },
        async loadHistory({ to, count }: HistoryRequest): Promise<readonly Bar[]> {
            if (exhausted) return [];
            // Đang giữ phiên thì xin từ trước chúng, không phải từ trước nến gộp cũ nhất đã trả.
            const before = held[0] ? dayOf(held[0].time) : beforeOf(to);
            const limit = Math.min(Math.max(count, MIN_LIMIT), MAX_LIMIT);
            const page = await fetchBarsPage(symbol, before, limit);
            const daily = [...page.bars, ...held];
            held = [];
            if (page.nextBefore === null) {
                exhausted = true;
                return aggregateBars(daily, timeframe);
            }
            if (timeframe === '1D') return daily;
            const bars = aggregateBars(daily, timeframe);
            // Trang chỉ có một nhóm thì trả luôn: trả rỗng sẽ bị engine hiểu là hết lịch sử.
            if (bars.length < 2) return bars;
            held = daily.slice(
                0,
                daily.findIndex((b) => b.time === bars[1]!.time),
            );
            return bars.slice(1);
        },
    };
}
