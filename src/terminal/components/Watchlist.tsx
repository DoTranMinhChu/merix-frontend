/**
 * Danh mục theo dõi của thanh bên. Dựa trên broker_intelligence `components/Watchlist.tsx`
 * (`750b1eb`); đã sửa: viết lại bằng Solid; giá lấy từ `market-snapshot` (`boardQuote`), cổ
 * phiếu theo nghìn đồng; ô thêm mã là `SymbolSearch` (lọc ở máy chủ); bỏ kéo thả, menu từng
 * dòng, mở trong ô khác và cảnh báo (kế hoạch sau). Đổi chỗ bằng Alt+↑/↓ khi không sắp theo cột.
 *
 * Số thiếu hiện "—", không bao giờ là 0: một dòng ghi 0,00 khẳng định điều dữ liệu chưa nói.
 */
import { createMemo, createSignal, For, Show, type Accessor, type JSX } from 'solid-js';
import { boardQuote, exchangeLabel } from '@core/api/board';
import type { MarketAsset } from '@core/api/market';
import { errorMessage, useTranslations, type Locale } from '@core/i18n';
import { toDisplayUnit } from '@merix/market';
import { terminalT, type TerminalKey } from '../i18n';
import { formatNumber } from '../i18n/numbers';
import { defaultWatchColumns, type QuoteStore, type WatchlistStore } from '../state/watchlists';
import type { WorkspaceActions } from '../state/workspace';
import { download, exportCsv, exportTxt, MAX_IMPORT_BYTES, shortList } from '../watchlist/io';
import { nextSort, sortSymbols } from '../watchlist/sort';
import type { LayoutMode } from '../workspace/layout-mode';
import type { NameError } from '../workspace/names';
import type { TerminalWorkspace } from '../workspace/storage';
import {
    MAX_LIST_SYMBOLS,
    MAX_LISTS,
    WATCH_COLUMNS,
    type WatchColumn,
} from '../workspace/watchlists';
import { Icon } from './icons';
import { MenuButton } from './MenuButton';
import { SymbolSearch } from './SymbolSearch';

export interface WatchlistProps {
    lists: WatchlistStore;
    quotes: Pick<QuoteStore, 'quote'>;
    ws: TerminalWorkspace;
    actions: WorkspaceActions;
    locale: Locale;
    mode: Accessor<LayoutMode>;
}

const heading = (column: WatchColumn) =>
    `watchlist.column${column[0]!.toUpperCase()}${column.slice(1)}` as TerminalKey;
const numeric = (column: string) => column !== 'name' && column !== 'exchange';
const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Giá trị một cột theo đơn vị hiển thị (nghìn đồng, điểm, phần trăm), dùng để sắp và xuất CSV;
 * `null` khi không có.
 */
export function columnValue(
    column: string,
    symbol: string,
    asset: MarketAsset | undefined,
): number | string | null {
    if (column === 'symbol') return symbol;
    if (!asset) return null;
    if (column === 'name') return asset.name || null;
    if (column === 'exchange') return exchangeLabel(asset.exchange) || null;
    const q = boardQuote(asset);
    const unit = asset.level === 'STOCK' ? 'VND' : 'POINT';
    const shown = (v: number | null) => (v === null ? null : round2(toDisplayUnit(v, unit)));
    if (column === 'last') return shown(q.price);
    if (column === 'change') return shown(q.change);
    if (column === 'changePercent') return q.changePct === null ? null : round2(q.changePct * 100);
    if (column === 'volume') return q.volume;
    return null;
}

/** Số có dấu: `+0,35`, `−0,35` (dấu trừ thật), `0,00`. */
export const signed = (v: number, locale: Locale) =>
    (v > 0 ? '+' : v < 0 ? '\u2212' : '') + formatNumber(Math.abs(v), locale, { precision: 2 });

function cellOf(
    column: WatchColumn,
    symbol: string,
    asset: MarketAsset | undefined,
    locale: Locale,
): { text: string; class: string } {
    const v = columnValue(column, symbol, asset);
    if (v === null) return { text: '—', class: numeric(column) ? 'num muted' : 'muted' };
    if (typeof v === 'string') return { text: v, class: 'muted' };
    const tone = asset ? (boardQuote(asset).tone ?? 'ref') : 'ref';
    if (column === 'last')
        return { text: formatNumber(v, locale, { precision: 2 }), class: `num ${tone}` };
    if (column === 'change') return { text: signed(v, locale), class: `num ${tone}` };
    if (column === 'changePercent') return { text: `${signed(v, locale)}%`, class: `num ${tone}` };
    return { text: formatNumber(v, locale, { compact: true }), class: 'num' };
}

export function Watchlist(props: WatchlistProps): JSX.Element {
    const t = useTranslations(props.locale);
    const tt = terminalT(props.locale);
    const st = () => props.lists.state;
    const act = () => props.lists.actions;
    const list = () => st().lists[st().active] ?? st().lists[0]!;
    const isDefault = () => st().active === 0;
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
    // Cột mã lấy phần còn lại; mỗi cột chọn một phần cố định, để các dòng thẳng hàng.
    const grid = () =>
        `minmax(0, 1fr) ${columns()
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
    let fileInput: HTMLInputElement | undefined;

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
    const commitName = (name: string) => {
        const kind = naming()?.kind;
        const error =
            kind === 'new'
                ? act().newList(name)
                : kind === 'rename'
                  ? act().rename(st().active, name)
                  : act().duplicate(st().active, name);
        setNameErr(error);
        if (error === null) setNaming(null);
    };

    const exportAs = (kind: 'txt' | 'csv') => {
        const base = listName(st().active).replace(/[\\/:*?"<>|]/gu, '_');
        if (kind === 'txt') return download(`${base}.txt`, exportTxt(shown()), 'text/plain');
        const cols = columns();
        const header = [tt('watchlist.symbol'), ...cols.map((c) => tt(heading(c)))];
        // Giá trị chứ không phải chữ của ô: "1.656,09" và "68 Tr" là chữ với bảng tính.
        const row = (s: string) => [
            s,
            ...cols.map((c) => columnValue(c, s, props.quotes.quote(s))),
        ];
        download(`${base}.csv`, exportCsv(shown(), header, row), 'text/csv');
    };

    const onFile = (input: HTMLInputElement) => {
        const file = input.files?.[0];
        input.value = '';
        if (!file) return;
        // Không đọc tệp quá lớn để là một danh mục: tệp nhầm sẽ làm treo thẻ.
        if (file.size > MAX_IMPORT_BYTES) return setNotice(tt('watchlist.importTooLarge'));
        file.text()
            .then((text) => act().importFile(file.name, text))
            .then(
                ({ added, skipped, truncated }) => {
                    const over = truncated
                        ? ` · ${tt('watchlist.importTruncated', { count: truncated })}`
                        : '';
                    if (added.length === 0) return setNotice(tt('watchlist.importEmpty') + over);
                    const done =
                        added.length === 1
                            ? tt('watchlist.importedOne')
                            : tt('watchlist.imported', { count: added.length });
                    const rest = skipped.length
                        ? ` · ${tt('watchlist.skipped', { count: skipped.length, list: shortList(skipped) })}`
                        : '';
                    setNotice(done + rest + over);
                },
                (error: { code?: string; message?: string }) =>
                    setNotice(
                        error.code === 'TOO_LARGE'
                            ? tt('watchlist.importTooLarge')
                            : error.code === 'LISTS_FULL'
                              ? tt('watchlist.listsFull', { count: MAX_LISTS })
                              : errorMessage(t, { ...error, code: error.code ?? 'UNKNOWN' }),
                    ),
            );
    };

    const item = (label: string, run: () => void, disabled = false) => (
        <button type="button" role="menuitem" class="flyout-item" disabled={disabled} onClick={run}>
            {label}
        </button>
    );

    const header = (column: string, label: string) => {
        const dir = () => (list().sort?.column === column ? list().sort!.dir : null);
        return (
            <button
                type="button"
                class="watchlist-sort"
                classList={{ num: column !== 'symbol' && numeric(column) }}
                title={label}
                onClick={() => act().setSort(nextSort(list().sort, column))}
            >
                {label}
                <Show when={dir()}>
                    {(d) => <span class="sort-arrow">{d() === 'asc' ? ' ▲' : ' ▼'}</span>}
                </Show>
            </button>
        );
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
                <MenuButton
                    class="panel-action"
                    label={tt('watchlist.menu')}
                    align="right"
                    menu={(close) => {
                        const then = (run: () => void) => () => {
                            close();
                            run();
                        };
                        const empty = () => list().symbols.length === 0;
                        return (
                            <>
                                {item(
                                    tt('watchlist.newList'),
                                    then(() => startNaming('new')),
                                )}
                                <Show when={!isDefault()}>
                                    {item(
                                        tt('watchlist.renameList'),
                                        then(() => startNaming('rename')),
                                    )}
                                </Show>
                                {item(
                                    tt('watchlist.duplicateList'),
                                    then(() => startNaming('duplicate')),
                                )}
                                {item(tt('watchlist.clearList'), then(act().clear), empty())}
                                <Show when={!isDefault()}>
                                    {item(
                                        tt('watchlist.removeList'),
                                        then(() => act().removeList(st().active)),
                                    )}
                                </Show>
                                <div class="menu-separator" role="separator" />
                                {item(
                                    tt('watchlist.import'),
                                    then(() => roomForList() && fileInput?.click()),
                                )}
                                {item(
                                    tt('watchlist.exportTxt'),
                                    then(() => exportAs('txt')),
                                    empty(),
                                )}
                                {item(
                                    tt('watchlist.exportCsv'),
                                    then(() => exportAs('csv')),
                                    empty(),
                                )}
                                <div class="menu-separator" role="separator" />
                                <p class="menu-heading">{tt('watchlist.columns')}</p>
                                <For each={WATCH_COLUMNS}>
                                    {(column) => {
                                        const on = () => columns().includes(column);
                                        return (
                                            <button
                                                type="button"
                                                role="menuitemcheckbox"
                                                class="flyout-item"
                                                aria-checked={on()}
                                                // Giữ menu mở: thường chọn vài cột một lượt.
                                                onClick={() =>
                                                    act().setColumns(
                                                        WATCH_COLUMNS.filter((each) =>
                                                            each === column
                                                                ? !on()
                                                                : columns().includes(each),
                                                        ),
                                                    )
                                                }
                                            >
                                                <span class="menu-check" aria-hidden="true">
                                                    {on() ? '✓' : ''}
                                                </span>
                                                {tt(heading(column))}
                                            </button>
                                        );
                                    }}
                                </For>
                            </>
                        );
                    }}
                >
                    <Icon name="more" />
                </MenuButton>
                <input
                    ref={(el) => (fileInput = el)}
                    type="file"
                    hidden
                    accept=".txt,.csv,text/plain,text/csv"
                    onChange={(event) => onFile(event.currentTarget)}
                />
            </div>

            <Show when={naming()}>
                {(n) => (
                    <form
                        class="name-field watchlist-name"
                        onSubmit={(event) => {
                            event.preventDefault();
                            const input = event.currentTarget.elements.namedItem('name');
                            commitName((input as HTMLInputElement).value);
                        }}
                    >
                        <input
                            ref={(el) => queueMicrotask(() => el.focus())}
                            name="name"
                            aria-label={tt('watchlist.listName')}
                            value={n().initial}
                            aria-invalid={nameErr() !== null}
                            onKeyDown={(event) => {
                                if (event.key !== 'Escape') return;
                                // Chỉ đóng ô tên: ngăn kéo quanh nó xem `defaultPrevented`.
                                event.preventDefault();
                                setNaming(null);
                            }}
                        />
                        <span class="name-actions">
                            <button type="submit" class="name-button">
                                {tt('names.save')}
                            </button>
                            <button
                                type="button"
                                class="name-button"
                                onClick={() => setNaming(null)}
                            >
                                {tt('names.cancel')}
                            </button>
                        </span>
                        <Show when={nameErr()}>
                            {(err) => <span class="name-error">{tt(`names.${err()}`)}</span>}
                        </Show>
                    </form>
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
                            <button type="button" class="name-button" onClick={() => act().undo()}>
                                {tt('watchlist.undo')}
                            </button>
                        </p>
                    )}
                </Show>
                <Show when={props.lists.notSaved()}>
                    <p class="watchlist-notice">{tt('watchlist.notSaved')}</p>
                </Show>
            </div>

            <div class="watchlist-head" style={{ 'grid-template-columns': grid() }}>
                {header('symbol', tt('watchlist.symbol'))}
                <For each={columns()}>{(c) => header(c, tt(heading(c)))}</For>
            </div>

            <Show
                when={list().symbols.length > 0}
                fallback={<p class="watchlist-empty">{tt('watchlist.empty')}</p>}
            >
                <ul class="watchlist-rows">
                    <For each={shown()}>
                        {(symbol) => (
                            <li>
                                <button
                                    type="button"
                                    class="watchlist-row"
                                    classList={{ selected: symbol === activeSymbol() }}
                                    style={{ 'grid-template-columns': grid() }}
                                    aria-keyshortcuts={
                                        list().sort === null
                                            ? 'Alt+ArrowUp Alt+ArrowDown'
                                            : undefined
                                    }
                                    onClick={() =>
                                        props.actions.setSymbol(props.ws.activeSlot, symbol)
                                    }
                                    onKeyDown={(event) => {
                                        if (!event.altKey || list().sort !== null) return;
                                        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')
                                            return;
                                        event.preventDefault();
                                        const row = event.currentTarget;
                                        act().move(symbol, event.key === 'ArrowUp' ? -1 : 1);
                                        // `<For>` dời chính nút này đi; trình duyệt bỏ tiêu điểm của
                                        // nút bị tách khỏi cây, nên đặt lại để Alt+↑ bấm tiếp được.
                                        row.focus();
                                    }}
                                >
                                    <span class="ticker">{symbol}</span>
                                    <For each={columns()}>
                                        {(column) => {
                                            const cell = () =>
                                                cellOf(
                                                    column,
                                                    symbol,
                                                    props.quotes.quote(symbol),
                                                    props.locale,
                                                );
                                            return <span class={cell().class}>{cell().text}</span>;
                                        }}
                                    </For>
                                </button>
                                <button
                                    type="button"
                                    class="row-button watchlist-remove"
                                    title={tt('watchlist.removeRow')}
                                    aria-label={`${tt('watchlist.removeRow')} ${symbol}`}
                                    onClick={() => act().remove(symbol)}
                                >
                                    <Icon name="close" />
                                </button>
                            </li>
                        )}
                    </For>
                </ul>
            </Show>
        </section>
    );
}
