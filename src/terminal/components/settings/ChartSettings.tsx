/**
 * Hộp "Cài đặt biểu đồ", luôn nạp chậm. Dựa trên broker_intelligence
 * `components/ChartSettings.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid trên `ws.chartSettings`
 * (chung mọi ô, đổi là áp ngay), ba thẻ, bỏ múi giờ, giờ mở rộng, chủ đề, cảnh báo, đếm ngược,
 * ngắt phiên, cột danh mục, khoá thang và "áp cho mọi biểu đồ".
 */
import {
    createEffect,
    createSignal,
    createUniqueId,
    For,
    Match,
    onCleanup,
    Show,
    Switch,
    type JSX,
} from 'solid-js';
import { unwrap } from 'solid-js/store';
import type { Locale } from '@core/i18n';
import { terminalT, type TerminalKey } from '../../i18n';
import type { NoticeStore } from '../../state/notices';
import type { WorkspaceActions } from '../../state/workspace';
import type {
    ChartSettings as Settings,
    ChartSettingsDefaults,
    TerminalWorkspace,
} from '../../workspace/storage';
import { checkNumber } from '../checkNumber';
import { ColourField } from '../ColourField';
import { holdDialogFocus, trapTab } from '../dialogFocus';
import { Icon } from '../icons';

export type { ChartSettingsDefaults };

export interface ChartSettingsProps {
    locale: Locale;
    settings: Settings;
    /** Giá trị của ô khi trường thiếu (`ChartCell.settingDefaults`). */
    defaults: ChartSettingsDefaults;
    onChange(patch: { [K in keyof Settings]?: Settings[K] | undefined }): void;
    onReset(): void;
    onClose(): void;
    /** Trả tiêu điểm khi hộp đóng; mặc định về phần tử có tiêu điểm lúc hộp dựng. */
    restoreFocus?(): void;
}

type Tab = 'candles' | 'scales' | 'appearance';
const TABS: readonly Tab[] = ['candles', 'scales', 'appearance'];
type Flag = {
    [K in keyof ChartSettingsDefaults]: ChartSettingsDefaults[K] extends boolean ? K : never;
}[keyof ChartSettingsDefaults];
type Colour = {
    [K in keyof ChartSettingsDefaults]: ChartSettingsDefaults[K] extends string ? K : never;
}[keyof ChartSettingsDefaults];
const STOPS = 'button:not([disabled]):not([tabindex="-1"]), input, select';

export interface ChartSettingsHostProps extends Pick<
    ChartSettingsProps,
    'locale' | 'defaults' | 'onClose' | 'restoreFocus'
> {
    ws: Pick<TerminalWorkspace, 'chartSettings'>;
    actions: Pick<WorkspaceActions, 'setChartSettings' | 'resetChartSettings'>;
    notices: Pick<NoticeStore, 'push'>;
}

/** Hộp nối vào store: "Đặt lại" kèm thông báo hoàn tác, nằm cùng chunk nạp chậm. */
export function ChartSettingsHost(props: ChartSettingsHostProps): JSX.Element {
    const reset = () => {
        const before = { ...unwrap(props.ws.chartSettings) };
        if (Object.keys(before).length === 0) return;
        // Giữ riêng: hộp có thể đã đóng khi bấm Hoàn tác.
        const actions = props.actions;
        actions.resetChartSettings();
        props.notices.push('settings.chartReset', undefined, {
            labelKey: 'toast.undo',
            run: () => {
                actions.resetChartSettings();
                actions.setChartSettings(before);
            },
        });
    };
    return (
        <ChartSettings
            locale={props.locale}
            settings={props.ws.chartSettings}
            defaults={props.defaults}
            onChange={props.actions.setChartSettings}
            onReset={reset}
            onClose={() => props.onClose()}
            restoreFocus={props.restoreFocus}
        />
    );
}

export function ChartSettings(props: ChartSettingsProps): JSX.Element {
    const t = terminalT(props.locale);
    const ids = createUniqueId();
    const [tab, setTab] = createSignal<Tab>('candles');
    let box: HTMLDivElement | undefined;
    holdDialogFocus(() => box, props.restoreFocus);

    // Pha capture: Esc đóng hộp trước khi tới biểu đồ khuất sau nền tối.
    const onEscape = (event: KeyboardEvent) => {
        if (event.key !== 'Escape' || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        props.onClose();
    };
    document.addEventListener('keydown', onEscape, true);
    onCleanup(() => document.removeEventListener('keydown', onEscape, true));

    // Đặt sau khi các mục đã có: `value` trên `<select>` chạy trước khi `<For>` gắn mục.
    const precisionField = (select: HTMLSelectElement) =>
        createEffect(() => (select.value = String(props.settings.precision ?? 'auto')));
    // Giá trị đang áp đổi (về mặc định, hoàn tác) thì ô nhận nó và bỏ dấu sai.
    let closeButton: HTMLButtonElement | undefined;
    const [marginError, setMarginError] = createSignal<string | null>(null);
    const marginId = createUniqueId();
    const marginField = (input: HTMLInputElement) =>
        createEffect(() => {
            input.value = String(props.settings.rightMargin ?? props.defaults.rightMargin);
            setMarginError(null);
        });

    const colour = (key: Colour, label: TerminalKey) => (
        <div class="settings-part">
            <p class="settings-section">{t(label)}</p>
            <ColourField
                value={props.settings[key] ?? props.defaults[key]}
                label={t(label)}
                onColour={(value) => props.onChange({ [key]: value })}
                t={t}
            />
        </div>
    );
    const check = (key: Flag, label: TerminalKey) => (
        <label class="props-check">
            <input
                type="checkbox"
                checked={props.settings[key] ?? props.defaults[key]}
                onChange={(e) => props.onChange({ [key]: e.currentTarget.checked })}
            />
            {t(label)}
        </label>
    );

    const onTabKey = (event: KeyboardEvent) => {
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
        if (step === 0) return;
        event.preventDefault();
        const next = TABS[(TABS.indexOf(tab()) + step + TABS.length) % TABS.length]!;
        setTab(next);
        document.getElementById(`${ids}-${next}`)?.focus();
    };

    return (
        <>
            <div class="chart-settings-backdrop" onPointerDown={() => props.onClose()} />
            <div
                ref={(el) => (box = el)}
                class="chart-settings"
                role="dialog"
                aria-modal="true"
                aria-labelledby={`${ids}-title`}
                tabIndex={-1}
                onKeyDown={(e) => e.key === 'Tab' && trapTab(e, box!, STOPS)}
            >
                <div class="props-head">
                    <h2 id={`${ids}-title`} class="props-title">
                        {t('settings.chartTitle')}
                    </h2>
                    <button
                        type="button"
                        class="props-icon"
                        title={t('settings.close')}
                        aria-label={t('settings.close')}
                        onClick={() => props.onClose()}
                    >
                        <Icon name="close" />
                    </button>
                </div>
                <div class="tabs indicator-tabs" role="tablist">
                    <For each={TABS}>
                        {(name) => (
                            <button
                                type="button"
                                role="tab"
                                id={`${ids}-${name}`}
                                class="tab"
                                aria-selected={tab() === name}
                                aria-controls={`${ids}-panel`}
                                tabIndex={tab() === name ? 0 : -1}
                                onClick={() => setTab(name)}
                                onKeyDown={onTabKey}
                            >
                                {t(`settings.tab.${name}`)}
                            </button>
                        )}
                    </For>
                </div>
                <div
                    class="chart-settings-body"
                    role="tabpanel"
                    id={`${ids}-panel`}
                    aria-labelledby={`${ids}-${tab()}`}
                >
                    <Switch>
                        <Match when={tab() === 'candles'}>
                            {colour('upColor', 'settings.upColor')}
                            {colour('downColor', 'settings.downColor')}
                            {colour('wickUpColor', 'settings.wickUp')}
                            {colour('wickDownColor', 'settings.wickDown')}
                            {check('borderVisible', 'settings.border')}
                            <label class="props-field">
                                <span class="props-label">{t('settings.precision')}</span>
                                <select
                                    class="sel"
                                    ref={precisionField}
                                    onChange={(e) => {
                                        const value = e.currentTarget.value;
                                        props.onChange({
                                            precision:
                                                value === 'auto'
                                                    ? undefined
                                                    : (Number(value) as Settings['precision']),
                                        });
                                    }}
                                >
                                    <option value="auto">{t('settings.precisionAuto')}</option>
                                    <For each={[0, 1, 2, 3, 4]}>
                                        {(n) => <option value={n}>{n}</option>}
                                    </For>
                                </select>
                            </label>
                        </Match>
                        <Match when={tab() === 'scales'}>
                            {check('lastPriceLine', 'scaleMenu.lastPrice')}
                            {check('previousCloseLine', 'scaleMenu.previousClose')}
                            {check('highLowLabels', 'scaleMenu.highLow')}
                            {check('indicatorValues', 'scaleMenu.indicatorValues')}
                            <label class="props-field">
                                <span class="props-label">{t('settings.rightMargin')}</span>
                                <input
                                    type="number"
                                    min={0}
                                    max={50}
                                    step={1}
                                    ref={marginField}
                                    aria-invalid={marginError() !== null}
                                    aria-describedby={marginError() === null ? undefined : marginId}
                                    onChange={(e) => {
                                        const checked = checkNumber(
                                            e.currentTarget.value.trim(),
                                            { min: 0, max: 50, whole: true },
                                            t,
                                            props.locale,
                                        );
                                        // Ngoài miền: giữ chữ đã gõ, nói lý do, không áp.
                                        if (typeof checked === 'string')
                                            return setMarginError(checked);
                                        setMarginError(null);
                                        props.onChange({ rightMargin: checked });
                                    }}
                                />
                            </label>
                            <Show when={marginError()}>
                                {(message) => (
                                    <span id={marginId} class="field-error" role="alert">
                                        {message()}
                                    </span>
                                )}
                            </Show>
                        </Match>
                        <Match when={tab() === 'appearance'}>
                            {check('gridHorizontal', 'settings.gridH')}
                            {check('gridVertical', 'settings.gridV')}
                            {colour('gridColor', 'settings.gridColor')}
                            {colour('crosshairColor', 'settings.crosshairColor')}
                            {check('watermark', 'settings.watermark')}
                            {check('events', 'settings.events')}
                        </Match>
                    </Switch>
                </div>
                <div class="settings-foot">
                    <button
                        type="button"
                        class="btn btn-secondary"
                        disabled={Object.keys(props.settings).length === 0}
                        onClick={() => {
                            props.onReset();
                            // Nút vừa tự tắt: tiêu điểm sang "Đóng", kẻo rơi xuống `body`.
                            closeButton?.focus();
                        }}
                    >
                        {t('settings.resetChart')}
                    </button>
                    <button
                        ref={(el) => (closeButton = el)}
                        type="button"
                        class="btn btn-primary"
                        onClick={() => props.onClose()}
                    >
                        {t('settings.close')}
                    </button>
                </div>
            </div>
        </>
    );
}
