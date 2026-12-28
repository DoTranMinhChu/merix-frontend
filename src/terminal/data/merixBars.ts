/**
 * Nối API nến của MERIX với engine biểu đồ: đổi đơn vị, đổi ngày sang `Bar.time`, và tải lùi
 * từng trang theo con trỏ `before` vào một lịch sử ngày dùng chung cho mọi khung.
 */
import type { Bar, ChartDataSource, HistoryRequest } from '@merix/chart';
import {
    aggregateBars,
    sessionTime,
    timeframeCount,
    timeframeUnit,
    toDisplayUnit,
    type ChartTimeframe,
} from '@merix/market';
import type { ChartAdjustments, ChartBars, ChartEventDto, ChartEvents } from '@core/api/types';

/** Số phiên ngày mỗi trang mà trang mã nên xin engine. */
export const PAGE_SIZE = 1500;
/** Số phiên ngày xấp xỉ trong một nến của mỗi khung, để đổi số nến ra số phiên. */
export const sessionsPerBar = (tf: ChartTimeframe): number =>
    timeframeCount(tf) * { D: 1, W: 5, M: 21 }[timeframeUnit(tf)];
/** Số nến của khung mà kiểu biến đổi nạp sẵn (như BI), rồi không tải dần nữa. */
export const TRANSFORMED_BARS = 2000;
const MIN_LIMIT = 500;
/** Backend trả 400 khi `limit` vượt mức này. */
const MAX_LIMIT = 5000;
const VN_OFFSET_MS = 7 * 3600 * 1000;

export interface MerixBar extends Bar {
    readonly ohlcFilled: boolean;
    readonly raw: {
        open: number | null;
        high: number | null;
        low: number | null;
        close: number | null;
    };
}

/** Nến tuần/tháng gộp từ nến ngày không mang giá gốc. */
const NO_RAW: MerixBar['raw'] = { open: null, high: null, low: null, close: null };
/** Nến của engine như `MerixBar`: nến gộp (không có `raw`) thì giá gốc rỗng. */
export const asMerix = (bar: Bar & Partial<MerixBar>): MerixBar =>
    bar.raw ? (bar as MerixBar) : { ...bar, ohlcFilled: false, raw: NO_RAW };

export function toEngineBars(dto: ChartBars): MerixBar[] {
    const unit = (v: number) => toDisplayUnit(v, dto.unit);
    // null là phiên không có giá gốc: giữ null, không đổi thành 0.
    const raw = (v: number | null | undefined) => (v == null ? null : unit(v));
    return dto.bars.map((b) => ({
        time: sessionTime(b.date),
        open: unit(b.open),
        // Dữ liệu nguồn có phiên cao nhất dưới giá mở cửa (VNINDEX 23/08/2021); engine từ chối
        // cả trang vì một nến như vậy, nên nới cao/thấp cho bao thân nến thay vì bỏ phiên.
        high: unit(Math.max(b.high, b.open, b.close)),
        low: unit(Math.min(b.low, b.open, b.close)),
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

/** Gọi proxy `/api/market`; lỗi luôn là `Error` mang `code` để tra catalog lỗi. */
export async function getMarket<T>(query: URLSearchParams, signal?: AbortSignal): Promise<T> {
    const response = await fetch(`/api/market?${query}`, {
        ...(signal ? { signal } : {}),
        headers: { Accept: 'application/json' },
    }).catch((error: unknown) => {
        throw Object.assign(new Error(String(error)), { code: 'BACKEND_UNREACHABLE' });
    });
    const body: unknown = await response.json().catch(() => null);
    if (!response.ok) {
        const err = (body ?? {}) as { code?: string; detail?: string };
        throw Object.assign(new Error(err.detail ?? `HTTP ${response.status}`), {
            code: err.code ?? 'UNAVAILABLE',
        });
    }
    // 200 mà thân không phải JSON (trang lỗi của một proxy chen giữa): báo lỗi có mã.
    if (body === null || typeof body !== 'object')
        throw Object.assign(new Error('Response is not JSON'), { code: 'UNKNOWN' });
    return body as T;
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
    const dto = await getMarket<ChartBars>(query, signal);
    return {
        bars: toEngineBars(dto),
        nextBefore: dto.nextBefore,
        priceBasis: dto.priceBasis,
        unit: dto.unit,
    };
}

/** Mọi sự kiện doanh nghiệp của mã (cổ tức, phát hành thêm), cũ trước. */
export async function fetchEvents(symbol: string): Promise<ChartEventDto[]> {
    return (await getMarket<ChartEvents>(new URLSearchParams({ kind: 'events', symbol }))).items;
}

/** Các lần tính lại giá điều chỉnh của mã sau mốc `since` (null: mọi lần). */
export async function fetchAdjustments(
    symbol: string,
    since: string | null,
    signal?: AbortSignal,
): Promise<ChartAdjustments> {
    const query = new URLSearchParams({ kind: 'adjustments', symbol });
    if (since !== null) query.set('since', since);
    return getMarket<ChartAdjustments>(query, signal);
}

/** Ngày giờ Việt Nam `YYYY-MM-DD` của một mốc epoch ms (`Bar.time`, `Date.now()`). */
export function dayOf(time: number): string {
    return new Date(time + VN_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Mã lỗi khi một trang cũ hơn mang `priceBasis` khác các nến đã có (giá được tính lại giữa hai
 * trang): lịch sử đã bị bỏ, người gọi tải lại từ đầu.
 */
export const BASIS_CHANGED = 'BASIS_CHANGED';

/** Trang đầu nhỏ để khung đầu tiên hiện nhanh; các trang sau theo `PAGE_SIZE`. */
export const FIRST_PAGE_SESSIONS = 500;
/** Số mã giữ lịch sử ngày trong bộ nhớ. */
const HISTORY_CACHE_SIZE = 16;

/** Nến ngày của một mã, dùng chung cho mọi khung và mọi ô biểu đồ đang mở mã đó. */
export interface DailyHistory {
    readonly symbol: string;
    /** Tăng dần, liền một khúc từ phiên mới nhất lùi về. */
    bars(): readonly MerixBar[];
    readonly exhausted: boolean;
    /** null khi chưa tải trang nào. */
    readonly unit: 'VND' | 'POINT' | null;
    /**
     * `priceBasis` của mọi nến đang có (trang theo basis khác không được nối, xem `BASIS_CHANGED`);
     * null khi chưa tải hoặc mã chưa từng tính lại.
     */
    readonly priceBasis: string | null;
    /**
     * Xong khi đã có ít nhất `sessions` phiên với `time < before` (`Infinity`: tính từ phiên mới
     * nhất), hoặc khi đã hết lịch sử.
     */
    ensure(before: number, sessions: number, signal?: AbortSignal): Promise<void>;
}

interface Load {
    readonly promise: Promise<void>;
    readonly controller: AbortController;
    waiters: number;
}

function abortError(): DOMException {
    return new DOMException('The operation was aborted.', 'AbortError');
}

/** Lịch sử kèm phép thử cũ, chỉ dùng trong bộ nhớ đệm của file này. */
interface CachedHistory extends DailyHistory {
    /** Tải lần đầu trước ngày `today` (giờ Việt Nam) và không còn lượt tải nào đang bay. */
    staleOn(today: string): boolean;
}

function createDailyHistory(symbol: string): CachedHistory {
    let bars: MerixBar[] = [];
    let exhausted = false;
    let unit: 'VND' | 'POINT' | null = null;
    let priceBasis: string | null = null;
    /** Lượt tải đang bay, dùng chung cho mọi người gọi `ensure`. */
    let inflight: Load | null = null;
    /** Ngày giờ Việt Nam của lượt tải đầu tiên; null khi chưa tải. */
    let loadedOn: string | null = null;

    function start(limit: number): Load {
        loadedOn ??= dayOf(Date.now());
        const controller = new AbortController();
        const before = bars[0] ? dayOf(bars[0].time) : null;
        const load: Load = {
            controller,
            waiters: 0,
            promise: fetchBarsPage(symbol, before, limit, controller.signal)
                .then((page) => {
                    // Lượt đã huỷ có thể đã có lượt mới thay chỗ: ghép vào sẽ trùng phiên.
                    if (controller.signal.aborted) return;
                    // Giá đã được tính lại giữa hai trang: trang này theo đơn vị khác các nến đang
                    // có. Không nối; bỏ lịch sử để ô tải lại từ đầu theo basis mới.
                    if (bars.length > 0 && page.priceBasis !== priceBasis) {
                        forgetDailyHistory(history);
                        throw Object.assign(new Error('Price basis changed'), {
                            code: BASIS_CHANGED,
                        });
                    }
                    if (bars.length === 0) priceBasis = page.priceBasis;
                    bars = [...page.bars, ...bars];
                    unit = page.unit;
                    // Trang rỗng mà vẫn còn con trỏ cũng coi là hết, để không gọi mạng mãi.
                    if (page.nextBefore === null || page.bars.length === 0) exhausted = true;
                })
                .finally(() => {
                    // Không giữ promise hỏng: lần gọi sau tải lại.
                    if (inflight === load) inflight = null;
                }),
        };
        // Mọi người chờ đã rời đi thì lỗi của lượt tải không còn ai nhận.
        load.promise.catch(() => {});
        return load;
    }

    /** Chờ một lượt tải; người gọi huỷ thì chỉ người đó rời đi, lượt tải chỉ huỷ khi không còn ai chờ. */
    function wait(load: Load, signal?: AbortSignal): Promise<void> {
        return new Promise<void>((resolve, reject) => {
            let waiting = true;
            const leave = () => {
                waiting = false;
                load.waiters--;
                signal?.removeEventListener('abort', onAbort);
            };
            const onAbort = () => {
                leave();
                if (load.waiters === 0) {
                    load.controller.abort();
                    if (inflight === load) inflight = null;
                }
                reject(abortError());
            };
            load.waiters++;
            signal?.addEventListener('abort', onAbort, { once: true });
            load.promise.then(
                () => {
                    if (!waiting) return;
                    leave();
                    resolve();
                },
                (error: unknown) => {
                    if (!waiting) return;
                    leave();
                    reject(error);
                },
            );
        });
    }

    const history: CachedHistory = {
        symbol,
        bars: () => bars,
        get exhausted() {
            return exhausted;
        },
        get unit() {
            return unit;
        },
        get priceBasis() {
            return priceBasis;
        },
        staleOn: (today) => loadedOn !== null && loadedOn < today && inflight === null,
        async ensure(before, sessions, signal) {
            for (;;) {
                if (signal?.aborted) throw abortError();
                if (exhausted) return;
                const i = bars.findIndex((b) => b.time >= before);
                const have = i < 0 ? bars.length : i;
                if (have >= sessions) return;
                inflight ??= start(Math.min(Math.max(sessions - have, MIN_LIMIT), MAX_LIMIT));
                await wait(inflight, signal);
            }
        },
    };
    return history;
}

const histories = new Map<string, CachedHistory>();

/**
 * Lịch sử ngày của mã, giữ `HISTORY_CACHE_SIZE` mã dùng gần nhất. Bản tải từ ngày trước được thay
 * bằng bản mới, để terminal mở qua đêm không giữ nến của hôm qua làm nến cuối.
 */
export function dailyHistory(symbol: string): DailyHistory {
    const cached = histories.get(symbol);
    const history =
        cached && !cached.staleOn(dayOf(Date.now())) ? cached : createDailyHistory(symbol);
    histories.delete(symbol);
    histories.set(symbol, history);
    if (histories.size > HISTORY_CACHE_SIZE) histories.delete(histories.keys().next().value!);
    return history;
}

/**
 * Bỏ `history` khỏi bộ nhớ đệm để lần `dailyHistory` sau tải lại từ đầu. Bộ nhớ đệm đã giữ bản
 * khác (ô khác vừa tải lại) thì để nguyên: nhiều ô cùng mã tải lại chỉ tốn một lượt.
 */
export function forgetDailyHistory(history: DailyHistory): void {
    if (histories.get(history.symbol) === history) histories.delete(history.symbol);
}

/** Bỏ mọi lịch sử đã tải: test, và tự làm mới sau lần nạp dữ liệu ngày (`Terminal`). */
export function clearDailyHistory(): void {
    histories.clear();
}

/**
 * Nguồn lịch sử cho engine ở một khung, đọc từ lịch sử ngày dùng chung rồi gộp theo khung.
 *
 * Khi chưa hết lịch sử, nhóm cũ nhất có thể còn thiếu phiên ở trang chưa tải nên không trả; lần
 * xin sau (`to` là nến cũ nhất đã trả) sẽ trả nó đủ phiên. Một nhóm không bao giờ ra hai nến (nhóm
 * `nD` đếm lùi từ `to`, là đầu của một nhóm đã trả).
 */
export function createMerixDataSource(
    history: DailyHistory,
    timeframe: ChartTimeframe,
    signal?: AbortSignal,
): ChartDataSource & { readonly exhausted: boolean } {
    const perBar = sessionsPerBar(timeframe);
    return {
        get exhausted() {
            return history.exhausted;
        },
        async loadHistory({ to, count }: HistoryRequest): Promise<readonly Bar[]> {
            // `count` là số nến của khung; lịch sử đếm theo phiên. Thêm một nến cho nhóm bị bỏ.
            let sessions = count * perBar + perBar;
            for (;;) {
                await history.ensure(to, sessions, signal);
                const all = history.bars();
                const end = all.findIndex((b) => b.time >= to);
                const daily = end < 0 ? all : all.slice(0, end);
                const groups = aggregateBars(daily, timeframe);
                const bars = history.exhausted ? groups : groups.slice(1);
                // Trả rỗng khi còn lịch sử sẽ bị engine hiểu là hết, nên tải thêm rồi làm lại.
                if (bars.length > 0 || history.exhausted)
                    return bars.slice(Math.max(0, bars.length - count));
                sessions = daily.length + perBar;
            }
        },
    };
}
