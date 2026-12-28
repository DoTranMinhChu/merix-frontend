/**
 * Chú giải của một ô: dòng đầu là mã, khung, kiểu biến đổi, ngày và giá của nến đang đọc (nến dưới con trỏ, của
 * ô này hay ô liên kết, không thì nến cuối); dưới là dòng của mỗi chỉ báo ở khung giá. Mỗi khung con
 * có khối chú giải riêng ở góc trên trái của nó, như AmiBroker và BI. Dựa trên broker_intelligence
 * `components/ChartLegend.tsx` và dòng trạng thái, nút thu gọn của `ChartPanel.tsx` (`750b1eb`);
 * không có cửa sổ dữ liệu. Dòng của mã so sánh nằm ngay dưới dòng đầu, không tính là chỉ báo.
 */
import { createSignal, For, Index, Show, type JSX } from 'solid-js';
import type { Rect } from '@merix/chart';
import { type ChartTimeframe } from '@merix/market';
import { useTranslations, type Locale } from '@core/i18n';
import { formatBoardDate } from '@core/i18n/format';
import type { CellReadout } from '../chartCell';
import { dayOf } from '../data/merixBars';
import { terminalT } from '../i18n';
import { formatTimeframe } from './IntervalEntry';
import { formatNumber } from '../i18n/numbers';
import type { IndicatorInstance } from '../indicators/instance';
import type { ChartDataType } from '../workspace/storage';
import { hasOwnPane, type IndicatorReading } from '../indicators/layer';
import { indicatorName } from '../indicators/resolve';
import { Icon } from './icons';
import { LegendRow, type LegendRowCallbacks } from './indicators/LegendRow';

export interface LegendProps extends LegendRowCallbacks {
    readout: CellReadout;
    symbol: string;
    timeframe: ChartTimeframe;
    /** Kiểu biến đổi của ô; khác `regular` thì tên kiểu đứng sau khung. */
    chartType?: ChartDataType;
    unit: 'VND' | 'POINT' | null;
    locale: Locale;
    /** Chỉ báo của ô, để đặt tên dòng theo `readout.indicators`. */
    indicators: readonly IndicatorInstance[];
    /**
     * Mọi khung của `chart.panes()` theo id, theo toạ độ của ô (đã cộng `host.offsetTop`): khối của
     * khung con đặt tuyệt đối theo đó (PF8). `main` cho bề rộng, chiều cao của khung giá.
     */
    paneRects: Readonly<Record<string, Rect>>;
    /** Bề rộng khung biểu đồ chứa khung giá. */
    containerWidth: number;
    /** Bố cục điện thoại: chú giải chỉ báo mặc định thu gọn. */
    phone: boolean;
    /** Nút mắt và nút × của dòng so sánh; không có thì dòng không có nút. */
    onCompareToggle?(symbol: string): void;
    onCompareRemove?(symbol: string): void;
}

const NO_RECT: Rect = { x: 0, y: 0, width: 0, height: 0 };

/** Khung giá thấp hơn mức này thì bỏ khối lượng: dòng đầu xuống hàng sẽ đè lên nến. */
const SMALL_PANE = 220;
/**
 * Khung giá hẹp hơn mức này thì dòng đầu gọn một hàng (thừa thì cắt bằng dấu ba chấm), chỉ còn mã,
 * giá đóng cửa và thay đổi % của nến đang đọc.
 */
const NARROW_PANE = 360;

export function Legend(props: LegendProps): JSX.Element {
    const t = useTranslations(props.locale);
    const tt = terminalT(props.locale);
    const price = (v: number) => formatNumber(v, props.locale, { precision: 2 });
    const bar = () => props.readout.bar;
    // Mọi giá theo chiều của nến, như chú giải của TradingView.
    const tone = () => {
        const b = bar();
        return b && b.close < b.open ? 'down' : 'up';
    };
    // Mức đổi thật: nến thật mà nến vẽ đại diện, so với nến thật trước nó (`prevClose`).
    const change = () => {
        const b = props.readout.real ?? bar();
        const prev = props.readout.prevClose;
        return b && prev ? ((b.close - prev) / prev) * 100 : null;
    };
    const mainRect = () => props.paneRects['main'] ?? NO_RECT;
    const narrow = () => mainRect().width < NARROW_PANE;
    // Thu gọn: mọi dòng chỉ báo (cả khối khung con) thành một dòng đếm. Không lưu.
    const [collapsed, setCollapsed] = createSignal(props.phone);
    const rows = () => props.readout.indicators;
    // Khung con chưa có toạ độ (vừa thêm, chưa đo) thì dòng tạm nằm ở khối khung giá.
    const blockOf = (row: IndicatorReading) =>
        row.paneId !== 'main' && props.paneRects[row.paneId] ? row.paneId : 'main';
    const rowsIn = (block: string) => rows().filter((row) => blockOf(row) === block);
    const subBlocks = () => [...new Set(rows().map(blockOf))].filter((id) => id !== 'main');
    /** Còn phiên bản có khung riêng ở phía `delta` (cùng luật với `moveIndicator`, PF14). */
    const canMove = (inst: IndicatorInstance, delta: -1 | 1) => {
        const list = props.indicators;
        const at = list.findIndex((each) => each.id === inst.id);
        const side = delta < 0 ? list.slice(0, at) : list.slice(at + 1);
        return hasOwnPane(inst, list) && side.some((each) => hasOwnPane(each, list));
    };
    // `Index`: mỗi lần đọc là đối tượng mới; giữ DOM (và tiêu điểm của nút), chỉ đổi chữ.
    const indicatorRows = (block: string) => (
        <Index each={rowsIn(block)}>
            {(row) => (
                <Show when={props.indicators.find((each) => each.id === row().id)}>
                    {(inst) => (
                        <LegendRow
                            reading={row()}
                            instance={inst()}
                            label={indicatorName(inst(), props.locale, tt)}
                            canMoveUp={canMove(inst(), -1)}
                            canMoveDown={canMove(inst(), 1)}
                            locale={props.locale}
                            onToggle={props.onToggle}
                            onRemove={props.onRemove}
                            onMove={props.onMove}
                            onPlace={props.onPlace}
                            onSettings={props.onSettings}
                        />
                    )}
                </Show>
            )}
        </Index>
    );
    // Dòng chỉ báo Khối lượng đã có số khối lượng: dòng đầu không nhắc lại.
    const showVolume = () =>
        mainRect().height >= SMALL_PANE &&
        !narrow() &&
        !props.indicators.some((each) => each.defId === 'volume' && !each.hidden);
    // Chữ và màu là accessor: `field()` không đọc tín hiệu nào nên dựng span một lần, rê chuột chỉ
    // đổi chữ (đọc thẳng giá trị thì mỗi lần rê chuột dựng lại mọi ô giá).
    const field = (label: string, text: () => string, cls: () => string = tone) => (
        <span class="field">
            <span class="field-label">{label}</span>
            <span class={`field-value ${cls()}`}>{text()}</span>
        </span>
    );

    return (
        <>
            {/* Chừa bên phải đúng phần không thuộc khung giá (trục giá), đo chứ không đoán độ rộng. */}
            <div
                class="chart-legend"
                style={{
                    'margin-right': `${props.containerWidth - mainRect().x - mainRect().width}px`,
                }}
            >
                <div class="chart-header" classList={{ 'one-line': narrow() }}>
                    <span class="chart-symbol">{props.symbol}</span>
                    {/* Ô hẹp chỉ giữ mã, giá đóng cửa và thay đổi %: phần còn lại cần chỗ rộng hơn. */}
                    <Show when={!narrow()}>
                        <span class="legend-sep">·</span>
                        <span class="chart-meta">
                            {formatTimeframe(props.timeframe, tt, t).short}
                        </span>
                        <Show when={props.chartType && props.chartType !== 'regular'}>
                            <span class="legend-sep">·</span>
                            <span class="chart-meta">{tt(`dataType.${props.chartType!}`)}</span>
                        </Show>
                    </Show>
                    <Show when={bar()}>
                        {(b) => (
                            <>
                                <Show when={!narrow()}>
                                    <span class="legend-sep">·</span>
                                    <span class="chart-meta">
                                        {formatBoardDate(props.locale, dayOf(b().time))}
                                    </span>
                                </Show>
                                {/* Cổ phiếu tính theo nghìn đồng: nói rõ khi rê chuột lên giá. */}
                                <span
                                    class="chart-fields"
                                    title={props.unit === 'VND' ? t('board.unit') : undefined}
                                >
                                    <Show
                                        when={!b().ohlcFilled && !narrow()}
                                        fallback={
                                            <Show when={!narrow()}>
                                                <span class="chart-hint">
                                                    {tt('legend.closeOnly')}
                                                </span>
                                            </Show>
                                        }
                                    >
                                        {field(tt('chart.open'), () => price(b().open))}
                                        {field(tt('chart.high'), () => price(b().high))}
                                        {field(tt('chart.low'), () => price(b().low))}
                                    </Show>
                                    {field(tt('chart.close'), () => price(b().close))}
                                    <Show when={change() !== null}>
                                        <span
                                            class={`field-value ${change()! < 0 ? 'down' : 'up'}`}
                                        >
                                            {`${change()! > 0 ? '+' : ''}${price(change()!)}%`}
                                        </span>
                                    </Show>
                                    <Show
                                        when={
                                            !narrow() &&
                                            b().raw.close !== null &&
                                            Math.abs(b().raw.close! - b().close) > 1e-9
                                        }
                                    >
                                        {field(
                                            tt('legend.rawClose'),
                                            () => price(b().raw.close!),
                                            () => '',
                                        )}
                                    </Show>
                                    <Show when={b().volume !== undefined && showVolume()}>
                                        {field(
                                            tt('legend.volume'),
                                            () =>
                                                formatNumber(b().volume!, props.locale, {
                                                    compact: true,
                                                }),
                                            () => '',
                                        )}
                                    </Show>
                                </span>
                            </>
                        )}
                    </Show>
                </div>
                {/* Mỗi mã so sánh một dòng: giá của chính mã ở nến đang đọc, % từ đầu khung nhìn. */}
                <Index each={props.readout.compare}>
                    {(row) => (
                        <div
                            class="legend-row compare-row"
                            classList={{ 'is-hidden': row().hidden }}
                            data-symbol={row().symbol}
                        >
                            <span class="legend-swatch" style={{ background: row().color }} />
                            <span class="legend-name">{row().symbol}</span>
                            <Show when={!row().hidden}>
                                <Show
                                    when={!row().error}
                                    fallback={
                                        <span class="legend-error">
                                            {tt('compare.failed', { symbol: row().symbol })}
                                        </span>
                                    }
                                >
                                    <span class="legend-value" style={{ color: row().color }}>
                                        {row().close === null ? '—' : price(row().close!)}
                                    </span>
                                    <Show when={row().percent !== null}>
                                        <span
                                            class={`legend-value ${row().percent! < 0 ? 'down' : 'up'}`}
                                        >
                                            {`${row().percent! > 0 ? '+' : ''}${price(row().percent!)}%`}
                                        </span>
                                    </Show>
                                </Show>
                            </Show>
                            <Show when={props.onCompareToggle}>
                                {(toggle) => (
                                    <button
                                        type="button"
                                        class="legend-button legend-eye"
                                        title={tt(row().hidden ? 'legend.show' : 'legend.hide')}
                                        aria-label={`${tt(row().hidden ? 'legend.show' : 'legend.hide')} ${row().symbol}`}
                                        onClick={() => toggle()(row().symbol)}
                                    >
                                        <Icon name={row().hidden ? 'eyeOff' : 'eye'} />
                                    </button>
                                )}
                            </Show>
                            <Show when={props.onCompareRemove}>
                                {(remove) => (
                                    <button
                                        type="button"
                                        class="legend-button danger"
                                        title={tt('compare.remove', { symbol: row().symbol })}
                                        aria-label={tt('compare.remove', { symbol: row().symbol })}
                                        onClick={() => remove()(row().symbol)}
                                    >
                                        <Icon name="close" />
                                    </button>
                                )}
                            </Show>
                        </div>
                    )}
                </Index>
                <Show when={rows().length > 0}>
                    <Show when={!collapsed()}>{indicatorRows('main')}</Show>
                    {/* Một nút cho cả hai trạng thái: bấm xong tiêu điểm vẫn ở đó. Thu gọn thì tên
                        nút là chính chữ đếm thấy được; `aria-expanded` nói nó mở ra. */}
                    <button
                        type="button"
                        class="legend-toggle"
                        title={tt(collapsed() ? 'legend.expand' : 'legend.collapse')}
                        aria-label={collapsed() ? undefined : tt('legend.collapse')}
                        aria-expanded={collapsed() ? 'false' : 'true'}
                        onClick={() => setCollapsed((was) => !was)}
                    >
                        <span aria-hidden="true">{collapsed() ? '▸ ' : '▴'}</span>
                        {collapsed()
                            ? rows().length === 1
                                ? tt('legend.oneIndicator')
                                : tt('legend.indicators', { count: rows().length })
                            : ''}
                    </button>
                </Show>
            </div>
            {/* Mỗi khung con một khối ở góc trên trái của khung đó. */}
            <Show when={!collapsed()}>
                <For each={subBlocks()}>
                    {(block) => {
                        const rect = () => props.paneRects[block] ?? NO_RECT;
                        return (
                            <div
                                class="chart-legend pane-legend"
                                data-pane={block}
                                style={{
                                    top: `${rect().y + 4}px`,
                                    left: `${rect().x + 8}px`,
                                    'max-width': `${Math.max(0, rect().width - 16)}px`,
                                }}
                            >
                                {indicatorRows(block)}
                            </div>
                        );
                    }}
                </For>
            </Show>
        </>
    );
}
