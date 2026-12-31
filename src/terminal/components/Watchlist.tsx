/**
 * Danh mục theo dõi của thanh bên. Dựa trên broker_intelligence `components/Watchlist.tsx`
 * (`750b1eb`); đã sửa: viết lại bằng Solid; giá lấy từ `market-snapshot` (`boardQuote`), cổ
 * phiếu theo nghìn đồng; ô thêm mã là `SymbolSearch` (lọc ở máy chủ); bỏ kéo thả, menu từng
 * dòng, mở trong ô khác và cảnh báo (kế hoạch sau). Đổi chỗ bằng Alt+↑/↓ khi không sắp theo cột.
 * Dòng ở `WatchlistRow.tsx`, menu danh mục ở `WatchlistMenu.tsx`.
 */
import {
    createMemo,
    createSignal,
    For,
    lazy,
    onCleanup,
    onMount,
    Show,
    type Accessor,
    type JSX,
} from 'solid-js';
import type { Locale } from '@core/i18n';
import { terminalT } from '../i18n';
import type { NoticeStore } from '../state/notices';
import { defaultWatchColumns, type QuoteStore, type WatchlistStore } from '../state/watchlists';
import type { WorkspaceActions } from '../state/workspace';
import { nextSort, sortSymbols } from '../watchlist/sort';
import type { LayoutMode } from '../workspace/layout-mode';
import type { NameError } from '../workspace/names';
import type { TerminalWorkspace } from '../workspace/storage';
import { MAX_LIST_SYMBOLS, MAX_LISTS } from '../workspace/watchlists';
import { Icon } from './icons';
import { LazyMenu, LazyPanel } from './LazyPanel';
import { SymbolSearch } from './SymbolSearch';
import { columnValue, fitColumns, heading, SortHeader, WatchlistRow } from './WatchlistRow';

// Menu danh mục (nhập, xuất, cột) và ô đặt tên: chunk riêng, ngoài phần nạp ngay của `/chart`. Nút
// menu tải ngay khi danh mục dựng; ô đặt tên chỉ mở từ menu nên chunk đã có sẵn.
const WatchlistMenu = lazy(() =>
    import('./WatchlistMenu').then((m) => ({ default: m.WatchlistMenu })),
);
const ListNameForm = lazy(() =>
    import('./WatchlistMenu').then((m) => ({ default: m.ListNameForm })),
);

export interface WatchlistProps {
    lists: WatchlistStore;
    quotes: Pick<QuoteStore, 'quote'>;
    ws: TerminalWorkspace;
    actions: WorkspaceActions;
    locale: Locale;
    mode: Accessor<LayoutMode>;
    /** Báo chunk menu danh mục không tải được (`panel.loadFailed`). */
    notices?: Pick<NoticeStore, 'push'>;
}

export function Watchlist(props: WatchlistProps): JSX.Element {
    const tt = terminalT(props.locale);
    const st = () => props.lists.state;
    const act = () => props.lists.actions;
    const list = () => st().lists[st().active] ?? st().lists[0]!;
    const columns = () => st().columns ?? defaultWatchColumns(props.mode());
    const listName = (index: number) => {
        const name = st().lists[index]?.name ?? '';
        return index === 0 && name === '' ? tt('watchlist.defaultName') : name;
    };
    const shown = createMemo(() => {
        const sort = list().sort;
        return sortSymbols(list().symbols, sort, (s) =>
            columnValue(sort?.column ?? 'symbol', s, props.quotes.quote(s)),
        );
    });
    const activeSymbol = () => props.ws.slots[props.ws.activeSlot]?.symbol;
    // Bề rộng phần trong của hàng tiêu đề (bằng của dòng): thanh bên hẹp thì bớt cột cho khỏi chồng
    // chữ. Xuất CSV vẫn đủ mọi cột đã chọn.
    const [room, setRoom] = createSignal(0);
    let head: HTMLDivElement | undefined;
    onMount(() => {
        const measure = () => {
            const s = getComputedStyle(head!);
            const pad = (parseFloat(s.paddingLeft) || 0) + (parseFloat(s.paddingRight) || 0);
            setRoom(head!.clientWidth - pad);
        };
        measure();
        const seen = new ResizeObserver(measure);
        seen.observe(head!);
        onCleanup(() => seen.disconnect());
    });
    const fitted = () => fitColumns(columns(), room(), props.ws.uiScale, list().sort?.column);
    // Cột mã lấy phần còn lại nhưng không hẹp hơn 8ch: `ch` là chữ số thường, mã in đậm 7 chữ
    // ("VNINDEX") cần hơn 7ch; đủ cả cho "Symbol ▲". Mỗi cột số chọn một phần cố định, để các dòng
    // thẳng hàng.
    const grid = () =>
        `minmax(8ch, 1fr) ${fitted()
            .map(() => 'minmax(0, 78px)')
            .join(' ')}`;

    const [adding, setAdding] = createSignal(false);
    const [naming, setNaming] = createSignal<{
        kind: 'new' | 'rename' | 'duplicate';
        initial: string;
    } | null>(null);
    const [nameErr, setNameErr] = createSignal<NameError | null>(null);
    const [notice, setNotice] = createSignal('');
    let addButton: HTMLButtonElement | undefined;
    let menuButton: HTMLButtonElement | undefined;
    let rowsList: HTMLUListElement | undefined;

    /** Đủ 20 danh mục thì nói ra, không lặng lẽ bỏ qua. */
    const roomForList = () => {
        if (st().lists.length < MAX_LISTS) return true;
        setNotice(tt('watchlist.listsFull', { count: MAX_LISTS }));
        return false;
    };
    const startNaming = (kind: 'new' | 'rename' | 'duplicate') => {
        if (kind !== 'rename' && !roomForList()) return;
        setNameErr(null);
        setNaming({
            kind,
            initial:
                kind === 'rename'
                    ? list().name
                    : kind === 'duplicate'
                      ? tt('watchlist.copyName', { name: listName(st().active) })
                      : '',
        });
    };
    // Ô tên có tiêu điểm sắp bị gỡ: trả tiêu điểm về nút menu đã mở nó, kẻo rơi xuống `body`.
    const stopNaming = () => {
        setNaming(null);
        menuButton?.focus();
    };
    const commitName = (name: string) => {
        const kind = naming()?.kind;
        const error =
            kind === 'new'
                ? act().newList(name)
                : kind === 'rename'
                  ? act().rename(st().active, name)
                  : act().duplicate(st().active, name);
        setNameErr(error);
        if (error === null) stopNaming();
    };
    // Bỏ một dòng: tiêu điểm sang dòng kế (dòng cuối thì dòng trước), danh mục rỗng thì nút menu.
    const removeRow = (symbol: string) => {
        const at = shown().indexOf(symbol);
        act().remove(symbol);
        const rows = rowsList?.isConnected ? rowsList.querySelectorAll('.watchlist-row') : [];
        const next = rows[Math.min(at, rows.length - 1)] as HTMLElement | undefined;
        (next ?? menuButton)?.focus();
    };

    return (
        <section class="watchlist">
            <h2 class="sr-only">{tt('watchlist.title')}</h2>
            <div class="watchlist-lists">
                <select
                    aria-label={tt('watchlist.lists')}
                    onChange={(event) => act().select(Number(event.currentTarget.value))}
                >
                    <For each={st().lists}>
                        {(_l, i) => (
                            <option value={i()} selected={i() === st().active}>
                                {listName(i())}
                            </option>
                        )}
                    </For>
                </select>
                <button
                    ref={(el) => (addButton = el)}
                    type="button"
                    class="panel-action"
                    title={tt('watchlist.add')}
                    aria-label={tt('watchlist.add')}
                    aria-expanded={adding()}
                    onClick={() => setAdding((open) => !open)}
                >
                    <Icon name="plus" />
                </button>
                <LazyMenu
                    class="panel-action"
                    label={tt('watchlist.menu')}
                    face={<Icon name="more" />}
                    notices={props.notices}
                >
                    <WatchlistMenu
                        lists={props.lists}
                        quotes={props.quotes}
                        columns={columns()}
                        shown={shown()}
                        listName={listName(st().active)}
                        locale={props.locale}
                        onNaming={startNaming}
                        roomForList={roomForList}
                        onNotice={setNotice}
                        buttonRef={(el) => (menuButton = el)}
                    />
                </LazyMenu>
            </div>

            <Show when={naming()}>
                {(n) => (
                    <LazyPanel onFail={stopNaming} notices={props.notices}>
                        <ListNameForm
                            initial={n().initial}
                            error={nameErr()}
                            locale={props.locale}
                            onSave={commitName}
                            onCancel={stopNaming}
                        />
                    </LazyPanel>
                )}
            </Show>

            <Show when={adding()}>
                <div class="watchlist-picker">
                    <SymbolSearch
                        ws={props.ws}
                        actions={props.actions}
                        locale={props.locale}
                        onPick={(symbol) => {
                            const result = act().add(symbol);
                            setNotice(
                                result === 'full'
                                    ? tt('watchlist.full', { count: MAX_LIST_SYMBOLS })
                                    : '',
                            );
                        }}
                        onClose={() => {
                            setAdding(false);
                            addButton?.focus();
                        }}
                    />
                </div>
            </Show>

            {/* Một vùng đọc to luôn có sẵn: câu báo gắn cùng lúc với vùng của nó thì trình đọc
                màn hình có thể bỏ qua. */}
            <div role="status">
                <p class="watchlist-notice">{notice()}</p>
                <Show when={props.lists.undoNotice()}>
                    {(message) => (
                        <p class="watchlist-undo">
                            <span>{message()}</span>
                            <button
                                type="button"
                                class="btn btn-secondary"
                                onClick={() => act().undo()}
                            >
                                {tt('watchlist.undo')}
                            </button>
                        </p>
                    )}
                </Show>
                <Show when={props.lists.notSaved()}>
                    <p class="watchlist-notice">
                        {tt(
                            props.lists.notSaved() === 'newer'
                                ? 'notice.newerData'
                                : 'watchlist.notSaved',
                        )}
                    </p>
                </Show>
            </div>

            <div
                ref={(el) => (head = el)}
                class="watchlist-head"
                style={{ 'grid-template-columns': grid() }}
            >
                <For each={['symbol' as const, ...fitted()]}>
                    {(column) => (
                        <SortHeader
                            column={column}
                            label={tt(column === 'symbol' ? 'watchlist.symbol' : heading(column))}
                            short={column === 'changePercent' ? '%' : undefined}
                            dir={list().sort?.column === column ? list().sort!.dir : null}
                            onSort={() => act().setSort(nextSort(list().sort, column))}
                        />
                    )}
                </For>
            </div>

            <Show
                when={list().symbols.length > 0}
                fallback={<p class="watchlist-empty">{tt('watchlist.empty')}</p>}
            >
                <ul class="watchlist-rows" ref={(el) => (rowsList = el)}>
                    <For each={shown()}>
                        {(symbol) => (
                            <WatchlistRow
                                symbol={symbol}
                                columns={fitted()}
                                grid={grid()}
                                asset={props.quotes.quote(symbol)}
                                selected={symbol === activeSymbol()}
                                movable={list().sort === null}
                                locale={props.locale}
                                onOpen={() => props.actions.setSymbol(props.ws.activeSlot, symbol)}
                                onMove={(delta) => act().move(symbol, delta)}
                                onRemove={() => removeRow(symbol)}
                            />
                        )}
                    </For>
                </ul>
            </Show>
        </section>
    );
}
