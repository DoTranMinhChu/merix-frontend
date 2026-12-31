/** Số liệu của mã đang xem (dãy số, các ngăn): tải theo mã, câu trả lời của mã cũ không bao giờ thay mã mới. */
import {
    createEffect,
    createMemo,
    createSignal,
    on,
    onCleanup,
    untrack,
    type Accessor,
} from 'solid-js';
import { ageOf, ASK_MS, awaited, type M0Age, type M0Forecasts } from '@core/api/m0';
import { stale } from '@core/api/market';
import type { SymbolOverview } from '@core/api/symbolOverview';
import { getMarket } from '../../data/merixBars';
import { lacks } from './facts';

export interface Loader<T> {
    /** Bản tải được gần nhất; có thể là của mã trước trong lúc `loading`. */
    data: Accessor<T | undefined>;
    /** Bản của đúng khoá đang hỏi. */
    current: Accessor<T | undefined>;
    loading: Accessor<boolean>;
    /** Mã lỗi khi khoá đang hỏi không có gì để hiện. Nạp lại nền mà hỏng thì giữ số cũ, không báo. */
    error: Accessor<string | undefined>;
    reload(): void;
}

/** `key` rỗng thì không tải; `seed` là bản máy chủ đã nhúng trong trang. */
export function createLoader<T>(
    key: Accessor<string | null>,
    query: (key: string) => Record<string, string>,
    seed?: { key: string; value: T },
): Loader<T> {
    const [have, setHave] = createSignal(seed);
    const [failed, setFailed] = createSignal<{ key: string; code: string }>();
    const [asks, setAsks] = createSignal(0);
    /** Khoá mà bản đang giữ còn mới. */
    let fresh = seed?.key;
    createEffect(
        on([key, asks], ([k]) => {
            if (k === null || k === fresh) return;
            setFailed(undefined);
            const stop = new AbortController();
            onCleanup(() => stop.abort());
            getMarket<T>(new URLSearchParams(query(k)), stop.signal).then(
                (value) => {
                    if (stop.signal.aborted) return;
                    fresh = k;
                    setHave({ key: k, value });
                },
                (error: { code: string }) => {
                    if (!stop.signal.aborted) setFailed({ key: k, code: error.code });
                },
            );
        }),
    );
    const current = () => (have()?.key === key() ? have()?.value : undefined);
    const error = () =>
        current() === undefined && failed()?.key === key() ? failed()?.code : undefined;
    return {
        data: () => have()?.value,
        current,
        error,
        loading: () => key() !== null && current() === undefined && error() === undefined,
        reload: () => {
            fresh = undefined;
            setAsks((n) => n + 1);
        },
    };
}

/** Những gì máy chủ đã tải khi dựng trang. */
export interface SymbolSeed {
    overview: SymbolOverview | null;
    forecast: M0Forecasts | null;
    /** Phiên mới nhất của thị trường. */
    marketDate: string | null;
}

export interface SymbolAbout {
    symbol: Accessor<string>;
    overview: Loader<SymbolOverview>;
    forecast: Loader<M0Forecasts>;
    marketDate: Accessor<string | null>;
    setMarketDate(date: string | null): void;
    /** Mã đang xem không có ngăn này (`lacks` của `facts.ts`). */
    lacks(page: string | null): boolean;
    /** Mã không còn giao dịch: phiên cuối có giá. */
    stoppedOn: Accessor<string | null>;
    reload(): void;
    /** Gọi ở mỗi lượt hỏi của trang: tính lại tuổi của dự báo, và tải lại nó khi tới giờ có bản mới hơn. */
    checkForecast(): void;
    /** Tăng ở mỗi `reload`: phần tự tải số riêng (cùng ngành) nạp lại theo. */
    reloads: Accessor<number>;
}

/** Mã đã thôi giao dịch thì trả ngày có giá cuối. Không biết phiên của thị trường thì không kết luận. */
export const stoppedOn = (o: SymbolOverview | undefined, market: string | null): string | null =>
    o?.quote && market && stale(o.quote.tradingDate, Date.parse(market))
        ? o.quote.tradingDate
        : null;

/** Máy chủ giữ câu trả lời chừng này (`core/api/cache.ts`). */
export const CACHED_MS = 60_000;

/** Thay nội dung mà không đánh rơi tiêu điểm: thứ đang giữ nó mất thì nó về `home`, không về đầu trang. */
export function replaceHtml(el: HTMLElement, html: string, home: HTMLElement): void {
    const held = el.contains(document.activeElement);
    el.innerHTML = html;
    if (held) home.focus({ preventScroll: true });
}

export function createSymbolAbout(
    symbol: Accessor<string>,
    /** Phần nào đang có chỗ hiện; phần còn lại không tải. */
    wants: { overview: Accessor<boolean>; forecast: Accessor<boolean> },
    seed?: SymbolSeed,
): SymbolAbout {
    const first = untrack(symbol);
    const from = <T>(value: T | null | undefined) => (value ? { key: first, value } : undefined);
    const wanted = (want: Accessor<boolean>) => createMemo(() => (want() ? symbol() : null));
    const overview = createLoader<SymbolOverview>(
        wanted(wants.overview),
        (s) => ({ kind: 'overview', symbol: s }),
        from(seed?.overview),
    );
    const forecast = createLoader<M0Forecasts>(
        wanted(wants.forecast),
        (s) => ({ kind: 'forecast', symbol: s }),
        from(seed?.forecast),
    );
    const [marketDate, setMarketDate] = createSignal(seed?.marketDate ?? null);
    const [reloads, setReloads] = createSignal(0);
    const reload = () => {
        overview.reload();
        forecast.reload();
        setReloads((n) => n + 1);
    };
    const [age, setAge] = createSignal<M0Age>();
    /** Chỗ đang hiện dự báo vẽ lại khi tuổi của nó đổi, dù không tải được gì. */
    const aged =
        <T>(read: Accessor<T>): Accessor<T> =>
        () => (age(), read());
    let askedAt = Date.now();
    const checkForecast = () => {
        const staleFrom = forecast.data()?.staleFrom;
        if (staleFrom) setAge(ageOf(staleFrom));
        if (!awaited(staleFrom) || Date.now() - askedAt < ASK_MS) return;
        askedAt = Date.now();
        forecast.reload();
    };
    // Giá còn của phiên trước ngay sau lần nạp ngày mới có thể là câu trả lời máy chủ đang giữ: hỏi lại
    // khi nó đã hết hạn. Vẫn cũ thì mã không giao dịch phiên này, mỗi phiên chỉ hỏi lại một lần.
    let asked = '';
    createEffect(() => {
        const quote = overview.current()?.quote;
        const market = marketDate();
        const late = `${symbol()} ${market}`;
        if (!quote || !market || quote.tradingDate >= market || late === asked) return;
        const timer = setTimeout(() => {
            asked = late;
            reload();
        }, CACHED_MS);
        onCleanup(() => clearTimeout(timer));
    });
    return {
        symbol,
        overview,
        forecast: { ...forecast, data: aged(forecast.data), current: aged(forecast.current) },
        marketDate,
        setMarketDate,
        lacks: (page) => lacks(overview.data()?.level, page),
        stoppedOn: () => stoppedOn(overview.current(), marketDate()),
        reload,
        checkForecast,
        reloads,
    };
}
