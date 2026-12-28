/**
 * Cửa sổ dữ liệu: mọi số của nến đang đọc. Dựa trên broker_intelligence
 * `components/DataWindow.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid, giá theo chú giải MERIX,
 * thêm giá gốc, ghi chú phiên chỉ có giá đóng cửa, giá thực và mã so sánh; bỏ giờ trong phiên, số
 * phiên đã tải và dòng dữ liệu mô phỏng.
 */
import '../../styles/panel.css';
import { createMemo, Show, type JSX } from 'solid-js';
import { useTranslations, type Locale } from '@core/i18n';
import type { ChartTimeframe } from '@merix/market';
import type { CellReadout } from '../../chartCell';
import type { MerixBar } from '../../data/merixBars';
import { viewDate } from '../../data/export';
import { terminalT } from '../../i18n';
import { formatNumber } from '../../i18n/numbers';
import type { IndicatorInstance } from '../../indicators/instance';
import { lineNames } from '../../indicators/lines';
import type { ChartDataType } from '../../workspace/storage';
import { formatTimeframe } from '../IntervalEntry';

export interface CompareReading {
    readonly symbol: string;
    readonly color: string;
    readonly close: number | null;
    readonly percent: number | null;
    readonly hidden: boolean;
    readonly error: boolean;
}
export interface DataReadout extends CellReadout {
    real?: MerixBar | null;
    compare?: readonly CompareReading[];
}
export interface DataWindowProps {
    readonly readout: DataReadout | null;
    readonly symbol: string;
    readonly timeframe: ChartTimeframe;
    readonly unit: 'VND' | 'POINT' | null;
    readonly locale: Locale;
    readonly chartType: ChartDataType;
    /** Chỉ báo của ô, để đặt tên đường theo `readout.indicators`. */
    readonly indicators: readonly IndicatorInstance[];
}

const DASH = '–';
const OHLC = ['open', 'high', 'low', 'close'] as const;
const signed = (v: number, text: string) => (v > 0 ? `+${text}` : text);

export function DataWindow(props: DataWindowProps): JSX.Element {
    const t = useTranslations(props.locale);
    const tt = terminalT(props.locale);
    const price = (v: number | null | undefined) =>
        v == null ? DASH : formatNumber(v, props.locale, { precision: 2 });
    const percent = (v: number) => `${signed(v, price(v))}%`;
    // Chạy công thức trên nến giả: một lần mỗi khi chỉ báo đổi, không mỗi khung hình.
    const names = createMemo(
        () => new Map(props.indicators.map((inst) => [inst.id, lineNames(inst, props.locale, tt)])),
    );
    const row = (label: string, value: string, tone = '', swatch?: string) => (
        <div class="data-row">
            <span class="data-label">
                <Show when={swatch}>
                    <span class="legend-swatch" style={{ background: swatch }} />
                </Show>
                {label}
            </span>
            <span class={`data-value ${tone}`}>{value}</span>
        </div>
    );
    // Mọi dòng của một lượt đọc; dựng lại cả khối mỗi lượt (nhiều nhất một lần mỗi khung hình).
    const rows = (readout: DataReadout, b: MerixBar) => {
        const points = readout.prevClose ? b.close - readout.prevClose : null;
        const rawDiffers = OHLC.some((key) => {
            const raw = b.raw[key];
            return raw !== null && Math.abs(raw - b[key]) > 1e-9;
        });
        const real = props.chartType === 'regular' ? null : readout.real;
        return (
            <div class="data-rows">
                {row(tt('chart.time'), viewDate(props.locale, b.time))}
                {/* Phiên chỉ có giá đóng cửa: không bày O, H, L bịa, như chú giải. */}
                {(b.ohlcFilled ? (['close'] as const) : OHLC).map((key) =>
                    row(
                        tt(`chart.${key}`),
                        price(b[key]),
                        key === 'close' ? (b.close < b.open ? 'down' : 'up') : '',
                    ),
                )}
                {rawDiffers &&
                    OHLC.filter((key) => b.raw[key] !== null).map((key) =>
                        row(`${tt('panel.raw')} ${tt(`chart.${key}`)}`, price(b.raw[key])),
                    )}
                {b.ohlcFilled && <p class="data-note">{tt('legend.closeOnly')}</p>}
                {row(
                    tt('chart.change'),
                    points === null
                        ? DASH
                        : `${signed(points, price(points))} (${percent((points / readout.prevClose!) * 100)})`,
                    points === null ? '' : points < 0 ? 'down' : 'up',
                )}
                {row(
                    tt('legend.volume'),
                    b.volume === undefined
                        ? DASH
                        : formatNumber(b.volume, props.locale, { compact: true }),
                )}
                {real && row(tt('panel.real'), price(real.close))}
                {readout.indicators
                    .filter(
                        // Khối lượng đã có dòng riêng ở trên.
                        (reading) =>
                            !reading.hidden &&
                            props.indicators.find((each) => each.id === reading.id)?.defId !==
                                'volume',
                    )
                    .flatMap((reading) =>
                        reading.values.map((line, i) =>
                            row(
                                names().get(reading.id)?.[i] ?? '',
                                line.value === null
                                    ? DASH
                                    : formatNumber(line.value, props.locale, {
                                          precision: 2,
                                          compact: true,
                                      }),
                                '',
                                line.color,
                            ),
                        ),
                    )}
                {readout.compare
                    ?.filter((each) => !each.hidden)
                    .map((each) =>
                        row(
                            each.symbol,
                            each.close === null
                                ? DASH
                                : each.percent === null
                                  ? price(each.close)
                                  : `${price(each.close)} (${percent(each.percent)})`,
                            '',
                            each.color,
                        ),
                    )}
            </div>
        );
    };

    return (
        <div class="data-window">
            <header class="data-window-head">
                <span class="data-symbol">{props.symbol}</span>
                <span>{formatTimeframe(props.timeframe, tt, t).short}</span>
                <Show when={props.unit === 'VND'}>
                    <span>{t('board.unit')}</span>
                </Show>
            </header>
            {/* Không trỏ thì nói rõ, thay vì đưa nến cuối như thể đang trỏ vào nó. */}
            <Show
                when={props.readout?.bar ? props.readout : null}
                keyed
                fallback={<p class="data-note">{tt('panel.noBar')}</p>}
            >
                {(readout) => rows(readout, readout.bar!)}
            </Show>
        </div>
    );
}
