/**
 * Cửa sổ dữ liệu: mọi số của nến đang đọc. Dựa trên broker_intelligence
 * `components/DataWindow.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid, giá theo chú giải MERIX,
 * thêm giá gốc, ghi chú phiên chỉ có giá đóng cửa, giá thực và mã so sánh; bỏ giờ trong phiên, số
 * phiên đã tải và dòng dữ liệu mô phỏng.
 */
import '../../styles/panel.css';
import { Show, type JSX } from 'solid-js';
import { useTranslations, type Locale } from '@core/i18n';
import { NO_VALUE } from '@core/i18n/format';
import type { ChartTimeframe } from '@merix/market';
import type { CellReadout } from '../../chartCell';
import { dayOf, type MerixBar } from '../../data/merixBars';
import { writeDate } from '../../i18n/dates';
import { terminalT } from '../../i18n';
import { formatNumber } from '../../i18n/numbers';
import '../../i18n/vi-panels';
import type { IndicatorInstance } from '../../indicators/instance';
import { failureText, lineNames } from '../../indicators/lines';
import { indicatorName } from '../../indicators/resolve';
import { drawnColour } from '../../themeSignal';
import type { ChartDataType } from '../../workspace/storage';
import { formatTimeframe } from '../IntervalEntry';

export interface DataWindowProps {
    readonly readout: CellReadout | null;
    readonly symbol: string;
    readonly timeframe: ChartTimeframe;
    readonly unit: 'VND' | 'POINT' | null;
    readonly locale: Locale;
    readonly chartType: ChartDataType;
    /** Chỉ báo của ô: `readout.indicators` chỉ mang id và tên đường. */
    readonly indicators: readonly IndicatorInstance[];
}

const OHLC = ['open', 'high', 'low', 'close'] as const;
const signed = (v: number, text: string) => (v > 0 ? `+${text}` : text);

export function DataWindow(props: DataWindowProps): JSX.Element {
    const t = useTranslations(props.locale);
    const tt = terminalT(props.locale);
    const price = (v: number | null | undefined) =>
        v == null ? NO_VALUE : formatNumber(v, props.locale, { precision: 2 });
    const percent = (v: number) => `${signed(v, price(v))}%`;
    const row = (label: string, value: string, tone = '', swatch?: string) => (
        <div class="data-row">
            <span class="data-label">
                <Show when={swatch}>
                    <span class="legend-swatch" style={{ background: drawnColour(swatch!) }} />
                </Show>
                <bdi>{label}</bdi>
            </span>
            <span class={`data-value ${tone}`}>{value}</span>
        </div>
    );
    // Mọi dòng của một lượt đọc; dựng lại cả khối mỗi lượt (nhiều nhất một lần mỗi khung hình).
    const rows = (readout: CellReadout, b: MerixBar) => {
        const points = readout.prevClose ? b.close - readout.prevClose : null;
        const rawDiffers = OHLC.some((key) => {
            const raw = b.raw[key];
            return raw !== null && Math.abs(raw - b[key]) > 1e-9;
        });
        const real = props.chartType === 'regular' ? null : readout.real;
        return (
            <div class="data-rows">
                {row(tt('chart.time'), writeDate(dayOf(b.time), props.locale))}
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
                {b.ohlcSuspect && <p class="data-note">{tt('panel.suspect')}</p>}
                {row(
                    tt('chart.change'),
                    points === null
                        ? NO_VALUE
                        : `${signed(points, price(points))} (${percent((points / readout.prevClose!) * 100)})`,
                    points === null ? '' : points < 0 ? 'down' : 'up',
                )}
                {row(
                    tt('legend.volume'),
                    b.volume === undefined
                        ? NO_VALUE
                        : formatNumber(b.volume, props.locale, { compact: true }),
                )}
                {real && row(tt('panel.real'), price(real.close))}
                {readout.indicators.flatMap((reading) => {
                    const inst = props.indicators.find((each) => each.id === reading.id);
                    // Khối lượng đã có dòng riêng ở trên.
                    if (reading.hidden || inst === undefined || inst.defId === 'volume') return [];
                    // Hỏng hay đang tải thì không có đường nào: vẫn một dòng, kèm lý do.
                    if (reading.error || (reading.pending && reading.values.length === 0))
                        return row(
                            indicatorName(inst, props.locale, tt),
                            reading.error ? failureText(reading.failure, tt, inst.defId) : NO_VALUE,
                            'data-reason',
                        );
                    const names = lineNames(inst, reading.values, props.locale, tt);
                    return reading.values.map((line, i) =>
                        row(
                            names[i]!,
                            line.value === null
                                ? NO_VALUE
                                : formatNumber(line.value, props.locale, {
                                      precision: 2,
                                      compact: true,
                                  }),
                            '',
                            line.color,
                        ),
                    );
                })}
                {readout.compare
                    .filter((each) => !each.hidden)
                    .map((each) =>
                        row(
                            each.symbol,
                            each.close === null
                                ? NO_VALUE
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
