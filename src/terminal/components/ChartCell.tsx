/**
 * Một ô của lưới: khung có sẵn chiều cao để `mountChartCell` gắn engine, và dòng trạng thái khi ô
 * đang tải, chưa có dữ liệu giá hay lỗi. Dựa trên broker_intelligence `components/ChartPanel.tsx`
 * (`750b1eb`), chỉ phần 1b; phần engine nằm trong `chartCell.ts`.
 */
import { createEffect, createSignal, onCleanup, onMount, type JSX } from 'solid-js';
import { useTranslations, type Locale } from '@core/i18n';
import { statusText } from '../assetChart';
import { mountChartCell, type CellState, type CellStatus } from '../chartCell';
import type { ChartLink } from '../workspace/link';
import type { ChartSlot, SyncState } from '../workspace/storage';

export interface ChartCellProps {
    index: number;
    slot: ChartSlot;
    active: boolean;
    link: ChartLink;
    sync: SyncState;
    locale: Locale;
    onFocus(): void;
    children?: JSX.Element;
}

const KEYS = ['symbol', 'timeframe', 'seriesType', 'range'] as const;

/** Bản chụp thuần: store sửa ô tại chỗ, nên phải giữ giá trị chứ không giữ tham chiếu. */
const snapshot = (slot: ChartSlot): CellState => ({
    symbol: slot.symbol,
    timeframe: slot.timeframe,
    seriesType: slot.seriesType,
    range: slot.range,
    quick: [...slot.quick],
});

export function ChartCell(props: ChartCellProps): JSX.Element {
    const t = useTranslations(props.locale);
    const [status, setStatus] = createSignal<CellStatus>({ kind: 'loading' });
    let host: HTMLDivElement | undefined;

    onMount(() => {
        let prev = snapshot(props.slot);
        const cell = mountChartCell(host!, { state: prev, locale: props.locale });
        const offStatus = cell.onStatus(setStatus);
        // Đồng bộ con trỏ và khoảng thời gian qua `props.link` là việc của task 8;
        // `cell.setVisibleTimeRange` đã kẹp một khoảng nằm ngoài nến của chính ô.
        createEffect(() => {
            const next = snapshot(props.slot);
            const patch: Partial<CellState> = Object.fromEntries(
                KEYS.filter((key) => next[key] !== prev[key]).map((key) => [key, next[key]]),
            );
            if (next.quick.join() !== prev.quick.join())
                Object.assign(patch, { quick: next.quick });
            prev = next;
            if (Object.keys(patch).length > 0) void cell.setState(patch);
        });
        onCleanup(() => {
            offStatus();
            cell.destroy();
        });
    });

    return (
        <section
            class="chart-cell"
            classList={{ active: props.active }}
            data-slot={props.index}
            data-symbol={props.slot.symbol}
            data-active={props.active ? 'true' : 'false'}
            data-ready={status().kind === 'ready' ? 'true' : undefined}
            aria-label={props.slot.symbol}
            onPointerDown={() => props.onFocus()}
            onFocusIn={() => props.onFocus()}
        >
            {props.children}
            <div class="chart-host" ref={(el) => (host = el)} />
            {/* Vùng thông báo luôn có mặt để trình đọc màn hình nghe được lần đổi; `ready` thì rỗng. */}
            <p class="cell-status" role="status">
                {statusText(t, status())}
            </p>
        </section>
    );
}
