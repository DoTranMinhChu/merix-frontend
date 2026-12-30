/**
 * Một dòng của danh mục theo dõi, tiêu đề cột bấm để sắp, và giá trị từng cột. Tách từ
 * `Watchlist.tsx` (dựa trên broker_intelligence `components/Watchlist.tsx`, `750b1eb`).
 *
 * Số thiếu hiện `NO_VALUE`, không bao giờ là 0: một dòng ghi 0,00 khẳng định điều dữ liệu chưa nói.
 */
import { For, Show, type JSX } from 'solid-js';
import { boardQuote, exchangeLabel } from '@core/api/board';
import type { MarketAsset } from '@core/api/market';
import type { Locale } from '@core/i18n';
import { NO_VALUE } from '@core/i18n/format';
import { toDisplayUnit } from '@merix/market';
import { signed } from '../format';
import { terminalT, type TerminalKey } from '../i18n';
import { formatNumber } from '../i18n/numbers';
import type { WatchColumn } from '../workspace/watchlists';
import { Icon } from './icons';

/**
 * Cột bỏ trước khi thanh bên quá hẹp, theo thứ tự: chữ trước số, đổi tuyệt đối trước phần trăm (hai
 * cột nói cùng một điều), giá sau cùng.
 */
const DROP_FIRST: readonly WatchColumn[] = [
    'exchange',
    'name',
    'volume',
    'change',
    'changePercent',
    'last',
];
/** Bề rộng tối thiểu ở tỉ lệ 1: cột mã (8ch in đậm), một cột số ("1,234.56", "+10.25%"), khe. */
const SYMBOL_MIN = 62;
const COLUMN_MIN = 60;
const GAP = 8;

/**
 * Các cột vừa `width` px (phần trong của dòng) ở tỉ lệ giao diện `scale`, giữ thứ tự của người
 * dùng; chưa đo (`width` 0) thì giữ hết. Danh mục 260 px với giá, đổi, phần trăm thì bỏ cột đổi.
 * Cột đang sắp (`keep`) không bao giờ bị bỏ: dòng xếp theo một cột không thấy thì người đọc không
 * hiểu thứ tự, cũng không biết vì sao Alt+↑/↓ không đổi chỗ được.
 */
export function fitColumns(
    columns: readonly WatchColumn[],
    width: number,
    scale: number,
    keep?: string,
): readonly WatchColumn[] {
    if (width <= 0) return columns;
    let kept = columns;
    const need = () => (SYMBOL_MIN + kept.length * COLUMN_MIN) * scale + kept.length * GAP;
    for (const column of DROP_FIRST) {
        if (need() <= width) break;
        if (column !== keep) kept = kept.filter((each) => each !== column);
    }
    return kept;
}

export const heading = (column: WatchColumn) =>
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

function cellOf(
    column: WatchColumn,
    symbol: string,
    asset: MarketAsset | undefined,
    locale: Locale,
): { text: string; class: string } {
    const v = columnValue(column, symbol, asset);
    if (v === null) return { text: NO_VALUE, class: numeric(column) ? 'num muted' : 'muted' };
    if (typeof v === 'string') return { text: v, class: 'muted' };
    const tone = asset ? (boardQuote(asset).tone ?? 'ref') : 'ref';
    if (column === 'last')
        return { text: formatNumber(v, locale, { precision: 2 }), class: `num ${tone}` };
    if (column === 'change') return { text: signed(v, locale), class: `num ${tone}` };
    if (column === 'changePercent') return { text: `${signed(v, locale)}%`, class: `num ${tone}` };
    return { text: formatNumber(v, locale, { compact: true }), class: 'num' };
}

/** Tiêu đề cột: bấm để sắp tăng, giảm, rồi về thứ tự của người dùng. */
export function SortHeader(props: {
    column: string;
    label: string;
    /** Chữ hiện thay cho `label` khi cột không đủ chỗ cho tên đầy đủ. */
    short?: string;
    dir: 'asc' | 'desc' | null;
    onSort(): void;
}): JSX.Element {
    return (
        <button
            type="button"
            class="watchlist-sort"
            classList={{ num: props.column !== 'symbol' && numeric(props.column) }}
            title={props.label}
            onClick={() => props.onSort()}
        >
            <Show when={props.short} fallback={props.label}>
                <span aria-hidden="true">{props.short}</span>
                <span class="sr-only">{props.label}</span>
            </Show>
            <Show when={props.dir}>
                {(d) => <span class="sort-arrow">{d() === 'asc' ? ' ▲' : ' ▼'}</span>}
            </Show>
        </button>
    );
}

export interface WatchlistRowProps {
    symbol: string;
    columns: readonly WatchColumn[];
    grid: string;
    asset: MarketAsset | undefined;
    selected: boolean;
    /** Đổi chỗ bằng Alt+↑/↓ được (danh mục đang theo thứ tự của người dùng). */
    movable: boolean;
    locale: Locale;
    onOpen(): void;
    onMove(delta: -1 | 1): void;
    onRemove(): void;
}

export function WatchlistRow(props: WatchlistRowProps): JSX.Element {
    const tt = terminalT(props.locale);
    return (
        <li>
            <button
                type="button"
                class="watchlist-row"
                classList={{ selected: props.selected }}
                style={{ 'grid-template-columns': props.grid }}
                aria-keyshortcuts={props.movable ? 'Alt+ArrowUp Alt+ArrowDown' : undefined}
                onClick={() => props.onOpen()}
                onKeyDown={(event) => {
                    if (!event.altKey || !props.movable) return;
                    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
                    event.preventDefault();
                    const row = event.currentTarget;
                    props.onMove(event.key === 'ArrowUp' ? -1 : 1);
                    // `<For>` dời chính nút này đi; trình duyệt bỏ tiêu điểm của nút bị tách khỏi
                    // cây, nên đặt lại để Alt+↑ bấm tiếp được.
                    row.focus();
                }}
            >
                <span class="ticker">{props.symbol}</span>
                <For each={props.columns}>
                    {(column) => {
                        const cell = () => cellOf(column, props.symbol, props.asset, props.locale);
                        return <span class={cell().class}>{cell().text}</span>;
                    }}
                </For>
            </button>
            <button
                type="button"
                class="row-button watchlist-remove"
                title={tt('watchlist.removeRow')}
                aria-label={`${tt('watchlist.removeRow')} ${props.symbol}`}
                onClick={() => props.onRemove()}
            >
                <Icon name="close" />
            </button>
        </li>
    );
}
