/**
 * Bảng kết quả lọc mã: xếp theo cột, tìm mã, lọc theo sàn và danh mục ở trình duyệt. Ý của
 * `sortRows`, `filterRows`, `toCsv` từ broker_intelligence `analysis/grid.ts` (`750b1eb`); đã sửa:
 * dùng `sortSymbols` và `exportCsv` của danh mục, tìm theo mã, dựng từng 100 dòng.
 */
import { createEffect, createMemo, createSignal, For, on, Show, type JSX } from 'solid-js';
import type { Exchange } from '@core/api/board';
import { exchangeLabel } from '@core/api/board';
import type { Locale } from '@core/i18n';
import type { ScanRequest, ScanStatus } from '../../../tools/types';
import { dayOf } from '../../data/merixBars';
import { terminalT } from '../../i18n';
import { writeDate } from '../../i18n/dates';
import { editorT } from '../../i18n/editor';
import { formatNumber } from '../../i18n/numbers';
import { scanT } from '../../i18n/scan';
import { loadExchanges } from '../../tools/scan';
import { downloadCsv, exportCsv } from '../../watchlist/io';
import { nextSort, sortSymbols, type WatchlistSort } from '../../watchlist/sort';
import { MAX_LIST_SYMBOLS } from '../../workspace/watchlists';
import { createKept } from './kept';
import type { ScanPanelProps } from './ScanPanel';

const PAGE = 100;
const EXCHANGES: readonly Exchange[] = ['HSX', 'HNX', 'UPCOM'];

type Row = ScanStatus['rows'][number];
type FormulaColumn = ScanStatus['columns'][number];
interface Column {
    readonly key: string;
    readonly name: string;
    readonly left?: boolean;
    value(row: Row): string | number | null;
    text(row: Row): string;
    /** Giá trị trong tệp CSV, khi `value` là số chỉ để xếp. */
    csv?(row: Row): string | null;
}

export interface ScanTableProps extends Pick<
    ScanPanelProps,
    'openSymbol' | 'addToWatchlist' | 'removeFromWatchlist' | 'watchlist' | 'watchlistId'
> {
    locale: Locale;
    result: ScanStatus;
    timeframe: ScanRequest['timeframe'];
    /** Mẫu sẵn: cột của công thức trùng giá đóng cửa và khối lượng thì chỉ hiện một lần. */
    preset: boolean;
}

export function ScanTable(props: ScanTableProps): JSX.Element {
    const { locale } = props;
    const [t, et, tt] = [scanT(locale), editorT(locale), terminalT(locale)];
    const blank = (write: (value: number) => string) => (value: number | null | undefined) =>
        value == null || !Number.isFinite(value) ? '' : write(value);
    const price = (value: number, precision = 2) => formatNumber(value, locale, { precision });

    /** Như thẻ "Kết quả" của trình soạn. */
    const write = ({ format, decimals }: FormulaColumn, value: number): string => {
        if (format === 'date') return writeDate(dayOf(value), locale);
        if (format === 'boolean') return value === 0 ? '' : et('results.yes');
        if (format === 'percent') return `${price(value, decimals ?? 2)}%`;
        if (format === 'price') return price(value, decimals ?? 2);
        return formatNumber(value, locale, decimals === null ? {} : { precision: decimals });
    };
    const columns = createMemo((): readonly Column[] => [
        {
            key: 'date',
            name: t(props.timeframe === '1D' ? 'scan.date' : 'scan.barStart'),
            value: (row) => row.date,
            text: (row) => writeDate(row.date, locale),
        },
        {
            key: 'close',
            name: t('scan.close'),
            value: (row) => row.close,
            text: (row) => blank(price)(row.close),
        },
        {
            key: 'volume',
            name: tt('legend.volume'),
            value: (row) => row.volume,
            text: (row) => blank((value) => formatNumber(value, locale))(row.volume),
        },
        ...props.result.columns.flatMap((column, i): Column[] => {
            if (props.preset && ['Close', 'Volume'].includes(column.name)) return [];
            const shown = props.preset ? { ...column, decimals: 2 } : column;
            return [
                {
                    key: `column ${i}`,
                    name: column.name,
                    left: column.align === 'left',
                    value: (row) => row.values[i] ?? null,
                    text: (row) => blank((value) => write(shown, value))(row.values[i]),
                    ...(column.format === 'date' && { csv: (row) => blank(dayOf)(row.values[i]) }),
                },
            ];
        }),
    ]);

    /* -------------------------------------------------------- xếp, tìm, lọc */

    const [sort, setSort] = createKept<WatchlistSort | null>('sort', null);
    const [query, setQuery] = createKept('query', '');
    const [exchange, setExchange] = createKept<Exchange | ''>('exchange', '');
    const [listOnly, setListOnly] = createKept('listOnly', false);
    const [limit, setLimit] = createKept('limit', PAGE);
    const [message, setMessage] = createSignal('');
    /** Các mã vừa thêm vào danh mục đang mở, còn bỏ ra được. */
    const [justAdded, setJustAdded] = createSignal<readonly string[]>([]);
    const canUndo = () => justAdded().some((symbol) => props.watchlist().includes(symbol));
    let addButton!: HTMLButtonElement;

    /** Sàn của các mã trong kết quả, để ô chọn chỉ có sàn lọc ra được gì đó. */
    const [exchangeOf, setExchangeOf] = createSignal<
        ReadonlyMap<string, string | null> | 'loading' | 'failed'
    >('loading');
    const known = () => {
        const now = exchangeOf();
        return typeof now === 'string' ? null : now;
    };
    /** Trong lúc tải thì chỉ có sàn đang chọn. */
    const offered = createMemo(() => {
        const now = known();
        const here = new Set(props.result.rows.map(({ symbol }) => now?.get(symbol)));
        return EXCHANGES.filter((each) => (now ? here.has(each) : each === exchange()));
    });
    let asking = 0;
    const askExchanges = async () => {
        const mine = ++asking;
        setExchangeOf('loading');
        const symbols = props.result.rows.map(({ symbol }) => symbol);
        const found = await loadExchanges(symbols).catch(() => 'failed' as const);
        if (mine !== asking) return;
        // Bản riêng: kho nhớ chung là một `Map` duy nhất, đặt lại nó thì không có gì được tính lại.
        setExchangeOf(typeof found === 'string' ? found : new Map(found));
        if (!known() || !offered().some((each) => each === exchange())) setExchange('');
    };
    const askAgain = () => exchangeOf() === 'failed' && void askExchanges();
    createEffect(on(() => props.result, askExchanges));
    /** Ô đang ghi một sàn mà bảng chưa lọc theo nó được. */
    const waiting = () => exchange() !== '' && exchangeOf() === 'loading';
    const exchangeNote = () => {
        if (exchangeOf() === 'failed') return t('scan.exchangeFailed');
        return waiting() ? t('scan.exchangeLoading') : '';
    };

    const bySymbol = createMemo(() => new Map(props.result.rows.map((row) => [row.symbol, row])));
    const rows = createMemo(() => {
        const text = query().trim().toUpperCase();
        const wanted = known() && exchange();
        const listed = listOnly() ? new Set(props.watchlist()) : null;
        const kept = [...bySymbol().keys()].filter(
            (symbol) =>
                symbol.includes(text) &&
                (!wanted || known()!.get(symbol) === wanted) &&
                (listed === null || listed.has(symbol)),
        );
        const by = columns().find(({ key }) => key === sort()?.column);
        return sortSymbols(kept, sort(), (symbol) =>
            by ? by.value(bySymbol().get(symbol)!) : symbol,
        ).map((symbol) => bySymbol().get(symbol)!);
    });
    // Danh sách khác thì về 100 dòng đầu; kết quả có cột khác thì cách xếp cũ hết nghĩa.
    createEffect(
        on([() => props.result, query, exchange, listOnly, sort], () => setLimit(PAGE), {
            defer: true,
        }),
    );
    createEffect(
        on(
            () =>
                columns()
                    .map(({ name }) => name)
                    .join('\n'),
            () => setSort(null),
            { defer: true },
        ),
    );
    // Danh mục khác được mở thì câu vừa nói và lệnh hoàn tác không còn là của nó.
    createEffect(
        on(
            [() => props.result, () => props.watchlistId],
            () => {
                setMessage('');
                setJustAdded([]);
            },
            { defer: true },
        ),
    );

    /* ---------------------------------------------------------------- việc */

    const count = (value: number) => formatNumber(value, locale);
    const addAll = () => {
        const before = new Set(props.watchlist());
        const missing = rows()
            .map(({ symbol }) => symbol)
            .filter((symbol) => !before.has(symbol));
        if (missing.length === 0) return void setMessage(t('scan.present'));
        props.addToWatchlist(missing);
        const after = new Set(props.watchlist());
        const entered = missing.filter((symbol) => after.has(symbol));
        const added = entered.length;
        const left = missing.length - added;
        if (added > 0) setJustAdded(entered);
        setMessage(
            [
                ...(added > 0 ? [t('scan.added', { count: count(added) })] : []),
                ...(left === 0
                    ? []
                    : after.size >= MAX_LIST_SYMBOLS
                      ? [t('scan.full', { count: count(left), max: MAX_LIST_SYMBOLS })]
                      : [t('scan.notAdded', { count: count(left) })]),
            ].join(' '),
        );
    };
    const undoAdd = () => {
        const now = new Set(props.watchlist());
        const symbols = justAdded().filter((symbol) => now.has(symbol));
        props.removeFromWatchlist(symbols);
        setJustAdded([]);
        setMessage(t('scan.undone', { count: count(symbols.length) }));
        // Nút hoàn tác vừa mất.
        addButton.focus();
    };
    const toCsv = () => {
        const cells = columns();
        // Giá trị chứ không phải chữ của ô: "1,656.09" là chữ với bảng tính.
        const csv = exportCsv(
            rows().map(({ symbol }) => symbol),
            [tt('watchlist.symbol'), ...cells.map(({ name }) => name)],
            (symbol) => [
                symbol,
                ...cells.map(({ csv, value }) => (csv ?? value)(bySymbol().get(symbol)!)),
            ],
        );
        const day = (props.result.session ?? '').replaceAll('-', '');
        downloadCsv(`scan_${props.timeframe}_${day}.csv`, csv);
    };

    const Heading = (head: { column: string; name: string; left?: boolean | undefined }) => {
        const dir = () => (sort()?.column === head.column ? sort()!.dir : null);
        return (
            <th
                scope="col"
                classList={{ left: head.left }}
                aria-sort={
                    dir() === null ? undefined : dir() === 'asc' ? 'ascending' : 'descending'
                }
            >
                <button
                    type="button"
                    title={head.name}
                    onClick={() => setSort(nextSort(sort(), head.column))}
                >
                    <bdi>{head.name}</bdi>
                    <span class="sort-arrow" aria-hidden="true">
                        {dir() === null ? '' : dir() === 'asc' ? ' ▲' : ' ▼'}
                    </span>
                </button>
            </th>
        );
    };

    return (
        <div class="scan-found">
            <div class="scan-tools">
                <input
                    type="search"
                    value={query()}
                    placeholder={t('scan.search')}
                    aria-label={t('scan.search')}
                    onInput={(event) => setQuery(event.currentTarget.value)}
                />
                <select
                    aria-label={tt('watchlist.columnExchange')}
                    onFocus={askAgain}
                    // Ô đang có tiêu điểm thì bấm lại không sinh `focus`.
                    onPointerDown={askAgain}
                    onChange={(event) => setExchange(event.currentTarget.value as Exchange | '')}
                >
                    <option value="" selected={exchange() === ''}>
                        {t('scan.everyExchange')}
                    </option>
                    <For each={offered()}>
                        {(each) => (
                            <option value={each} selected={exchange() === each}>
                                {exchangeLabel(each)}
                            </option>
                        )}
                    </For>
                </select>
                <label class="scan-check">
                    <input
                        type="checkbox"
                        checked={listOnly()}
                        onChange={(event) => setListOnly(event.currentTarget.checked)}
                    />
                    {t('scan.listOnly')}
                </label>
                <span class="scan-count" role="status">
                    {t('scan.count', { count: formatNumber(rows().length, locale) })}
                </span>
                <button
                    ref={(el) => (addButton = el)}
                    type="button"
                    class="props-text-button"
                    disabled={rows().length === 0 || waiting()}
                    onClick={addAll}
                >
                    {t('scan.addAll')}
                </button>
                <button
                    type="button"
                    class="props-text-button"
                    disabled={rows().length === 0 || waiting()}
                    onClick={toCsv}
                >
                    {t('scan.csv')}
                </button>
            </div>
            <p class="scan-note" role="status">
                {[exchangeNote(), message()].filter(Boolean).join(' ')}
            </p>
            <Show when={canUndo()}>
                <p>
                    <button type="button" class="props-text-button" onClick={undoAdd}>
                        {t('scan.undo')}
                    </button>
                </p>
            </Show>
            <Show
                when={rows().length > 0}
                fallback={
                    <p class="scan-empty">
                        {t(props.result.rows.length === 0 ? 'scan.none' : 'scan.noneLeft')}
                    </p>
                }
            >
                <div class="scan-frame">
                    <table class="scan-table">
                        <thead>
                            <tr>
                                <Heading column="symbol" name={tt('watchlist.symbol')} left />
                                <For each={columns()}>
                                    {({ key, name, left }) => (
                                        <Heading column={key} name={name} left={left} />
                                    )}
                                </For>
                            </tr>
                        </thead>
                        <tbody>
                            <For each={rows().slice(0, limit())}>
                                {(row) => (
                                    <tr
                                        onClick={(event) => {
                                            event.currentTarget.querySelector('button')?.focus();
                                            props.openSymbol(row.symbol);
                                        }}
                                    >
                                        <th scope="row">
                                            <button
                                                type="button"
                                                title={t('scan.open', { symbol: row.symbol })}
                                            >
                                                {row.symbol}
                                            </button>
                                        </th>
                                        <For each={columns()}>
                                            {({ left, text }) => (
                                                <td classList={{ left }}>{text(row)}</td>
                                            )}
                                        </For>
                                    </tr>
                                )}
                            </For>
                        </tbody>
                    </table>
                    <Show when={rows().length > limit()}>
                        <button
                            type="button"
                            class="props-text-button scan-more"
                            onClick={() => setLimit((now) => now + PAGE)}
                        >
                            {t('scan.more', {
                                count: Math.min(PAGE, rows().length - limit()),
                                left: formatNumber(rows().length - limit(), locale),
                            })}
                        </button>
                    </Show>
                </div>
            </Show>
        </div>
    );
}
