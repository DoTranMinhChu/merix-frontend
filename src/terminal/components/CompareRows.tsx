/**
 * Dòng chú giải của mã so sánh: chấm màu, mã, giá đóng của chính mã ở nến đang đọc, phần trăm từ đầu
 * khung nhìn, nút mắt và nút ×. Nạp chậm (`Legend`), chỉ khi ô có mã so sánh.
 */
import { For, Show, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import { NO_VALUE } from '@core/i18n/format';
import type { CompareReading } from '../chartCell';
import { terminalT } from '../i18n';
import { formatNumber } from '../i18n/numbers';
import '../i18n/vi-panels';
import { drawnColour } from '../themeSignal';
import { Icon } from './icons';

export interface CompareRowsProps {
    rows: readonly CompareReading[];
    locale: Locale;
    onToggle?(symbol: string): void;
    onRemove?(symbol: string): void;
}

export function CompareRows(props: CompareRowsProps): JSX.Element {
    const tt = terminalT(props.locale);
    const price = (v: number) => formatNumber(v, props.locale, { precision: 2 });
    // Theo mã (chuỗi), không theo chỗ: gỡ dòng giữa thì nút của dòng ấy mất hẳn, tiêu điểm không lặng
    // lẽ nằm lại trên nút × của mã sau.
    const symbols = () => props.rows.map((row) => row.symbol);
    let root: HTMLDivElement | undefined;
    /** Như `LegendRow`: tiêu điểm rơi khỏi chú giải thì về `selector` trong lớp phủ, không thì biểu đồ. */
    const keepFocus = (fn: () => void, selector: string) => {
        const scope = root?.closest<HTMLElement>('.chart-overlay');
        const had = root?.contains(document.activeElement) === true;
        fn();
        if (!had || !scope) return;
        queueMicrotask(() => {
            const now = document.activeElement;
            if (now?.isConnected && now !== document.body) return;
            (
                scope.querySelector<HTMLElement>(selector) ??
                scope.closest('.chart-cell')?.querySelector<HTMLElement>('.chart-host')
            )?.focus();
        });
    };

    return (
        <div ref={(el) => (root = el)} class="compare-rows">
            <For each={symbols()}>
                {(symbol) => (
                    // Không khoá: mỗi lần đọc là đối tượng mới, dòng giữ nguyên DOM.
                    <Show when={props.rows.find((each) => each.symbol === symbol)}>
                        {(row) => (
                            <div
                                class="legend-row compare-row"
                                classList={{ 'is-hidden': row().hidden }}
                                data-symbol={symbol}
                            >
                                <span
                                    class="legend-swatch"
                                    style={{ background: drawnColour(row().color) }}
                                />
                                <span class="legend-name">{symbol}</span>
                                <Show when={!row().hidden}>
                                    <Show
                                        when={!row().error}
                                        fallback={
                                            <span class="legend-error">
                                                {tt('compare.failed', { symbol })}
                                            </span>
                                        }
                                    >
                                        <span class="legend-value" style={{ '--ink': row().color }}>
                                            {row().close === null ? NO_VALUE : price(row().close!)}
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
                                <Show when={props.onToggle}>
                                    {(toggle) => (
                                        <button
                                            type="button"
                                            class="legend-button legend-eye"
                                            title={tt(row().hidden ? 'legend.show' : 'legend.hide')}
                                            aria-label={`${tt(row().hidden ? 'legend.show' : 'legend.hide')} ${symbol}`}
                                            onClick={() =>
                                                keepFocus(
                                                    () => toggle()(symbol),
                                                    `.compare-row[data-symbol="${symbol}"] .legend-eye`,
                                                )
                                            }
                                        >
                                            <Icon name={row().hidden ? 'eyeOff' : 'eye'} />
                                        </button>
                                    )}
                                </Show>
                                <Show when={props.onRemove}>
                                    {(remove) => (
                                        <button
                                            type="button"
                                            class="legend-button danger"
                                            title={tt('compare.remove', { symbol })}
                                            aria-label={tt('compare.remove', { symbol })}
                                            onClick={() =>
                                                keepFocus(() => remove()(symbol), '.legend-toggle')
                                            }
                                        >
                                            <Icon name="close" />
                                        </button>
                                    )}
                                </Show>
                            </div>
                        )}
                    </Show>
                )}
            </For>
        </div>
    );
}
