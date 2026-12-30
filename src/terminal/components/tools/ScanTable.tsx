/**
 * Bảng kết quả lọc mã: xếp theo cột, tìm mã, lọc theo sàn và danh mục ở trình duyệt. Ý của
 * `sortRows`, `filterRows`, `toCsv` từ broker_intelligence `analysis/grid.ts` (`750b1eb`); đã sửa:
 * dùng `sortSymbols` và `exportCsv` của danh mục, tìm theo mã, dựng từng 100 dòng, thêm hôm nay và giá
 * trị giao dịch của bảng giá. Bấm một dòng (`data-s`) là việc của trang chứa.
 */
import { createEffect, createMemo, createSignal, For, on, Show, type JSX } from 'solid-js';
import type { Exchange } from '@core/api/board';
import { exchangeLabel } from '@core/api/board';
import type { BoardItem } from '@core/api/marketBoard';
import { localePath, type Locale } from '@core/i18n';
import { billions, points, toneClass } from '@modules/workspace/board/boardTable';
import type { ScanRequest, ScanStatus } from '../../../tools/types';
import { dayOf } from '../../data/merixBars';
import { terminalT } from '../../i18n';
import { writeDate } from '../../i18n/dates';
import { editorT } from '../../i18n/editor';
import { formatNumber } from '../../i18n/numbers';
import { scanT } from '../../i18n/scan';
import { loadBoard } from '../../tools/scan';
import { downloadCsv, exportCsv } from '../../watchlist/io';
import { nextSort, sortSymbols, type WatchlistSort } from '../../watchlist/sort';
import { MAX_LIST_SYMBOLS } from '../../workspace/watchlists';
import { createLasting } from './kept';
import type { ScanPanelProps } from './ScanPanel';

const PAGE = 100;
const EXCHANGES: readonly Exchange[] = ['HSX', 'HNX', 'UPCOM'];

type Row = ScanStatus['rows'][number];
type FormulaColumn = ScanStatus['columns'][number];
/** Cột duy nhất của mẫu sẵn mang tên trong công thức. */
const PRESET_HEADS: Partial<Record<string, 'scan.close' | 'legend.volume'>> = {
    Close: 'scan.close',
    Volume: 'legend.volume',
};
interface Column {
    readonly key: string;
    readonly name: string;
    readonly left?: boolean;
    /** Chỉ có trong tệp CSV. */
    readonly fileOnly?: boolean;
    /** Chỉ có trên trang. */
    readonly onPage?: boolean;
    /** Có biểu đồ bên cạnh thì ẩn: con số đọc được ở đó. */
    readonly narrow?: boolean;
    tone?(row: Row): string;
    value(row: Row): string | number | null;
    text(row: Row): string | null;
    /** Giá trị trong tệp CSV, khi `value` là số chỉ để xếp. */
    csv?(row: Row): string | null;
}

export interface ScanTableProps extends Pick<
    ScanPanelProps,
    | 'onListed'
    | 'addToWatchlist'
    | 'removeFromWatchlist'
    | 'watchlist'
    | 'watchlistId'
    | 'watchlistName'
> {
    locale: Locale;
    result: ScanStatus;
    timeframe: ScanRequest['timeframe'];
    within: number;
    /** Mẫu sẵn: tên cột đổi ra tiếng của trang. */
    preset: boolean;
}

export function ScanTable(props: ScanTableProps): JSX.Element {
    const { locale } = props;
    const [t, et, tt] = [scanT(locale), editorT(locale), terminalT(locale)];
    const blank = (write: (value: number) => string) => (value: number | null | undefined) =>
        value == null || !Number.isFinite(value) ? '' : write(value);
    const price = (value: number, precision = 2) => formatNumber(value, locale, { precision });

    /** Dòng bảng giá của các mã trong kết quả. */
    const [boardOf, setBoardOf] = createSignal<
        ReadonlyMap<string, BoardItem> | 'loading' | 'failed'
    >('loading');
    const known = () => {
        const now = boardOf();
        return typeof now === 'string' ? null : now;
    };
    const toneOf = (symbol: string) => {
        const item = known()?.get(symbol);
        return item ? toneClass(item.tone) : '';
    };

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
            // Khung ngày, xét một nến: mọi dòng cùng một ngày, và câu ở trên đã nói ngày ấy.
            fileOnly: props.timeframe === '1D' && props.within === 1,
            name: t(props.timeframe === '1D' ? 'scan.date' : 'scan.barStart'),
            value: (row) => row.date,
            text: (row) => writeDate(row.date, locale),
        },
        {
            key: 'close',
            // Mẫu sẵn có khi tự nó đã mang cột này.
            fileOnly: props.preset && props.result.columns.some(({ name }) => name === 'Close'),
            narrow: props.within === 1 && props.result.columns.length > 0,
            name: t('scan.close'),
            value: (row) => row.close,
            text: (row) => blank(price)(row.close),
        },
        {
            key: 'volume',
            fileOnly: true,
            name: tt('legend.volume'),
            value: (row) => row.volume,
            text: (row) => blank((value) => formatNumber(value, locale))(row.volume),
        },
        ...props.result.columns.flatMap((column, i): Column[] => {
            const head = props.preset ? PRESET_HEADS[column.name] : undefined;
            const decimals = head === 'legend.volume' ? 0 : 2;
            const shown = props.preset ? { ...column, decimals } : column;
            return [
                {
                    key: `column ${i}`,
                    // Trùng cột luôn có trong tệp: chỉ hiện trên trang.
                    onPage: head !== undefined,
                    name: head ? (head === 'scan.close' ? t(head) : tt(head)) : column.name,
                    left: column.align === 'left',
                    value: (row) => row.values[i] ?? null,
                    text: (row) => blank((value) => write(shown, value))(row.values[i]),
                    ...(column.format === 'date' && { csv: (row) => blank(dayOf)(row.values[i]) }),
                },
            ];
        }),
        {
            key: 'today',
            onPage: true,
            name: t('scan.today'),
            value: ({ symbol }) => known()?.get(symbol)?.changePct ?? null,
            text: ({ symbol }) => known() && points(known()!.get(symbol)?.changePct ?? null),
            tone: ({ symbol }) => toneOf(symbol),
        },
        {
            key: 'traded',
            onPage: true,
            name: t('scan.traded'),
            value: ({ symbol }) => known()?.get(symbol)?.valueVnd ?? null,
            text: ({ symbol }) => known() && billions(known()!.get(symbol)?.valueVnd ?? null),
        },
    ]);
    const onPage = () => columns().filter(({ fileOnly }) => !fileOnly);

    /* -------------------------------------------------------- xếp, tìm, lọc */

    const [sort, setSort] = createLasting<WatchlistSort | null>('sort', null);
    const [query, setQuery] = createLasting('query', '');
    const [exchange, setExchange] = createLasting<Exchange | ''>('exchange', '');
    const [listOnly, setListOnly] = createLasting('listOnly', false);
    const [limit, setLimit] = createLasting('limit', PAGE);
    const [message, setMessage] = createSignal('');
    /** Các mã vừa thêm vào danh mục đang mở, còn bỏ ra được. */
    const [justAdded, setJustAdded] = createSignal<readonly string[]>([]);
    const canUndo = () => justAdded().some((symbol) => props.watchlist().includes(symbol));
    let addButton!: HTMLButtonElement;

    /** Trong lúc tải thì chỉ có sàn đang chọn. */
    const offered = createMemo(() => {
        const now = known();
        const here = new Set(props.result.rows.map(({ symbol }) => now?.get(symbol)?.exchange));
        return EXCHANGES.filter((each) => (now ? here.has(each) : each === exchange()));
    });
    let asking = 0;
    const askBoard = async () => {
        const mine = ++asking;
        setBoardOf('loading');
        const symbols = props.result.rows.map(({ symbol }) => symbol);
        const found = await loadBoard(symbols).catch(() => 'failed' as const);
        if (mine !== asking) return;
        setBoardOf(found);
        if (!known() || !offered().some((each) => each === exchange())) setExchange('');
    };
    const askAgain = () => boardOf() === 'failed' && void askBoard();
    createEffect(on(() => props.result, askBoard));
    /** Ô đang ghi một sàn mà bảng chưa lọc theo nó được. */
    const waiting = () => exchange() !== '' && boardOf() === 'loading';

    const bySymbol = createMemo(() => new Map(props.result.rows.map((row) => [row.symbol, row])));
    const rows = createMemo(() => {
        const text = query().trim().toUpperCase();
        const wanted = known() && exchange();
        const listed = listOnly() ? new Set(props.watchlist()) : null;
        const kept = [...bySymbol().keys()].filter(
            (symbol) =>
                symbol.includes(text) &&
                (!wanted || known()!.get(symbol)?.exchange === wanted) &&
                (listed === null || listed.has(symbol)),
        );
        // Chưa bấm cột nào thì như bảng của các điều kiện có sẵn: giao dịch nhiều đứng trước.
        const order = sort() ?? { column: 'traded', dir: 'desc' as const };
        const by = columns().find(({ key }) => key === order.column);
        return sortSymbols(kept, order, (symbol) =>
            by ? by.value(bySymbol().get(symbol)!) : symbol,
        ).map((symbol) => bySymbol().get(symbol)!);
    });
    createEffect(() => {
        rows();
        limit();
        if (boardOf() !== 'loading') props.onListed?.();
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
        const list = props.watchlistName;
        if (missing.length === 0) return void setMessage(t('scan.present', { list }));
        props.addToWatchlist(missing);
        const after = new Set(props.watchlist());
        const entered = missing.filter((symbol) => after.has(symbol));
        const added = entered.length;
        const left = missing.length - added;
        if (added > 0) setJustAdded(entered);
        setMessage(
            [
                ...(added > 0 ? [t('scan.added', { count: count(added), list })] : []),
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
        const cells = columns().filter(({ onPage }) => !onPage);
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

    const Heading = (head: {
        column: string;
        name: string;
        left?: boolean | undefined;
        narrow?: boolean | undefined;
    }) => {
        const dir = () => (sort()?.column === head.column ? sort()!.dir : null);
        return (
            <th
                scope="col"
                classList={{ l: head.left, 'scan-narrow': head.narrow }}
                aria-sort={
                    dir() === null ? undefined : dir() === 'asc' ? 'ascending' : 'descending'
                }
            >
                <button type="button" onClick={() => setSort(nextSort(sort(), head.column))}>
                    <bdi>{head.name}</bdi>
                </button>
            </th>
        );
    };

    return (
        <div class="scan-found">
            <details class="scan-more-tools">
                <summary>
                    {t('scan.tools')}
                    <span role="status">
                        {t('scan.count', { count: formatNumber(rows().length, locale) })}
                    </span>
                </summary>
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
                        onChange={(event) =>
                            setExchange(event.currentTarget.value as Exchange | '')
                        }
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
                        {t('scan.listOnly', { list: props.watchlistName })}
                    </label>
                    <button
                        ref={(el) => (addButton = el)}
                        type="button"
                        class="btn btn-secondary"
                        disabled={rows().length === 0 || waiting()}
                        onClick={addAll}
                    >
                        {t('scan.addAll', { list: props.watchlistName })}
                    </button>
                    <button
                        type="button"
                        class="btn btn-secondary"
                        disabled={rows().length === 0 || waiting()}
                        onClick={toCsv}
                    >
                        {t('scan.csv')}
                    </button>
                </div>
            </details>
            <p class="scan-note" role="status">
                {message()}
            </p>
            <Show when={boardOf() === 'failed'}>
                <p class="scan-problem" role="alert">
                    {t('scan.boardFailed')}
                    <button type="button" class="btn btn-secondary" onClick={askAgain}>
                        {tt('legend.retry')}
                    </button>
                </p>
            </Show>
            <Show when={canUndo()}>
                <p>
                    <button type="button" class="btn btn-secondary" onClick={undoAdd}>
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
                    <table class="grid-table scan-table">
                        <thead>
                            <tr>
                                <Heading column="symbol" name={tt('watchlist.symbol')} left />
                                <For each={onPage()}>
                                    {({ key, name, left, narrow }) => (
                                        <Heading
                                            column={key}
                                            name={name}
                                            left={left}
                                            narrow={narrow}
                                        />
                                    )}
                                </For>
                            </tr>
                        </thead>
                        <tbody>
                            <For each={rows().slice(0, limit())}>
                                {(row) => (
                                    <tr data-s={row.symbol}>
                                        <th scope="row" class="l">
                                            <a
                                                class={toneOf(row.symbol)}
                                                href={localePath(locale, `/asset/${row.symbol}`)}
                                                title={known()?.get(row.symbol)?.name}
                                            >
                                                {row.symbol}
                                            </a>
                                        </th>
                                        <For each={onPage()}>
                                            {({ left, text, tone, narrow }) => (
                                                <td
                                                    class={left ? 'l' : tone?.(row)}
                                                    classList={{ 'scan-narrow': narrow }}
                                                >
                                                    {text(row)}
                                                </td>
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
                            class="btn btn-secondary scan-more"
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
