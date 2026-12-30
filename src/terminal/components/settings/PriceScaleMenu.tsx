/**
 * Menu chuột phải trên trục giá, luôn nạp chậm từ `ChartCell`. Dựa trên broker_intelligence
 * `components/PriceScaleMenu.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid, lựa chọn ghi qua
 * `onScale` (theo ô) và `onSettings` (chung mọi ô) thay vì thẳng vào engine, bỏ khoá thang giá và
 * đếm ngược, "Đặt lại thang" chỉ bật tự co giãn. Tự co giãn là trạng thái của engine, không lưu.
 * Đang so sánh mã thì thang khoá ở phần trăm, như `RangeBar`.
 *
 * Phím và cách đóng ở `MenuShell`; chọn mục cũng `onClose(true)`.
 */
import { createSignal, createUniqueId, For, Show, type JSX } from 'solid-js';
import type { IChart, PriceScaleMode } from '@merix/chart';
import type { Locale } from '@core/i18n';
import { terminalT, type TerminalKey } from '../../i18n';
import '../../i18n/vi-panels';
import type { ChartSettings, SlotScale } from '../../workspace/storage';
import { MenuShell } from '../MenuShell';

export interface PriceScaleMenuProps {
    at: { x: number; y: number };
    scale: SlotScale;
    /** Đang so sánh mã: chỉ còn thang phần trăm. */
    locked?: boolean;
    chart: IChart;
    locale: Locale;
    onScale(patch: Partial<SlotScale>): void;
    onSettings(patch: ChartSettings): void;
    onClose(refocus: boolean): void;
}

const MODES: readonly { mode: PriceScaleMode; key: TerminalKey }[] = [
    { mode: 'linear', key: 'scaleMenu.regular' },
    { mode: 'percentage', key: 'scaleMenu.percent' },
    { mode: 'indexed', key: 'scaleMenu.indexed' },
    { mode: 'logarithmic', key: 'scaleMenu.logarithmic' },
];

export function PriceScaleMenu(props: PriceScaleMenuProps): JSX.Element {
    const t = terminalT(props.locale);
    const [labels, setLabels] = createSignal(false);
    const auto = props.chart.priceScale().isAutoScaled();
    const noteId = createUniqueId();

    /** Đóng (tiêu điểm về biểu đồ) rồi mới làm, như `ContextMenu`. */
    const run = (action: () => void) => {
        props.onClose(true);
        action();
    };
    const row = (item: {
        key: TerminalKey;
        run(): void;
        checked?: boolean;
        radio?: boolean;
        mark?: string;
        disabled?: boolean;
        describedBy?: string;
    }) => (
        <button
            type="button"
            role={
                item.radio
                    ? 'menuitemradio'
                    : item.checked === undefined
                      ? 'menuitem'
                      : 'menuitemcheckbox'
            }
            aria-checked={item.checked}
            aria-describedby={item.describedBy}
            tabIndex={-1}
            class="flyout-item"
            disabled={item.disabled}
            onClick={() => run(item.run)}
        >
            <span class="menu-check" aria-hidden="true">
                {item.mark ?? (item.checked ? '✓' : '')}
            </span>
            <span>{t(item.key)}</span>
        </button>
    );
    const toggle = (key: TerminalKey, field: keyof ChartSettings, on: boolean) =>
        row({ key, checked: on, run: () => props.onSettings({ [field]: !on }) });
    const separator = () => <div class="menu-separator" role="separator" />;

    return (
        <MenuShell
            at={props.at}
            label={t('scaleMenu.label')}
            class="price-scale-menu"
            relayout={labels()}
            onClose={props.onClose}
        >
            <div role="group">
                <For each={MODES}>
                    {({ mode, key }) => {
                        const off = () => props.locked === true && mode !== 'percentage';
                        return row({
                            key,
                            radio: true,
                            checked: props.scale.mode === mode,
                            disabled: off(),
                            describedBy: off() ? noteId : undefined,
                            run: () => props.onScale({ mode }),
                        });
                    }}
                </For>
            </div>
            <Show when={props.locked}>
                <p class="menu-note" role="none" id={noteId}>
                    {t('scale.lockedByCompare')}
                </p>
            </Show>
            {separator()}
            {row({
                key: 'scaleMenu.invert',
                checked: props.scale.inverted,
                run: () => props.onScale({ inverted: !props.scale.inverted }),
            })}
            {row({
                key: 'scaleMenu.autoScale',
                checked: auto,
                run: () => props.chart.setAutoScale('main', !auto),
            })}
            {row({
                key: props.scale.side === 'left' ? 'scaleMenu.moveRight' : 'scaleMenu.moveLeft',
                mark: props.scale.side === 'left' ? '→' : '←',
                run: () => props.onScale({ side: props.scale.side === 'left' ? 'right' : 'left' }),
            })}
            {separator()}
            {/* Mở tại chỗ thay vì menu con: ngón tay không rê được. */}
            <button
                type="button"
                role="menuitem"
                tabIndex={-1}
                class="flyout-item"
                aria-expanded={labels()}
                onClick={() => setLabels((open) => !open)}
            >
                <span class="menu-check" aria-hidden="true">
                    {labels() ? '▾' : '▸'}
                </span>
                <span>{t('scaleMenu.labels')}</span>
            </button>
            <Show when={labels()}>
                <div role="group" aria-label={t('scaleMenu.labels')}>
                    {toggle(
                        'scaleMenu.lastPrice',
                        'lastPriceLine',
                        props.chart.lastPriceLineVisible(),
                    )}
                    {toggle(
                        'scaleMenu.previousClose',
                        'previousCloseLine',
                        props.chart.previousCloseLineVisible(),
                    )}
                    {toggle('scaleMenu.highLow', 'highLowLabels', props.chart.rangeLabelsVisible())}
                    {toggle(
                        'scaleMenu.indicatorValues',
                        'indicatorValues',
                        props.chart.indicatorValueLabels(),
                    )}
                </div>
            </Show>
            {separator()}
            {row({
                key: 'scaleMenu.reset',
                run: () => props.chart.setAutoScale('main', true),
            })}
        </MenuShell>
    );
}
