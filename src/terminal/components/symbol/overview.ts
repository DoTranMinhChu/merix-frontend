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
import { stale } from '@core/api/market';
import type { SymbolOverview } from '@core/api/symbolOverview';
import type { ForecastResponse } from '@core/api/types';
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
    forecast: ForecastResponse | null;
    /** Phiên mới nhất của thị trường. */
    marketDate: string | null;
}

export interface SymbolAbout {
    symbol: Accessor<string>;
    overview: Loader<SymbolOverview>;
    forecast: Loader<ForecastResponse>;
    marketDate: Accessor<string | null>;
    setMarketDate(date: string | null): void;
    /** Mã đang xem không có ngăn này (`lacks` của `facts.ts`). */
    lacks(page: string | null): boolean;
    /** Mã không còn giao dịch: phiên cuối có giá. */
    stoppedOn: Accessor<string | null>;
    reload(): void;
}

/** Mã đã thôi giao dịch thì trả ngày có giá cuối. Không biết phiên của thị trường thì không kết luận. */
export const stoppedOn = (o: SymbolOverview | undefined, market: string | null): string | null =>
    o?.quote && market && stale(o.quote.tradingDate, Date.parse(market))
        ? o.quote.tradingDate
        : null;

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
    const forecast = createLoader<ForecastResponse>(
        wanted(wants.forecast),
        (s) => ({ kind: 'forecast', symbol: s }),
        from(seed?.forecast),
    );
    const [marketDate, setMarketDate] = createSignal(seed?.marketDate ?? null);
    return {
        symbol,
        overview,
        forecast,
        marketDate,
        setMarketDate,
        lacks: (page) => lacks(overview.data()?.level, page),
        stoppedOn: () => stoppedOn(overview.current(), marketDate()),
        reload: () => {
            overview.reload();
            forecast.reload();
        },
    };
}
