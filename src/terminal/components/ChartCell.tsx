/**
 * Một ô của lưới: khung có sẵn chiều cao để `mountChartCell` gắn engine, chú giải, thanh mốc thời
 * gian, nút phóng to, và dòng trạng thái khi ô đang tải, chưa có dữ liệu giá hay lỗi. Dựa trên
 * broker_intelligence `components/ChartPanel.tsx` (`750b1eb`), chỉ phần 1b; phần engine nằm trong
 * `chartCell.ts`. Con trỏ và khoảng thời gian liên kết đi qua `ChartLink`, theo thời gian nến.
 */
import { createEffect, createSignal, onCleanup, onMount, Show, type JSX } from 'solid-js';
import { useTranslations, type Locale } from '@core/i18n';
import { statusText } from '../assetChart';
import {
    mountChartCell,
    type CellReadout,
    type CellState,
    type CellStatus,
    type ChartCell as Cell,
} from '../chartCell';
import { bindCellDrawings } from '../drawings/bind';
import type { DrawingDocs } from '../drawings/docs';
import { drawingId, groupId } from '../drawings/ids';
import { terminalT } from '../i18n';
import type { WorkspaceActions } from '../state/workspace';
import type { ChartLink } from '../workspace/link';
import type { ChartSlot, RangeId, SyncState } from '../workspace/storage';
import { Legend } from './Legend';
import { RangeBar } from './RangeBar';

export interface ChartCellProps {
    index: number;
    slot: ChartSlot;
    active: boolean;
    /** Nút phóng to hay thu về; không có khi lưới chỉ một ô. */
    zoom?: 'maximize' | 'restore';
    link: ChartLink;
    sync: SyncState;
    locale: Locale;
    actions: WorkspaceActions;
    /** Tài liệu hình vẽ của cả trang; không có thì ô không gắn hình vẽ. */
    docs?: DrawingDocs;
    children?: JSX.Element;
}

const KEYS = ['symbol', 'timeframe', 'seriesType', 'range'] as const;
const NO_READOUT: CellReadout = { bar: null, prevClose: null, quick: [] };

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
    const tt = terminalT(props.locale);
    const [status, setStatus] = createSignal<CellStatus>({ kind: 'loading' });
    const [readout, setReadout] = createSignal<CellReadout>(NO_READOUT);
    // Ô đang hiện khoảng của ô khác: không mốc nào đúng, thanh mốc không sáng nút nào. Không lưu.
    const [linkedView, setLinkedView] = createSignal(false);
    // Khung giá chính và bề rộng khung biểu đồ: chú giải và nút phóng to chừa đúng chỗ trục giá.
    const [pane, setPane] = createSignal({ rect: { x: 0, y: 0, width: 0, height: 0 }, width: 0 });
    const axisWidth = () => pane().width - pane().rect.x - pane().rect.width;
    let host: HTMLDivElement | undefined;
    let cell: Cell | undefined;
    let prev = snapshot(props.slot);

    onMount(() => {
        const c = mountChartCell(host!, { state: prev, locale: props.locale, drawingId, groupId });
        cell = c;
        const drawn = props.docs ? bindCellDrawings(c, props.docs) : null;
        drawn?.setSymbol(prev.symbol);
        const layout = () => setPane({ rect: c.chart.paneRect('main'), width: host!.clientWidth });
        layout();
        // Nến chú giải đọc: dưới con trỏ của chính ô, không thì dưới con trỏ liên kết, không thì nến
        // cuối. Giữ thời gian, không giữ chỉ số: tải lùi nối nến cũ vào đầu thì chỉ số đổi.
        let own: number | null = null;
        let linked: number | null = null;
        const refresh = () => {
            const time = own ?? linked;
            // Nến cuối có `time <= mốc` của chính ô: hai mã có thể khác ngày giao dịch.
            const i = time === null ? -1 : c.chart.bars().findLastIndex((b) => b.time <= time);
            setReadout(c.readout(i < 0 ? null : i));
        };
        // Đang áp dụng con trỏ hay khoảng của ô khác: engine báo lại ngay, và lời báo ấy không
        // được phát đi lần nữa, kẻo hai ô đẩy qua đẩy lại.
        let applying = false;
        const apply = (fn: () => void) => {
            applying = true;
            try {
                fn();
            } finally {
                applying = false;
            }
        };

        const offs = [
            c.chart.subscribeLayoutChange(layout),
            c.onStatus((s) => {
                setStatus(s);
                refresh();
            }),
            c.onCrosshair((time) => {
                own = time;
                refresh();
                if (props.sync.crosshair && !applying)
                    props.link.publishCrosshair({ source: props.index, time });
            }),
            props.link.onCrosshair(({ source, time }) => {
                if (source === props.index || !props.sync.crosshair) return;
                apply(() => c.showLinkedCrosshair(time));
                linked = time;
                refresh();
            }),
            c.onVisibleRange(({ from, to }) => {
                if (props.sync.timeRange && !applying)
                    props.link.publishRange({ source: props.index, from, to });
            }),
            // `setVisibleTimeRange` kẹp khoảng nằm ngoài nến của chính ô về nến đầu hay nến cuối.
            props.link.onRange(({ source, from, to }) => {
                if (source === props.index || !props.sync.timeRange) return;
                apply(() => c.setVisibleTimeRange({ from, to }));
                setLinkedView(true);
            }),
        ];
        // Tắt liên kết con trỏ thì xoá đường con trỏ của ô khác còn để lại.
        createEffect(() => {
            if (props.sync.crosshair) return;
            linked = null;
            c.showLinkedCrosshair(null);
            refresh();
        });
        createEffect(() => {
            const next = snapshot(props.slot);
            const patch: Partial<CellState> = Object.fromEntries(
                KEYS.filter((key) => next[key] !== prev[key]).map((key) => [key, next[key]]),
            );
            if (next.quick.join() !== prev.quick.join())
                Object.assign(patch, { quick: next.quick });
            prev = next;
            if (Object.keys(patch).length === 0) return;
            // Ghi và gỡ hình của mã cũ trước khi ô đổi sang nến mã mới.
            if (patch.symbol !== undefined) drawn?.setSymbol(patch.symbol);
            void c.setState(patch);
            // Chỉ báo được gắn ngay trong `setState`: chú giải đọc lại để có dòng mới.
            refresh();
        });
        onCleanup(() => {
            for (const off of offs) off();
            drawn?.destroy();
            c.destroy();
        });
    });

    const onRange = (range: RangeId) => {
        // Áp dụng thẳng (bấm lại mốc đang chọn vẫn đặt lại khung), rồi báo store; hiệu ứng trên
        // không áp dụng lần hai.
        prev = { ...prev, range };
        setLinkedView(false);
        props.actions.setSlot(props.index, { range });
        return cell?.setState({ range }) ?? Promise.resolve();
    };
    const toggleMaximize = () => props.actions.toggleMaximize(props.index);
    const ready = () => {
        const s = status();
        return s.kind === 'ready' ? s : null;
    };

    return (
        <section
            class="chart-cell"
            classList={{ active: props.active }}
            data-slot={props.index}
            data-symbol={props.slot.symbol}
            data-active={props.active ? 'true' : 'false'}
            data-ready={ready() ? 'true' : undefined}
            aria-label={props.slot.symbol}
            onPointerDown={() => props.actions.focusSlot(props.index)}
            onFocusIn={() => props.actions.focusSlot(props.index)}
        >
            {props.children}
            <div class="chart-host" ref={(el) => (host = el)} />
            {/* Bấm đúp lên thanh tiêu đề (chú giải) phóng to ô, như BI; nút trong đó thì không. */}
            <div
                class="chart-overlay"
                onDblClick={(e) => {
                    if (props.zoom && !(e.target as Element).closest('button')) toggleMaximize();
                }}
            >
                <Legend
                    readout={readout()}
                    symbol={props.slot.symbol}
                    timeframe={props.slot.timeframe}
                    unit={ready()?.unit ?? null}
                    locale={props.locale}
                    onRemoveQuick={(id) => props.actions.toggleQuick(props.index, id)}
                    paneRect={pane().rect}
                    containerWidth={pane().width}
                />
            </div>
            <Show when={props.zoom}>
                {(zoom) => (
                    <button
                        type="button"
                        class="chart-maximize"
                        style={{ right: `${axisWidth() + 4}px` }}
                        title={tt(`layout.${zoom()}`)}
                        aria-label={tt(`layout.${zoom()}`)}
                        onClick={toggleMaximize}
                    >
                        <span aria-hidden="true">{zoom() === 'restore' ? '⤡' : '⤢'}</span>
                    </button>
                )}
            </Show>
            <RangeBar
                range={linkedView() ? null : props.slot.range}
                locale={props.locale}
                onRange={onRange}
            />
            {/* Vùng thông báo luôn có mặt để trình đọc màn hình nghe được lần đổi; `ready` thì rỗng. */}
            <p class="cell-status" role="status">
                {statusText(t, status())}
            </p>
        </section>
    );
}
