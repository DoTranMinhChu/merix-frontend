/**
 * Ô tìm mã của thanh trên. Dựa trên phần `symbolSearch` của broker_intelligence
 * `components/TopBar.tsx` (`750b1eb`); đã sửa: lọc ở máy chủ (`searchSymbols`, chờ 200 ms, lượt
 * trước bị huỷ), thẻ loại thay ô chọn loại, ô chọn ngành chỉ ở thẻ Cổ phiếu, sao ưa thích trên
 * từng dòng (Shift+Enter cho dòng đang chọn). Ô trống ở thẻ Tất cả thì hiện mã ưa thích rồi mã
 * gần đây, không gọi mạng.
 */
import {
    createEffect,
    createMemo,
    createSignal,
    For,
    on,
    onCleanup,
    Show,
    type JSX,
} from 'solid-js';
import { errorMessage, useTranslations, type Locale } from '@core/i18n';
import {
    rankRecent,
    rememberName,
    listSectors,
    searchSymbols,
    type SymbolHit,
    type SymbolKind,
} from '../data/symbols';
import { terminalT } from '../i18n';
import type { WorkspaceActions } from '../state/workspace';
import { FAVOURITE_LIMIT, SYMBOL_PATTERN, type TerminalWorkspace } from '../workspace/storage';
import { Icon } from './icons';
import { SearchPicker } from './SearchPicker';

export interface SymbolSearchProps {
    ws: TerminalWorkspace;
    actions: WorkspaceActions;
    locale: Locale;
    /** Trả một câu thì hộp không đóng mà hiện câu ấy (so sánh: đã đủ mã, mã trùng). */
    onPick(symbol: string): string | void;
    onClose(): void;
    /** Chữ đã gõ trên biểu đồ. */
    initialQuery?: string;
    /** Nhãn ô nhập; thiếu là "Mã" (chế độ so sánh: "Chọn mã để so sánh"). */
    label?: string;
}

interface Row {
    id: string;
    label: string;
    name: string;
    meta: string;
}

const KINDS: readonly {
    kind: SymbolKind | 'ALL';
    key: Parameters<ReturnType<typeof terminalT>>[0];
}[] = [
    { kind: 'ALL', key: 'search.typeAll' },
    { kind: 'STOCK', key: 'search.typeStock' },
    { kind: 'MARKET', key: 'search.typeIndex' },
    { kind: 'SECTOR', key: 'search.typeSector' },
];
const DEBOUNCE_MS = 200;

// Danh sách ngành ít đổi: nạp một lần cho cả phiên, lần mở thẻ Cổ phiếu đầu tiên.
let sectorList: Promise<readonly { code: string; name: string }[]> | null = null;

export function SymbolSearch(props: SymbolSearchProps): JSX.Element {
    const t = useTranslations(props.locale);
    const tt = terminalT(props.locale);
    const [query, setQuery] = createSignal(props.initialQuery ?? '');
    const [kind, setKind] = createSignal<SymbolKind | 'ALL'>('ALL');
    const [sector, setSector] = createSignal('');
    const [sectors, setSectors] = createSignal<readonly { code: string; name: string }[]>([]);
    const [found, setFound] = createSignal<{ key: string; hits: SymbolHit[]; error: unknown }>({
        key: '',
        hits: [],
        error: null,
    });
    const [notice, setNotice] = createSignal('');

    const browsing = () => query().trim() === '' && kind() === 'ALL';
    const lookupKey = () => `${kind()}|${kind() === 'STOCK' ? sector() : ''}|${query().trim()}`;

    createEffect(() => {
        if (kind() !== 'STOCK') return;
        sectorList ??= listSectors().catch((error: unknown) => {
            sectorList = null; // Lỗi thì lần mở sau thử lại.
            throw error;
        });
        sectorList.then(setSectors, () => {});
    });

    let timer: ReturnType<typeof setTimeout> | undefined;
    let controller: AbortController | undefined;
    createEffect(
        on(lookupKey, (key) => {
            clearTimeout(timer);
            controller?.abort();
            if (browsing()) return;
            const q = query();
            const k = kind();
            const s = k === 'STOCK' ? sector() : '';
            timer = setTimeout(() => {
                const c = (controller = new AbortController());
                searchSymbols(q, { kind: k, ...(s ? { sector: s } : {}) }, c.signal).then(
                    (hits) => c.signal.aborted || setFound({ key, hits, error: null }),
                    (error: unknown) => c.signal.aborted || setFound({ key, hits: [], error }),
                );
            }, DEBOUNCE_MS);
        }),
    );
    onCleanup(() => {
        clearTimeout(timer);
        controller?.abort();
    });

    const levelName = (hit: SymbolHit) =>
        hit.level === 'MARKET'
            ? tt('search.typeIndex')
            : hit.level === 'SECTOR'
              ? tt('search.typeSector')
              : (hit.exchange ?? '');

    const rows = createMemo((): Row[] => {
        if (browsing()) {
            const { favouriteSymbols: fav, recentSymbols: recent } = props.ws;
            const symbols = [...new Set([...fav, ...recent])].map((symbol) => ({ symbol }));
            return rankRecent(symbols, recent, fav).map(({ symbol }) => ({
                id: symbol,
                label: symbol,
                name: '',
                meta: fav.includes(symbol) ? tt('search.favourite') : tt('search.recent'),
            }));
        }
        const result = found();
        const hits = result.hits.map((h) => ({
            id: h.symbol,
            label: h.symbol,
            name: h.name,
            meta: levelName(h),
        }));
        if (result.key === lookupKey()) return hits;
        // Kết quả chưa về (hay của lượt cũ): mã vừa gõ đứng đầu, để Enter mở đúng mã đó ngay.
        // Chữ không giống mã (tên công ty) thì chưa hiện dòng nào, kẻo Enter mở một kết quả cũ.
        const typed = query().trim().toUpperCase();
        if (!SYMBOL_PATTERN.test(typed)) return [];
        return [
            { id: typed, label: typed, name: '', meta: '' },
            ...hits.filter((h) => h.id !== typed),
        ];
    });

    const emptyText = () => {
        if (browsing()) return '';
        const { key, error } = found();
        if (key !== lookupKey()) return '';
        return error === null
            ? tt('search.noMatch')
            : errorMessage(t, error as { code: string; message?: string });
    };

    const toggleStar = (symbol: string) => {
        const fav = props.ws.favouriteSymbols;
        if (!fav.includes(symbol) && fav.length >= FAVOURITE_LIMIT) {
            setNotice(tt('search.favouritesFull', { count: FAVOURITE_LIMIT }));
            return;
        }
        setNotice('');
        props.actions.toggleFavourite(symbol);
    };

    return (
        <div class="symbol-search">
            <div class="search-kinds" role="group" aria-label={tt('search.filterType')}>
                <For each={KINDS}>
                    {(entry) => (
                        <button
                            type="button"
                            class="search-kind"
                            aria-pressed={kind() === entry.kind}
                            onClick={() => setKind(entry.kind)}
                        >
                            {tt(entry.key)}
                        </button>
                    )}
                </For>
                <Show when={kind() === 'STOCK'}>
                    <select
                        class="search-sector"
                        aria-label={tt('search.filterSector')}
                        value={sector()}
                        onChange={(event) => setSector(event.currentTarget.value)}
                    >
                        <option value="">{tt('search.allSectors')}</option>
                        <For each={sectors()}>
                            {(s) => (
                                <option value={s.code} selected={s.code === sector()}>
                                    {s.name}
                                </option>
                            )}
                        </For>
                    </select>
                </Show>
            </div>
            <SearchPicker
                items={rows()}
                label={props.label ?? tt('search.symbol')}
                placeholder={props.label ?? tt('search.symbol')}
                emptyText={emptyText()}
                onQuery={setQuery}
                initialQuery={props.initialQuery}
                onChoose={(row) => {
                    // Tên đã có trong kết quả: nút mã khỏi phải hỏi lại.
                    const hit = found().hits.find((h) => h.symbol === row.id);
                    if (hit) rememberName(hit);
                    setNotice(props.onPick(row.id.toUpperCase()) ?? '');
                }}
                onClose={props.onClose}
                onAction={(row) => toggleStar(row.id)}
                renderItem={(row) => (
                    <>
                        <span class="search-label">{row.label}</span>
                        <span class="search-name">{row.name}</span>
                        <span class="search-meta">{row.meta}</span>
                    </>
                )}
                renderAction={(row) => {
                    const on = () => props.ws.favouriteSymbols.includes(row.id);
                    return (
                        <button
                            type="button"
                            // Bàn phím dùng Shift+Enter trên ô nhập; Tab không dừng ở từng sao.
                            tabIndex={-1}
                            class="search-star"
                            classList={{ on: on() }}
                            aria-pressed={on()}
                            aria-label={`${tt('search.toggleFavourite')} ${row.id}`}
                            title={tt('search.toggleFavourite')}
                            // Như dòng: nhấn chuột không lấy tiêu điểm của ô nhập.
                            onMouseDown={(event) => event.preventDefault()}
                            onClick={() => toggleStar(row.id)}
                        >
                            <Icon name="star" />
                        </button>
                    );
                }}
            />
            <p class="search-notice" role="status">
                {notice()}
            </p>
        </div>
    );
}
