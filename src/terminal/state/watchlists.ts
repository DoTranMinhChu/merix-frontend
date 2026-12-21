/**
 * Store danh mục theo dõi của terminal (`solid-js/store`) và store giá nhanh cho thanh bên.
 *
 * Mỗi action tính trạng thái mới bằng hàm thuần của `workspace/watchlists.ts`, đưa vào store
 * bằng `reconcile`, ghi `merix.watchlists` rồi phát `merix-watchlist` (thanh điều hướng đếm lại).
 * Tab khác ghi khoá đó thì store đọc theo qua sự kiện `storage`, không ghi lại.
 */
import { createEffect, createSignal, getOwner, on, onCleanup, type Accessor } from 'solid-js';
import { createStore, reconcile, unwrap } from 'solid-js/store';
import type { MarketAsset } from '@core/api/market';
import type { Locale } from '@core/i18n';
import { fetchQuotes } from '../data/symbols';
import { terminalT } from '../i18n';
import { importListName, MAX_IMPORT_BYTES, parseWatchlist } from '../watchlist/io';
import type { WatchlistSort } from '../watchlist/sort';
import type { LayoutMode } from '../workspace/layout-mode';
import { freeName, nameError, type NameError } from '../workspace/names';
import {
    addImportedList,
    addList,
    addSymbol,
    clearList,
    duplicateList,
    isFull,
    loadWatchlists,
    MAX_LIST_SYMBOLS,
    MAX_LISTS,
    moveSymbol,
    readWatchlists,
    removeList,
    removeSymbol,
    renameList,
    saveWatchlists,
    selectList,
    setColumns,
    setSort,
    WATCHLISTS_KEY,
    type WatchColumn,
    type WatchlistState,
} from '../workspace/watchlists';

export interface WatchlistActions {
    select(index: number): void;
    add(symbol: string): 'added' | 'present' | 'full';
    remove(symbol: string): void;
    move(symbol: string, delta: number): void;
    newList(name: string): NameError | null;
    rename(index: number, name: string): NameError | null;
    /** Trả lỗi tên như `newList`; bên gọi coi là `void` cũng được. */
    duplicate(index: number, name: string): NameError | null;
    clear(): void;
    removeList(index: number): void;
    setSort(sort: WatchlistSort | null): void;
    setColumns(columns: readonly WatchColumn[]): void;
    /** Từ chối bằng lỗi có `code`: `TOO_LARGE` (quá `MAX_IMPORT_BYTES`), `LISTS_FULL` (đủ 20 danh mục). */
    importFile(
        fileName: string,
        text: string,
    ): Promise<{ added: readonly string[]; skipped: readonly string[] }>;
}

export interface WatchlistStore {
    state: WatchlistState;
    actions: WatchlistActions;
}

export function defaultWatchColumns(mode: LayoutMode): readonly WatchColumn[] {
    return mode === 'phone' ? ['last', 'changePercent'] : ['last', 'change', 'changePercent'];
}

const refusal = (code: string) => Object.assign(new Error(code), { code });

export function createWatchlistStore(
    storage: Storage | null,
    locale: Locale = 'vi',
): WatchlistStore {
    const tt = terminalT(locale);
    const [state, setState] = createStore<WatchlistState>(
        structuredClone(loadWatchlists(storage)) as WatchlistState,
    );
    const cur = () => unwrap(state);
    const commit = (next: WatchlistState) => {
        if (next === cur()) return;
        setState(reconcile(next));
        saveWatchlists(next, storage);
        window.dispatchEvent(new Event('merix-watchlist'));
    };
    /** Tên như người dùng thấy: danh mục mặc định mang tên của giao diện. */
    const shownNames = () =>
        cur().lists.map((l, i) =>
            i === 0 && l.name === '' ? tt('watchlist.defaultName') : l.name,
        );

    const onStorage = (event: StorageEvent) => {
        if (event.key !== WATCHLISTS_KEY || event.newValue === null) return;
        const { state: next, source } = readWatchlists(event.newValue, null);
        if (source === 'stored') setState(reconcile(next));
    };
    window.addEventListener('storage', onStorage);
    if (getOwner()) onCleanup(() => window.removeEventListener('storage', onStorage));

    const actions: WatchlistActions = {
        select: (index) => commit(selectList(cur(), index)),
        add: (symbol) => {
            if (cur().lists[cur().active]?.symbols.includes(symbol)) return 'present';
            if (isFull(cur())) return 'full';
            const next = addSymbol(cur(), symbol);
            // Mã sai dạng không được thêm: coi như "đã có" (không đổi gì).
            if (next === cur()) return 'present';
            commit(next);
            return 'added';
        },
        remove: (symbol) => commit(removeSymbol(cur(), symbol)),
        move: (symbol, delta) => commit(moveSymbol(cur(), symbol, delta)),
        newList: (name) => {
            const error = nameError(name, shownNames());
            if (error === null) commit(addList(cur(), name));
            return error;
        },
        rename: (index, name) => {
            const error = nameError(name, shownNames(), shownNames()[index]);
            if (error === null) commit(renameList(cur(), index, name));
            return error;
        },
        duplicate: (index, name) => {
            const error = nameError(name, shownNames());
            if (error === null) commit(duplicateList(cur(), index, name));
            return error;
        },
        clear: () => commit(clearList(cur())),
        removeList: (index) => commit(removeList(cur(), index)),
        setSort: (sort) => commit(setSort(cur(), sort)),
        setColumns: (columns) => commit(setColumns(cur(), columns)),
        importFile: async (fileName, text) => {
            if (new Blob([text]).size > MAX_IMPORT_BYTES) throw refusal('TOO_LARGE');
            if (cur().lists.length >= MAX_LISTS) throw refusal('LISTS_FULL');
            const parsed = parseWatchlist(text);
            const added: string[] = [];
            const unknown: string[] = [];
            // Hỏi từng lượt 100 mã, dừng khi đủ 100 mã có thật: tệp cả sàn không thành vài chục lượt gọi.
            let at = 0;
            for (; at < parsed.symbols.length && added.length < MAX_LIST_SYMBOLS; at += 100) {
                const chunk = parsed.symbols.slice(at, at + 100);
                const quotes = await fetchQuotes(chunk);
                for (const s of chunk) {
                    if (!quotes.has(s)) unknown.push(s);
                    else if (added.length < MAX_LIST_SYMBOLS) added.push(s);
                    else unknown.push(s);
                }
            }
            const skipped = [...parsed.skipped, ...unknown, ...parsed.symbols.slice(at)];
            if (added.length > 0) {
                const name = freeName(
                    importListName(fileName, tt('watchlist.importName')),
                    shownNames(),
                );
                commit(addImportedList(cur(), name, added));
            }
            return { added, skipped };
        },
    };
    return { state, actions };
}

export interface QuoteStore {
    quote(symbol: string): MarketAsset | undefined;
    /** Tải khi danh sách đổi; lượt cũ bị huỷ. Gọi trong một owner của Solid. */
    watch(symbols: Accessor<readonly string[]>): void;
}

export function createQuoteStore(): QuoteStore {
    const [quotes, setQuotes] = createSignal<ReadonlyMap<string, MarketAsset>>(new Map());
    return {
        quote: (symbol) => quotes().get(symbol),
        watch(symbols) {
            let controller: AbortController | undefined;
            createEffect(
                on(
                    () => symbols().join(','),
                    () => {
                        controller?.abort();
                        const list = symbols();
                        if (list.length === 0) return;
                        const c = (controller = new AbortController());
                        fetchQuotes(list, c.signal).then(
                            // Gộp chứ không thay: dòng đang có số không nháy về "—" khi danh sách đổi.
                            (got) => c.signal.aborted || setQuotes(new Map([...quotes(), ...got])),
                            () => {
                                /* Lỗi mạng: dòng giữ "—", lần đổi danh sách sau hỏi lại. */
                            },
                        );
                    },
                ),
            );
            onCleanup(() => controller?.abort());
        },
    };
}
