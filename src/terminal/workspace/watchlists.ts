// Danh mục theo dõi có tên (khoá `merix.watchlists`), dựa trên phần danh mục của
// broker_intelligence `workspace/storage.ts` (`750b1eb`) nhưng tách thành khoá riêng.
// Đọc chịu mọi dữ liệu hỏng; chỉ ghi khi người dùng đổi, hoặc khi chuyển khoá cũ mà khoá mới
// hoàn toàn vắng mặt. Khoá mới hỏng thì không bao giờ bị ghi đè hay làm mất khoá cũ.
import { announceWrite } from '../../account/announce';
import { uuid } from '../ids';
import type { WatchlistSort } from '../watchlist/sort';

export const WATCHLISTS_KEY = 'merix.watchlists';
export const LEGACY_WATCHLIST_KEY = 'merix-watchlist';
export const WATCHLISTS_VERSION = 1;
export const MAX_LISTS = 20;
export const MAX_LIST_SYMBOLS = 100;
export const DEFAULT_LIST_ID = 'default';
export const WATCH_COLUMNS = [
    'last',
    'change',
    'changePercent',
    'volume',
    'name',
    'exchange',
] as const;
export type WatchColumn = (typeof WATCH_COLUMNS)[number];

export interface NamedWatchlist {
    readonly id: string;
    readonly name: string;
    readonly symbols: readonly string[];
    readonly sort: WatchlistSort | null;
}

export interface WatchlistState {
    readonly version: 1;
    readonly lists: readonly NamedWatchlist[];
    readonly active: number;
    /** `null`: màn hình tự chọn cột. */
    readonly columns: readonly WatchColumn[] | null;
}

// Ký tự đầu là chữ hay số: `.`, `..`, `-x` không bao giờ thành mã, đường dẫn hay khoá lưu.
export const SYMBOL_PATTERN = /^[A-Z0-9][A-Z0-9._-]{0,19}$/;
/**
 * Mã mở gần nhất trên `/asset/[symbol]`. Đặt ở đây chứ không ở `storage.ts` vì `shell.ts` chạy
 * trên mọi trang: nhập `storage.ts` kéo theo cả chunk engine biểu đồ vào trang chủ.
 */
export const LAST_SYMBOL_KEY = 'merix.lastSymbol';
const MAX_NAME = 40;

const emptyDefault = (): NamedWatchlist => ({
    id: DEFAULT_LIST_ID,
    name: '',
    symbols: [],
    sort: null,
});

const defaultState = (): WatchlistState => ({
    version: 1,
    lists: [emptyDefault()],
    active: 0,
    columns: null,
});

function cleanSymbols(value: unknown): string[] {
    if (!Array.isArray(value)) return [];
    const ok = value.filter((v): v is string => typeof v === 'string' && SYMBOL_PATTERN.test(v));
    return [...new Set(ok)].slice(0, MAX_LIST_SYMBOLS);
}

/**
 * Id thay cho id rỗng hay trùng: theo vị trí và nội dung, để hai lần đọc cùng dữ liệu ra cùng id mà
 * hai máy sửa hai danh mục khác nhau không ra trùng id.
 */
function repairId(taken: ReadonlySet<string>, index: number, content: string): string {
    // FNV-1a 32 bit.
    let hash = 0x811c9dc5;
    for (const c of content) hash = Math.imul(hash ^ c.codePointAt(0)!, 0x01000193);
    const base = `w-repair-${index}-${(hash >>> 0).toString(16)}`;
    let id = base;
    for (let n = 1; taken.has(id); n += 1) id = `${base}-${n}`;
    return id;
}

function parseState(raw: string): WatchlistState | null {
    let data: unknown;
    try {
        data = JSON.parse(raw);
    } catch {
        return null;
    }
    if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
    const o = data as Record<string, unknown>;
    if (o.version !== WATCHLISTS_VERSION || !Array.isArray(o.lists)) return null;

    const ids = new Set<string>();
    const items: { list: NamedWatchlist; index: number }[] = [];
    o.lists.forEach((item: unknown, index) => {
        if (typeof item !== 'object' || item === null) return;
        const r = item as Record<string, unknown>;
        let id = typeof r.id === 'string' && r.id !== '' ? r.id : '';
        if (id === '' || ids.has(id))
            id = repairId(ids, index, JSON.stringify([r.name, cleanSymbols(r.symbols)]));
        ids.add(id);
        const s = r.sort as Record<string, unknown> | null | undefined;
        const sort: WatchlistSort | null =
            s && typeof s.column === 'string' && (s.dir === 'asc' || s.dir === 'desc')
                ? { column: s.column, dir: s.dir }
                : null;
        const name =
            id === DEFAULT_LIST_ID
                ? ''
                : typeof r.name === 'string'
                  ? r.name.slice(0, MAX_NAME)
                  : '';
        items.push({ list: { id, name, symbols: cleanSymbols(r.symbols), sort }, index });
    });

    // Danh mục mặc định luôn có và luôn ở vị trí 0.
    const at = items.findIndex((i) => i.list.id === DEFAULT_LIST_ID);
    const head = at >= 0 ? items.splice(at, 1)[0]! : { list: emptyDefault(), index: -1 };
    const ordered = [head, ...items].slice(0, MAX_LISTS);
    const found = ordered.findIndex((i) => i.index === o.active);
    const columns = Array.isArray(o.columns)
        ? [...new Set(o.columns.filter((c): c is WatchColumn => WATCH_COLUMNS.includes(c)))]
        : [];
    return {
        version: 1,
        lists: ordered.map((i) => i.list),
        active: found >= 0 ? found : 0,
        columns: columns.length ? columns : null,
    };
}

function parseLegacy(legacy: string | null): string[] | null {
    if (legacy === null) return null;
    try {
        const data: unknown = JSON.parse(legacy);
        return Array.isArray(data) ? cleanSymbols(data) : null;
    } catch {
        return null;
    }
}

export function readWatchlists(
    raw: string | null,
    legacy: string | null,
): { state: WatchlistState; source: 'stored' | 'legacy' | 'default' } {
    const stored = raw === null ? null : parseState(raw);
    if (stored) return { state: stored, source: 'stored' };
    const symbols = parseLegacy(legacy);
    if (symbols) return { state: withDefaultSymbols(defaultState(), symbols), source: 'legacy' };
    return { state: defaultState(), source: 'default' };
}

/** `localStorage` của trình duyệt, hoặc null khi bị chặn. */
export function browserStorage(): Storage | null {
    try {
        return globalThis.localStorage ?? null;
    } catch {
        return null;
    }
}

export function loadWatchlists(storage: Storage | null): WatchlistState {
    let raw: string | null = null;
    let legacy: string | null = null;
    try {
        raw = storage?.getItem(WATCHLISTS_KEY) ?? null;
        legacy = storage?.getItem(LEGACY_WATCHLIST_KEY) ?? null;
    } catch {
        return defaultState();
    }
    const { state, source } = readWatchlists(raw, legacy);
    // Khoá mới có mặt mà hỏng/phiên bản lạ: trả trạng thái từ khoá cũ trong bộ nhớ, không ghi, không xoá.
    if (raw !== null && source === 'legacy') return state;
    if (storage && legacy !== null && source !== 'default') {
        try {
            // Khoá cũ chỉ bị xoá khi khoá mới đã nằm đó (không mất dữ liệu nếu ghi lỗi).
            if (source === 'legacy' && !saveWatchlists(state, storage)) return state;
            storage.removeItem(LEGACY_WATCHLIST_KEY);
            announceWrite(LEGACY_WATCHLIST_KEY);
        } catch {
            /* storage lỗi: giữ nguyên */
        }
    }
    return state;
}

export function saveWatchlists(state: WatchlistState, storage: Storage | null): boolean {
    try {
        if (!storage) return false;
        storage.setItem(WATCHLISTS_KEY, JSON.stringify(state));
        announceWrite(WATCHLISTS_KEY);
        return true;
    } catch {
        return false;
    }
}

export const defaultSymbols = (state: WatchlistState): readonly string[] =>
    state.lists[0]?.symbols ?? [];

const mapList = (
    state: WatchlistState,
    index: number,
    change: (list: NamedWatchlist) => NamedWatchlist,
): WatchlistState => ({
    ...state,
    lists: state.lists.map((l, i) => (i === index ? change(l) : l)),
});

export function withDefaultSymbols(
    state: WatchlistState,
    symbols: readonly string[],
): WatchlistState {
    return mapList(state, 0, (l) => ({ ...l, symbols: cleanSymbols(symbols) }));
}

/** Thêm hay bỏ mã ở danh mục mặc định (nút sao của trang), dù danh mục nào đang mở. */
export function toggleDefault(state: WatchlistState, symbol: string): WatchlistState {
    const symbols = defaultSymbols(state);
    if (symbols.includes(symbol))
        return withDefaultSymbols(
            state,
            symbols.filter((s) => s !== symbol),
        );
    return symbols.length >= MAX_LIST_SYMBOLS
        ? state
        : withDefaultSymbols(state, [...symbols, symbol]);
}

export const isFull = (state: WatchlistState): boolean =>
    (state.lists[state.active]?.symbols.length ?? 0) >= MAX_LIST_SYMBOLS;

export function addSymbol(state: WatchlistState, symbol: string): WatchlistState {
    const list = state.lists[state.active];
    if (!list || isFull(state) || !SYMBOL_PATTERN.test(symbol) || list.symbols.includes(symbol))
        return state;
    return mapList(state, state.active, (l) => ({ ...l, symbols: [...l.symbols, symbol] }));
}

export const removeSymbol = (state: WatchlistState, symbol: string): WatchlistState =>
    mapList(state, state.active, (l) => ({ ...l, symbols: l.symbols.filter((s) => s !== symbol) }));

export function moveSymbol(state: WatchlistState, symbol: string, delta: number): WatchlistState {
    return mapList(state, state.active, (l) => {
        const from = l.symbols.indexOf(symbol);
        const to = Math.max(0, Math.min(l.symbols.length - 1, from + delta));
        if (from < 0 || to === from) return l;
        const symbols = [...l.symbols];
        symbols.splice(to, 0, symbols.splice(from, 1)[0]!);
        return { ...l, symbols };
    });
}

export const selectList = (state: WatchlistState, index: number): WatchlistState =>
    Number.isInteger(index) && index >= 0 && index < state.lists.length && index !== state.active
        ? { ...state, active: index }
        : state;

function append(
    state: WatchlistState,
    name: string,
    symbols: readonly string[],
    sort: WatchlistSort | null,
): WatchlistState {
    if (state.lists.length >= MAX_LISTS) return state;
    // Ngẫu nhiên để hai máy cùng tạo danh mục không trùng id khi đồng bộ.
    const id = `w-${uuid()}`;
    const list = { id, name: name.trim().slice(0, MAX_NAME), symbols: cleanSymbols(symbols), sort };
    return { ...state, lists: [...state.lists, list], active: state.lists.length };
}

/** Tên phải được kiểm bằng `nameError` (names.ts) trước khi gọi các hàm dưới. */
export const addList = (state: WatchlistState, name: string): WatchlistState =>
    append(state, name, [], null);

export const addImportedList = (
    state: WatchlistState,
    name: string,
    symbols: readonly string[],
): WatchlistState => append(state, name, symbols, null);

export function duplicateList(state: WatchlistState, index: number, name: string): WatchlistState {
    const src = state.lists[index];
    return src ? append(state, name, src.symbols, src.sort) : state;
}

export const renameList = (state: WatchlistState, index: number, name: string): WatchlistState =>
    index === 0
        ? state
        : mapList(state, index, (l) => ({ ...l, name: name.trim().slice(0, MAX_NAME) }));

export const clearList = (state: WatchlistState): WatchlistState =>
    mapList(state, state.active, (l) => ({ ...l, symbols: [] }));

export function removeList(state: WatchlistState, index: number): WatchlistState {
    if (index <= 0 || index >= state.lists.length) return state;
    const active =
        state.active > index ? state.active - 1 : state.active === index ? index - 1 : state.active;
    return { ...state, lists: state.lists.filter((_l, i) => i !== index), active };
}

/** Hoàn tác "xoá hết mã": trả lại mã cho danh mục ở `index`. */
export const setListSymbols = (
    state: WatchlistState,
    index: number,
    symbols: readonly string[],
): WatchlistState => mapList(state, index, (l) => ({ ...l, symbols: cleanSymbols(symbols) }));

/** Hoàn tác "xoá danh mục": đặt lại danh mục ở `index` (không trước mặc định) và mở nó. */
export function insertList(
    state: WatchlistState,
    index: number,
    list: NamedWatchlist,
): WatchlistState {
    if (state.lists.length >= MAX_LISTS || state.lists.some((l) => l.id === list.id)) return state;
    const at = Math.max(1, Math.min(index, state.lists.length));
    const lists = [...state.lists];
    lists.splice(at, 0, list);
    return { ...state, lists, active: at };
}

export const setSort = (state: WatchlistState, sort: WatchlistSort | null): WatchlistState =>
    mapList(state, state.active, (l) => ({ ...l, sort }));

export const setColumns = (
    state: WatchlistState,
    columns: readonly WatchColumn[] | null,
): WatchlistState => ({ ...state, columns });
