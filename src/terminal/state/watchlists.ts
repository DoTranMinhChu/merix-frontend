/**
 * Store danh mục theo dõi của terminal (`solid-js/store`) và store giá nhanh cho thanh bên.
 *
 * Mỗi action tính trạng thái mới bằng hàm thuần của `workspace/watchlists.ts`, đưa vào store
 * bằng `reconcile`, ghi `merix.watchlists` rồi phát `merix-watchlist` (thanh điều hướng đếm lại).
 * Tab khác ghi khoá đó thì store đọc theo qua sự kiện `storage`, không ghi lại; tab này vẫn giữ
 * danh mục đang mở (theo `id`) và cột của nó.
 *
 * "Xoá hết mã" và "Xoá danh mục" có một lượt hoàn tác: mất sau vài giây, ở thay đổi kế tiếp, hoặc
 * khi tab khác ghi danh mục.
 */
import { createEffect, createSignal, getOwner, on, onCleanup, type Accessor } from 'solid-js';
import { createStore, reconcile, unwrap } from 'solid-js/store';
import type { MarketAsset } from '@core/api/market';
import type { Locale } from '@core/i18n';
import { BATCH, fetchQuotes } from '../data/symbols';
import { terminalT } from '../i18n';
import {
    importListName,
    MAX_IMPORT_BYTES,
    MAX_IMPORT_SYMBOLS,
    parseWatchlist,
} from '../watchlist/io';
import type { WatchlistSort } from '../watchlist/sort';
import type { LayoutMode } from '../workspace/layout-mode';
import { freeName, nameError, type NameError } from '../workspace/names';
import type { SaveOutcome } from '../workspace/saveDoc';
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
    insertList,
    moveSymbol,
    readWatchlists,
    removeList,
    removeSymbol,
    renameList,
    saveWatchlists,
    selectList,
    setColumns,
    setListSymbols,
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
    ): Promise<{ added: readonly string[]; skipped: readonly string[]; truncated: number }>;
    /** Hoàn tác lần xoá hết mã / xoá danh mục vừa rồi, nếu còn. */
    undo(): void;
}

export interface WatchlistStore {
    state: WatchlistState;
    actions: WatchlistActions;
    /** Câu báo của lần xoá có thể hoàn tác, hoặc null. */
    undoNotice: Accessor<string | null>;
    /** Vì sao lần ghi gần nhất không vào được kho trình duyệt. */
    notSaved: Accessor<false | Exclude<SaveOutcome, 'saved'>>;
}

/** Lượt hoàn tác sống bao lâu. */
export const UNDO_MS = 6000;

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
    const [notSaved, setNotSaved] = createSignal<false | Exclude<SaveOutcome, 'saved'>>(false);
    const [pending, setPending] = createSignal<{ message: string; undo(): void } | null>(null);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const offer = (undo: { message: string; undo(): void } | null) => {
        clearTimeout(timer);
        setPending(undo);
        if (undo) timer = setTimeout(() => setPending(null), UNDO_MS);
    };
    /** Mọi thay đổi bỏ lượt hoàn tác cũ; chỉ lần xoá vừa rồi mang lượt mới. */
    const commit = (
        next: WatchlistState,
        undo: { message: string; undo(): void } | null = null,
    ) => {
        if (next === cur()) return;
        offer(undo);
        setState(reconcile(next));
        const outcome = saveWatchlists(next, storage);
        setNotSaved(outcome !== 'saved' && outcome);
        window.dispatchEvent(new Event('merix-watchlist'));
    };
    const indexOf = (id: string) => cur().lists.findIndex((l) => l.id === id);
    /** Tên như người dùng thấy: danh mục mặc định mang tên của giao diện. */
    const shownNames = () =>
        cur().lists.map((l, i) =>
            i === 0 && l.name === '' ? tt('watchlist.defaultName') : l.name,
        );

    const takeOver = (raw: string | null) => {
        if (raw === null) return;
        const { state: next, source } = readWatchlists(raw, null);
        if (source !== 'stored') return;
        // Hoàn tác sau thay đổi của tab kia sẽ ghi đè lên thay đổi đó.
        offer(null);
        // Danh mục đang mở là của tab này: tab kia sửa danh mục khác thì không kéo tab này theo.
        const open = next.lists.findIndex((l) => l.id === cur().lists[cur().active]?.id);
        setState(reconcile({ ...next, active: Math.max(0, open), columns: cur().columns }));
    };
    const onStorage = (event: StorageEvent) => {
        if (event.key === WATCHLISTS_KEY) takeOver(event.newValue);
    };
    // Trang trở lại từ bfcache đã lỡ các sự kiện `storage`: đọc lại, kẻo lần sửa sau ghi đè trang khác.
    const onShow = (event: PageTransitionEvent) => {
        try {
            if (event.persisted) takeOver(storage?.getItem(WATCHLISTS_KEY) ?? null);
        } catch {
            /* Kho bị chặn: giữ danh mục trong bộ nhớ. */
        }
    };
    window.addEventListener('storage', onStorage);
    window.addEventListener('pageshow', onShow);
    if (getOwner())
        onCleanup(() => {
            window.removeEventListener('storage', onStorage);
            window.removeEventListener('pageshow', onShow);
            clearTimeout(timer);
        });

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
        clear: () => {
            // Bản sao: `reconcile` sửa tại chỗ các mảng của store, bản giữ lại sẽ bị xoá theo.
            const { id, symbols } = structuredClone(cur().lists[cur().active]!);
            commit(clearList(cur()), {
                message: tt('watchlist.cleared'),
                undo: () => {
                    const at = indexOf(id);
                    if (at >= 0) commit(setListSymbols(cur(), at, symbols));
                },
            });
        },
        removeList: (index) => {
            const list = structuredClone(cur().lists[index]);
            if (!list) return;
            commit(removeList(cur(), index), {
                message: tt('watchlist.listDeleted', { name: list.name }),
                undo: () => commit(insertList(cur(), index, list)),
            });
        },
        undo: () => {
            const undo = pending();
            offer(null);
            undo?.undo();
        },
        setSort: (sort) => commit(setSort(cur(), sort)),
        setColumns: (columns) => commit(setColumns(cur(), columns)),
        importFile: async (fileName, text) => {
            if (new Blob([text]).size > MAX_IMPORT_BYTES) throw refusal('TOO_LARGE');
            if (cur().lists.length >= MAX_LISTS) throw refusal('LISTS_FULL');
            const parsed = parseWatchlist(text);
            const symbols = parsed.symbols.slice(0, MAX_IMPORT_SYMBOLS);
            const truncated = parsed.symbols.length - symbols.length;
            const added: string[] = [];
            const unknown: string[] = [];
            // Hỏi từng lô `BATCH` mã (một lượt gọi mỗi level), dừng khi đủ 100 mã có thật: tệp cả
            // sàn không thành vài chục lượt gọi.
            let at = 0;
            for (; at < symbols.length && added.length < MAX_LIST_SYMBOLS; at += BATCH) {
                const chunk = symbols.slice(at, at + BATCH);
                const quotes = await fetchQuotes(chunk);
                for (const s of chunk) {
                    if (!quotes.has(s)) unknown.push(s);
                    else if (added.length < MAX_LIST_SYMBOLS) added.push(s);
                    else unknown.push(s);
                }
            }
            const skipped = [...parsed.skipped, ...unknown, ...symbols.slice(at)];
            if (added.length > 0) {
                const name = freeName(
                    importListName(fileName, tt('watchlist.importName')),
                    shownNames(),
                );
                commit(addImportedList(cur(), name, added));
            }
            return { added, skipped, truncated };
        },
    };
    return {
        state,
        actions,
        undoNotice: () => pending()?.message ?? null,
        notSaved,
    };
}

export interface QuoteStore {
    quote(symbol: string): MarketAsset | undefined;
    /**
     * Tải giá các mã chưa có, khi tập mã đổi (đổi thứ tự thì không) và chỉ lúc `active()` đúng
     * (thanh bên đang mở); lượt cũ bị huỷ. Giá cũ hơn `QUOTES_STALE_MS` thì hỏi lại cả tập khi
     * trang hiện lại, và trong vòng một phút sau khi cũ lúc trang đang hiện. Gọi trong một owner của Solid.
     */
    watch(symbols: Accessor<readonly string[]>, active?: Accessor<boolean>): void;
}

/** Giá cũ hơn mức này thì hỏi lại cả danh mục đang mở, khi trang đang hiện. */
export const QUOTES_STALE_MS = 5 * 60_000;

export function createQuoteStore(): QuoteStore {
    const [quotes, setQuotes] = createSignal<ReadonlyMap<string, MarketAsset>>(new Map());
    return {
        quote: (symbol) => quotes().get(symbol),
        watch(symbols, active = () => true) {
            let controller: AbortController | undefined;
            /** Lần hỏi giá gần nhất cho cả danh mục (không tính lượt chỉ hỏi mã mới thêm). */
            let fetchedAt = 0;
            const load = (list: string[]) => {
                controller?.abort();
                const c = (controller = new AbortController());
                fetchQuotes(list, c.signal).then(
                    // Gộp chứ không thay: dòng đang có số không nháy về "–" khi danh sách đổi.
                    (got) => c.signal.aborted || setQuotes(new Map([...quotes(), ...got])),
                    () => {
                        /* Lỗi mạng: dòng giữ "–", lần đổi danh sách hay lần làm mới sau hỏi lại. */
                    },
                );
            };
            const key = () => (active() ? [...new Set(symbols())].sort().join(',') : null);
            createEffect(
                on(key, (key) => {
                    if (key === null) return;
                    // Giá ngày ít đổi: mã đã có giá thì không hỏi lại, trừ khi đã cũ (`refresh`).
                    const all = key.split(',').filter(Boolean);
                    const missing = all.filter((s) => !quotes().has(s));
                    if (missing.length === 0) return;
                    if (missing.length === all.length) fetchedAt = Date.now();
                    load(missing);
                }),
            );
            const refresh = () => {
                const all = key()?.split(',').filter(Boolean) ?? [];
                if (all.length === 0 || document.visibilityState !== 'visible') return;
                if (Date.now() - fetchedAt < QUOTES_STALE_MS) return;
                fetchedAt = Date.now();
                load(all);
            };
            document.addEventListener('visibilitychange', refresh);
            // Nhịp một phút, `refresh` tự xét độ cũ: giá được làm mới chậm nhất một phút sau khi cũ.
            const timer = setInterval(refresh, 60_000);
            onCleanup(() => {
                controller?.abort();
                document.removeEventListener('visibilitychange', refresh);
                clearInterval(timer);
            });
        },
    };
}
