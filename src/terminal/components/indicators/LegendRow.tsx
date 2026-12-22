/**
 * Một dòng chú giải của chỉ báo: ô màu, tên, giá trị, rồi các nút ẩn hiện, cài đặt, gỡ và menu "⋯"
 * (đưa khung lên, xuống, vào khung giá hay ra khung riêng, gỡ). Dựa trên broker_intelligence
 * `components/ChartLegend.tsx` và `components/IndicatorMenu.tsx` (`750b1eb`); đã sửa: viết lại bằng
 * Solid, menu dòng là `MenuButton` thay menu chuột phải, bỏ kéo thả, chạm giữ, thử lại, cảnh báo,
 * "áp mọi ô" và "thêm vào khung này".
 */
import { Index, Show, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import { terminalT, type TerminalKey } from '../../i18n';
import { formatNumber } from '../../i18n/numbers';
import type { IndicatorInstance } from '../../indicators/instance';
import type { IndicatorReading } from '../../indicators/layer';
import { builtinById } from '../../indicators/registry';
import { placementOf } from '../../indicators/resolve';
import { Icon } from '../icons';
import { MenuButton } from '../MenuButton';

export interface LegendRowCallbacks {
    onToggle(id: string): void;
    onRemove(id: string): void;
    onMove(id: string, delta: -1 | 1): void;
    onPlace(id: string, pane: 'main' | 'own'): void;
    /** Không có thì không có nút bánh răng. */
    onSettings?(id: string, opener: HTMLElement): void;
}

export interface LegendRowProps extends LegendRowCallbacks {
    reading: IndicatorReading;
    instance: IndicatorInstance;
    label: string;
    canMoveUp: boolean;
    canMoveDown: boolean;
    locale: Locale;
}

export function LegendRow(props: LegendRowProps): JSX.Element {
    const t = terminalT(props.locale);
    const id = () => props.instance.id;
    const named = (key: TerminalKey) => `${t(key)} ${props.label}`;
    const value = (v: number | null) =>
        v === null ? '—' : formatNumber(v, props.locale, { precision: 2, compact: true });
    const def = () => builtinById(props.instance.defId)!;
    // Khối lượng, VPVR và Vol MA đang nằm trong khung khối lượng không đổi khung được.
    const placeable = () =>
        def().source !== null &&
        def().volumeProfile !== true &&
        !(def().onVolume === true && props.reading.paneId === 'volume');
    const item = (label: string, run: () => void, close: () => void, disabled = false) => (
        <button
            type="button"
            role="menuitem"
            class="flyout-item"
            disabled={disabled}
            onClick={() => {
                close();
                run();
            }}
        >
            {label}
        </button>
    );

    return (
        <div class="legend-row" classList={{ 'is-hidden': props.reading.hidden }}>
            <span
                class="legend-swatch"
                style={{ background: props.reading.values[0]?.color ?? 'transparent' }}
            />
            <span class="legend-name">{props.label}</span>
            <Show when={!props.reading.hidden}>
                <Show
                    when={!props.reading.error}
                    fallback={<span class="legend-error">{t('legend.failed')}</span>}
                >
                    <Index each={props.reading.values}>
                        {(each) => (
                            <span class="legend-value" style={{ color: each().color }}>
                                {value(each().value)}
                            </span>
                        )}
                    </Index>
                </Show>
            </Show>
            <button
                type="button"
                class="legend-button"
                title={t(props.reading.hidden ? 'legend.show' : 'legend.hide')}
                aria-label={named(props.reading.hidden ? 'legend.show' : 'legend.hide')}
                onClick={() => props.onToggle(id())}
            >
                <Icon name={props.reading.hidden ? 'eyeOff' : 'eye'} />
            </button>
            <Show when={props.onSettings && props.instance.defId !== 'volume'}>
                <button
                    type="button"
                    class="legend-button"
                    title={t('legend.settings')}
                    aria-label={named('legend.settings')}
                    onClick={(e) => props.onSettings!(id(), e.currentTarget)}
                >
                    <Icon name="settings" />
                </button>
            </Show>
            <button
                type="button"
                class="legend-button danger"
                title={t('legend.remove')}
                aria-label={named('legend.remove')}
                onClick={() => props.onRemove(id())}
            >
                <Icon name="close" />
            </button>
            <MenuButton
                class="legend-button"
                label={named('legend.more')}
                menu={(close) => (
                    <>
                        <Show when={props.reading.paneId !== 'main'}>
                            {item(
                                t('legend.paneUp'),
                                () => props.onMove(id(), -1),
                                close,
                                !props.canMoveUp,
                            )}
                            {item(
                                t('legend.paneDown'),
                                () => props.onMove(id(), 1),
                                close,
                                !props.canMoveDown,
                            )}
                        </Show>
                        <Show when={placeable()}>
                            {placementOf(props.instance) === 'main'
                                ? item(t('legend.toOwn'), () => props.onPlace(id(), 'own'), close)
                                : item(
                                      t('legend.toMain'),
                                      () => props.onPlace(id(), 'main'),
                                      close,
                                  )}
                        </Show>
                        {item(t('legend.remove'), () => props.onRemove(id()), close)}
                    </>
                )}
            >
                <Icon name="more" />
            </MenuButton>
        </div>
    );
}
