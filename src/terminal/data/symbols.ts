/**
 * Tìm mã và lấy giá nhanh cho terminal, qua proxy `/api/market?kind=snapshot`. Lọc chạy ở máy
 * chủ (`market-snapshot`), nên tìm tên còn phân biệt dấu ("hoa phat" chưa ra "Hòa Phát"); tìm
 * theo mã thì được. `market-snapshot` lọc đúng một `level` mỗi lượt, nên muốn đủ chỉ số, cổ
 * phiếu và ngành thì hỏi ba lượt song song.
 *
 * `rankRecent` dựa trên broker_intelligence `data/symbol-search.ts` (`750b1eb`); đã sửa: kiểu
 * `Instrument` thành `{ symbol: string }`.
 */
import type { MarketAsset, MarketSnapshot } from '@core/api/market';
import { DEFAULT_HORIZON } from '@core/api/target';
import type { AssetLevel } from '@core/api/types';
import { getMarket } from './merixBars';

export type SymbolKind = 'STOCK' | 'MARKET' | 'SECTOR';

export interface SymbolHit {
    readonly symbol: string;
    readonly name: string;
    readonly level: AssetLevel;
    readonly exchange: string | null;
    readonly sector: string | null;
}

/** Thứ tự gộp khi tìm mọi loại: chỉ số trước, rồi cổ phiếu, rồi ngành. */
const LEVELS: readonly SymbolKind[] = ['MARKET', 'STOCK', 'SECTOR'];
const MAX_QUERY = 120;
// 90 mã × 21 ký tự (mã dài nhất 20 và dấu phẩy) < 2.000 ký tự, giới hạn mỗi tham số của proxy `/api/market`.
export const BATCH = 90;

const snapshot = (params: Record<string, string>, signal?: AbortSignal) =>
    getMarket<MarketSnapshot>(new URLSearchParams({ kind: 'snapshot', ...params }), signal);

export async function searchSymbols(
    query: string,
    opts: { kind: SymbolKind | 'ALL'; sector?: string; limit?: number },
    signal?: AbortSignal,
): Promise<SymbolHit[]> {
    const q = query.trim().slice(0, MAX_QUERY);
    const levels = opts.kind === 'ALL' ? LEVELS : [opts.kind];
    const pages = await Promise.all(
        levels.map((level) =>
            snapshot(
                {
                    level,
                    ...(q === '' ? {} : { search: q }),
                    limit: String(opts.limit ?? 20),
                    ...(opts.sector ? { sector: opts.sector } : {}),
                },
                signal,
            ),
        ),
    );
    const hits = pages.flatMap((page) =>
        page.items.map(({ symbol, name, level, exchange, sector }) => ({
            symbol,
            name,
            level,
            exchange,
            sector,
        })),
    );
    // Máy chủ xếp theo mã ("fpt" ra FOC, FOX, FPT): mã gõ đúng lên đầu để Enter mở đúng nó.
    const exact = q.toUpperCase();
    return [...hits.filter((h) => h.symbol === exact), ...hits.filter((h) => h.symbol !== exact)];
}

export async function fetchQuotes(
    symbols: readonly string[],
    signal?: AbortSignal,
): Promise<Map<string, MarketAsset>> {
    const quotes = new Map<string, MarketAsset>();
    const batches: string[][] = [];
    for (let i = 0; i < symbols.length; i += BATCH) batches.push(symbols.slice(i, i + BATCH));
    const pages = await Promise.all(
        batches.flatMap((batch) =>
            LEVELS.map((level) =>
                snapshot(
                    {
                        level,
                        symbols: batch.join(','),
                        limit: String(BATCH),
                        horizon: String(DEFAULT_HORIZON),
                    },
                    signal,
                ),
            ),
        ),
    );
    for (const page of pages) for (const item of page.items) quotes.set(item.symbol, item);
    return quotes;
}

// Tên công ty ít đổi: nhớ cho cả phiên, một mã đã gặp không tốn lượt gọi nào.
const names = new Map<string, Promise<string>>();

/** Tên đầy đủ của một mã (rỗng nếu không có); lỗi thì không nhớ, lần sau hỏi lại. */
export function symbolName(symbol: string): Promise<string> {
    let name = names.get(symbol);
    if (name === undefined) {
        name = fetchQuotes([symbol]).then(
            (quotes) => quotes.get(symbol)?.name ?? '',
            () => {
                names.delete(symbol);
                return '';
            },
        );
        names.set(symbol, name);
    }
    return name;
}

/** Ghi tên đã biết (từ kết quả tìm) để nút mã khỏi hỏi lại. */
export function rememberName(symbol: string, name: string): void {
    names.set(symbol, Promise.resolve(name));
}

export async function listSectors(
    signal?: AbortSignal,
): Promise<readonly { code: string; name: string }[]> {
    const page = await snapshot({ level: 'SECTOR', limit: '100' }, signal);
    // Như `index.astro`: mã ngành là `sector`, không có thì bỏ tiền tố `ICB` của mã.
    return page.items.map((s) => ({
        code: s.sector ?? s.symbol.replace(/^ICB/, ''),
        name: s.name,
    }));
}

// Bảng mã ngành → tên ngành, nạp một lần cho cả phiên; lỗi thì không nhớ, lần sau hỏi lại.
let sectors: Promise<ReadonlyMap<string, string>> | null = null;

/** Tên ngành của mã ICB (`9500`); rỗng khi không biết. */
export function sectorName(code: string): Promise<string> {
    sectors ??= listSectors().then(
        (list) => new Map(list.map((s) => [s.code, s.name])),
        () => {
            sectors = null;
            return new Map();
        },
    );
    return sectors.then((map) => map.get(code) ?? '');
}

/**
 * Favourites first, then recents, then the rest.
 *
 * A favourite is a standing decision; a recent is an accident of what you
 * looked at last. Putting an accident above a decision is how a search panel
 * stops being useful by the end of a morning.
 */
export function rankRecent<T extends { symbol: string }>(
    instruments: readonly T[],
    recent: readonly string[],
    favourites: readonly string[],
): readonly T[] {
    const rank = (instrument: T): number => {
        const favourite = favourites.indexOf(instrument.symbol);
        if (favourite !== -1) return favourite;

        const seen = recent.indexOf(instrument.symbol);
        if (seen !== -1) return favourites.length + seen;

        return Number.MAX_SAFE_INTEGER;
    };

    // A stable sort, so everything unranked keeps the order it came in.
    return [...instruments]
        .map((instrument, index) => ({ instrument, index, rank: rank(instrument) }))
        .sort((left, right) => left.rank - right.rank || left.index - right.index)
        .map((entry) => entry.instrument);
}
