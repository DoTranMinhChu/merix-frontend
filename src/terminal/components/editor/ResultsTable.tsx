/** Thẻ "Kết quả": giá trị của công thức ở các nến gần nhất của mã đang mở, mới trước. */
import { createMemo, For, type JSX } from 'solid-js';
import type { ColumnOutput } from '@merix/formula';
import type { Locale } from '@core/i18n';
import { dayOf } from '../../data/merixBars';
import type { SafeOutput } from '../../formula/protocol';
import { writeDate } from '../../i18n/dates';
import type { EditorT } from '../../i18n/editor';
import { formatNumber } from '../../i18n/numbers';
import type { EditorChart } from './EditorPanel';

const MAX_ROWS = 250;

export interface Result {
    readonly output: SafeOutput;
    /** Nến mà `output` tính trên đó. */
    readonly chart: EditorChart;
}

export function ResultsTable(props: { result: Result; locale: Locale; t: EditorT }): JSX.Element {
    const price = (value: number, precision = 2) =>
        formatNumber(value, props.locale, { precision });
    const cell = ({ format, decimals }: ColumnOutput, value: number): string => {
        if (format === 'date') return writeDate(dayOf(value), props.locale);
        if (format === 'boolean') return value === 0 ? '' : props.t('results.yes');
        if (format === 'percent') return `${price(value, decimals ?? 2)}%`;
        if (format === 'price') return price(value, decimals ?? 2);
        return formatNumber(
            value,
            props.locale,
            decimals === null ? undefined : { precision: decimals },
        );
    };
    /** Mỗi cột: tên, lề, và chữ ở nến `i`. */
    const columns = createMemo(() => {
        const { plots, columns, ...signals } = props.result.output;
        const values = (list: readonly (number | null)[], write: (value: number) => string) => {
            return (i: number) => {
                const value = list[i];
                return value == null || !Number.isFinite(value) ? '' : write(value);
            };
        };
        return [
            ...plots.map((plot) => {
                const text = values(plot.values, price);
                // Đường vẽ lệch thì đọc như trên biểu đồ.
                const shift = plot.style.offset ?? 0;
                return { name: plot.title, left: false, text: (i: number) => text(i - shift) };
            }),
            ...columns.map((column) => ({
                name: column.name,
                left: column.align === 'left',
                text: values(column.values, (value) => cell(column, value)),
            })),
            ...(['buy', 'sell', 'filter'] as const).flatMap((key) => {
                const signal = signals[key];
                return signal === null
                    ? []
                    : {
                          name: props.t(`results.${key}`),
                          left: true,
                          text: (i: number) => (signal[i] ? props.t('results.yes') : ''),
                      };
            }),
        ];
    });
    const rows = createMemo(() => {
        const { bars } = props.result.chart;
        const count = Math.min(MAX_ROWS, bars.length);
        return Array.from({ length: count }, (_, i) => bars.length - 1 - i);
    });

    return (
        <table class="editor-results">
            <caption>
                {props.t('results.latest', {
                    count: rows().length,
                    symbol: props.result.chart.symbol,
                })}
            </caption>
            <thead>
                <tr>
                    <th scope="col">{props.t('results.date')}</th>
                    <th scope="col">{props.t('results.close')}</th>
                    <For each={columns()}>
                        {({ name, left }) => (
                            <th scope="col" classList={{ left }}>
                                <bdi>{name}</bdi>
                            </th>
                        )}
                    </For>
                </tr>
            </thead>
            <tbody>
                <For each={rows()}>
                    {(i) => {
                        const bar = () => props.result.chart.bars[i]!;
                        return (
                            <tr>
                                <th scope="row">{writeDate(dayOf(bar().time), props.locale)}</th>
                                <td>{price(bar().close)}</td>
                                <For each={columns()}>
                                    {({ text, left }) => <td classList={{ left }}>{text(i)}</td>}
                                </For>
                            </tr>
                        );
                    }}
                </For>
            </tbody>
        </table>
    );
}
