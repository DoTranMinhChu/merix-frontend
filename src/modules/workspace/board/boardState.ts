/** Bảy thẻ của bảng giá, cách lọc và xếp dòng. Hàm thuần: máy chủ và trình duyệt cùng dùng. */
import type { BoardItem } from '@core/api/marketBoard';
import { BURST_RATIO, SORT_KEYS } from './boardTable';

export type NumberKey = (typeof SORT_KEYS)[number];
export type SortKey = NumberKey | 'symbol';
export type BoardRow = Pick<BoardItem, SortKey | 'sector'>;

export const TABS = ['active', 'up', 'down', 'buy', 'sell', 'burst', 'watch'] as const;
export type BoardTab = (typeof TABS)[number];

interface TabRule {
    sort: SortKey;
    asc: boolean;
    has(row: BoardRow, watched: ReadonlySet<string>): boolean;
}

/** Thẻ là một bộ lọc kèm thứ tự có sẵn; bấm tiêu đề cột để đổi thứ tự trong thẻ đó. */
const RULES: Record<BoardTab, TabRule> = {
    active: { sort: 'valueVnd', asc: false, has: () => true },
    up: { sort: 'changePct', asc: false, has: (r) => r.changePct > 0 },
    down: { sort: 'changePct', asc: true, has: (r) => r.changePct < 0 },
    buy: { sort: 'foreignNetVnd', asc: false, has: (r) => (r.foreignNetVnd ?? 0) > 0 },
    sell: { sort: 'foreignNetVnd', asc: true, has: (r) => (r.foreignNetVnd ?? 0) < 0 },
    burst: { sort: 'volumeRatio', asc: false, has: (r) => (r.volumeRatio ?? 0) >= BURST_RATIO },
    watch: { sort: 'valueVnd', asc: false, has: (r, watched) => watched.has(r.symbol) },
};

export interface BoardState {
    tab: BoardTab;
    sort: SortKey;
    asc: boolean;
    /** Mã ngành ICB, rỗng là mọi ngành. */
    sector: string;
}

export const openTab = (tab: BoardTab, sector = ''): BoardState => ({
    tab,
    sort: RULES[tab].sort,
    asc: RULES[tab].asc,
    sector,
});

/** Bấm lại cột đang xếp thì đảo chiều; cột mới bắt đầu từ lớn tới nhỏ, riêng mã thì A tới Z. */
export const sortBy = (state: BoardState, key: SortKey): BoardState => ({
    ...state,
    sort: key,
    asc: key === state.sort ? !state.asc : key === 'symbol',
});

/** Ô không có số luôn nằm cuối, dù xếp chiều nào. */
export function visibleRows<R extends BoardRow>(
    rows: readonly R[],
    { tab, sort, asc, sector }: BoardState,
    watched: ReadonlySet<string> = new Set(),
): R[] {
    const way = asc ? 1 : -1;
    return rows
        .filter((r) => RULES[tab].has(r, watched) && (!sector || r.sector === sector))
        .sort((a, b) => {
            if (sort === 'symbol') return way * (a.symbol < b.symbol ? -1 : 1);
            const [x, y] = [a[sort], b[sort]];
            if (x === null || y === null) return Number(x === null) - Number(y === null);
            return way * (x - y);
        });
}

/** Trạng thái theo địa chỉ: `?view=watchlist`, `?sector=8300`. */
export const stateFromUrl = (params: URLSearchParams): BoardState =>
    openTab(
        params.get('view') === 'watchlist' ? 'watch' : 'active',
        (params.get('sector') ?? '').trim().slice(0, 20),
    );

/** Trạng thái đã nhớ khi rời trang, kèm chỗ cuộn; dữ liệu lạ thì `null`. */
export function parseSaved(raw: string | null): (BoardState & { top: number }) | null {
    let saved: Partial<Record<string, unknown>> | null;
    try {
        saved = JSON.parse(raw ?? 'null');
    } catch {
        return null;
    }
    const { tab, sort, asc, sector, top } = saved ?? {};
    return TABS.includes(tab as BoardTab) &&
        (sort === 'symbol' || SORT_KEYS.includes(sort as NumberKey)) &&
        typeof asc === 'boolean' &&
        typeof sector === 'string' &&
        typeof top === 'number'
        ? { tab: tab as BoardTab, sort: sort as SortKey, asc, sector, top }
        : null;
}
