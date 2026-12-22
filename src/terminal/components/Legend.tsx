/**
 * Chú giải của một ô: dòng đầu là mã, khung, ngày và giá của nến đang đọc (nến dưới con trỏ, của
 * ô này hay ô liên kết, không thì nến cuối); dưới là một dòng mỗi chỉ báo của ô. Dựa trên
 * broker_intelligence `components/ChartLegend.tsx` và dòng trạng thái của `ChartPanel.tsx`
 * (`750b1eb`), chỉ phần 1b: không ẩn hiện, không cài đặt, không cửa sổ dữ liệu.
 */
import { Index, Show, type JSX } from 'solid-js';
import type { Rect } from '@merix/chart';
import type { DailyTimeframe } from '@merix/market';
import { useTranslations, type Locale } from '@core/i18n';
import { formatBoardDate } from '@core/i18n/format';
import type { CellReadout } from '../chartCell';
import { dayOf } from '../data/merixBars';
import { terminalT } from '../i18n';
import { formatNumber } from '../i18n/numbers';
import type { IndicatorInstance } from '../indicators/instance';
import { indicatorName } from '../indicators/resolve';

export interface LegendProps {
    readout: CellReadout;
    symbol: string;
    timeframe: DailyTimeframe;
    unit: 'VND' | 'POINT' | null;
    locale: Locale;
    /** Chỉ báo của ô, để đặt tên dòng theo `readout.indicators`. */
    indicators: readonly IndicatorInstance[];
    onRemove(id: string): void;
    /** Khung giá chính (`chart.paneRect('main')`) và bề rộng khung biểu đồ chứa nó. */
    paneRect: Rect;
    containerWidth: number;
}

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
    const value = (v: number | null) =>
        v === null ? '—' : formatNumber(v, props.locale, { precision: 2, compact: true });
    const bar = () => props.readout.bar;
    // Mọi giá theo chiều của nến, như chú giải của TradingView.
    const tone = () => {
        const b = bar();
        return b && b.close < b.open ? 'down' : 'up';
    };
    const change = () => {
        const b = bar();
        const prev = props.readout.prevClose;
        return b && prev ? ((b.close - prev) / prev) * 100 : null;
    };
    const name = (id: string) => {
        const inst = props.indicators.find((each) => each.id === id);
        return inst ? indicatorName(inst, props.locale, tt) : '';
    };
    const narrow = () => props.paneRect.width < NARROW_PANE;
    // Dòng chỉ báo Khối lượng đã có số khối lượng: dòng đầu không nhắc lại.
    const showVolume = () =>
        props.paneRect.height >= SMALL_PANE &&
        !narrow() &&
        !props.indicators.some((each) => each.defId === 'volume' && !each.hidden);
    const field = (label: string, text: string, cls = tone()) => (
        <span class="field">
            <span class="field-label">{label}</span>
            <span class={`field-value ${cls}`}>{text}</span>
        </span>
    );

    return (
        // Chừa bên phải đúng phần không thuộc khung giá (trục giá), đo chứ không đoán độ rộng.
        <div
            class="chart-legend"
            style={{
                'margin-right': `${props.containerWidth - props.paneRect.x - props.paneRect.width}px`,
            }}
        >
            <div class="chart-header" classList={{ 'one-line': narrow() }}>
                <span class="chart-symbol">{props.symbol}</span>
                {/* Ô hẹp chỉ giữ mã, giá đóng cửa và thay đổi %: phần còn lại cần chỗ rộng hơn. */}
                <Show when={!narrow()}>
                    <span class="legend-sep">·</span>
                    <span class="chart-meta">{t(`chart.tf.${props.timeframe}`)}</span>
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
                                            <span class="chart-hint">{tt('legend.closeOnly')}</span>
                                        </Show>
                                    }
                                >
                                    {field(tt('chart.open'), price(b().open))}
                                    {field(tt('chart.high'), price(b().high))}
                                    {field(tt('chart.low'), price(b().low))}
                                </Show>
                                {field(tt('chart.close'), price(b().close))}
                                <Show when={change() !== null}>
                                    <span class={`field-value ${change()! < 0 ? 'down' : 'up'}`}>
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
                                    {field(tt('legend.rawClose'), price(b().raw.close!), '')}
                                </Show>
                                <Show when={b().volume !== undefined && showVolume()}>
                                    {field(
                                        tt('legend.volume'),
                                        formatNumber(b().volume!, props.locale, { compact: true }),
                                        '',
                                    )}
                                </Show>
                            </span>
                        </>
                    )}
                </Show>
            </div>
            {/* `Index`: mỗi lần đọc là đối tượng mới; giữ DOM (và tiêu điểm của nút gỡ), chỉ đổi chữ. */}
            <Index each={props.readout.indicators}>
                {(row) => (
                    <div class="legend-row">
                        <span
                            class="legend-swatch"
                            style={{ background: row().values[0]?.color ?? 'transparent' }}
                        />
                        <span class="legend-name">{name(row().id)}</span>
                        <Index each={row().values}>
                            {(each) => (
                                <span class="legend-value" style={{ color: each().color }}>
                                    {value(each().value)}
                                </span>
                            )}
                        </Index>
                        <button
                            type="button"
                            class="legend-button danger"
                            title={tt('legend.remove')}
                            aria-label={`${tt('legend.remove')} ${name(row().id)}`}
                            onClick={() => props.onRemove(row().id)}
                        >
                            <span aria-hidden="true">×</span>
                        </button>
                    </div>
                )}
            </Index>
        </div>
    );
}
