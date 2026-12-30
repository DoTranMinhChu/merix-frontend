/**
 * Một dòng chú giải của chỉ báo: ô màu, tên, giá trị, rồi các nút ẩn hiện, cài đặt, gỡ và menu "⋯"
 * (đưa khung lên, xuống, vào khung giá hay ra khung riêng, gỡ). Dựa trên broker_intelligence
 * `components/ChartLegend.tsx` và `components/IndicatorMenu.tsx` (`750b1eb`); đã sửa: viết lại bằng
 * Solid, menu dòng là `MenuButton` thay menu chuột phải, bỏ kéo thả, chạm giữ, cảnh báo, "áp mọi ô" và
 * "thêm vào khung này". Chỉ báo của người dùng thêm khoá, lý do hỏng, "Thử lại", dấu có bản mới, và trong
 * menu "Cập nhật lên…", "Sửa công thức".
 */
import { createMemo, Index, onCleanup, Show, untrack, type JSX } from 'solid-js';
import { localePath, type Locale } from '@core/i18n';
import { NO_VALUE } from '@core/i18n/format';
import { terminalT, type TerminalKey } from '../../i18n';
import { formatNumber } from '../../i18n/numbers';
import type { IndicatorInstance } from '../../indicators/instance';
import type { FailureReason } from '../../formula/protocol';
import type { IndicatorReading } from '../../indicators/layer';
import { failureText, partName } from '../../indicators/lines';
import { builtinById } from '../../indicators/registry';
import { placementOf, resolveSample } from '../../indicators/resolve';
import { isUserDefId, userInfo } from '../../indicators/user';
import { defaultColour } from '../../theme';
import { drawnColour, theme } from '../../themeSignal';
import { Icon } from '../icons';
import { MenuButton } from '../MenuButton';

/** Những lần hỏng mà chạy lại có thể được; còn lại phải sửa công thức hay đổi chỉ báo. */
const RECOVERABLE: readonly (FailureReason | null)[] = [
    'timeout',
    'offline',
    'crashed',
    'busy',
    'limited',
    'barsChanged',
];

export interface LegendRowCallbacks {
    onToggle(id: string): void;
    onRemove(id: string): void;
    onMove(id: string, delta: -1 | 1): void;
    onPlace(id: string, pane: 'main' | 'own'): void;
    /** Không có thì không có nút bánh răng. */
    onSettings?(id: string, opener: HTMLElement): void;
    /** Chỉ cho chỉ báo của người dùng: sửa công thức, lên bản mới, chạy lại sau lỗi. */
    onEdit?(id: string): void;
    onUpgrade?(id: string): void;
    onRetry?(id: string): void;
    /** Đặt cảnh báo trên một đường; `name` là tên đầy đủ của nó. */
    onAlert?(id: string, plotId: string, name: string): void;
    /** Kiểm thử chỉ báo có `buy()`. */
    onTest?(id: string): void;
}

export interface LegendRowProps extends LegendRowCallbacks {
    reading: IndicatorReading;
    instance: IndicatorInstance;
    /** Chỗ trong danh sách chỉ báo của ô: lên bản mới thì id đổi, chỗ thì không. */
    index: number;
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
        v === null ? NO_VALUE : formatNumber(v, props.locale, { precision: 2, compact: true });
    const def = () => builtinById(props.instance.defId);
    const user = () => {
        const { defId } = props.instance;
        const info = isUserDefId(defId) ? userInfo(defId) : null;
        return info?.state === 'ready' ? info : null;
    };
    const newer = () => user()?.newer;
    const alertable = () => props.reading.values.filter((each) => each.plotId !== undefined);
    const why = () => failureText(props.reading.failure, t, props.instance.defId);
    // Chưa biết tên thì tên tạm đã nói là đang tải.
    const loading = t('indicator.user.loading');
    const waiting = () =>
        props.reading.pending && props.reading.values.length === 0 && props.label !== loading;
    // Khối lượng, VPVR và Vol MA đang nằm trong khung khối lượng không đổi khung được.
    const placeable = () =>
        def()?.source !== null &&
        def()?.volumeProfile !== true &&
        !(def()?.onVolume === true && props.reading.paneId === 'volume');
    // Dòng ẩn không có giá trị: ô màu giữ màu đường đầu của phiên bản (màu người chọn, không thì của
    // công thức, như khi hiện; rồi CSS làm mờ). Chạy công thức trên nến giả một lần mỗi khi tham số
    // hay kiểu đổi, không mỗi lần rê chuột (chú giải đọc lại mỗi lần).
    const valueless = createMemo(() => props.reading.values.length === 0);
    const sampleColour = createMemo(() =>
        valueless() ? (theme(), resolveSample(props.instance).plots[0]?.color) : undefined,
    );
    const swatch = () =>
        drawnColour(
            props.reading.values[0]?.color ?? sampleColour() ?? def()?.color ?? defaultColour(),
        );
    let row: HTMLDivElement | undefined;
    /**
     * Chạy `fn` (ẩn hiện, gỡ) khi tiêu điểm đang ở dòng này. Dòng có thể bị dựng lại ở khối khác hay
     * bị gỡ: tiêu điểm rơi khỏi chú giải thì đưa về `selector` trong lớp phủ của ô, không thì biểu đồ.
     */
    const keepFocus = (fn: () => void, selector: string) => {
        const scope = row?.closest<HTMLElement>('.chart-overlay');
        const had = row?.contains(document.activeElement) === true;
        fn();
        if (had && scope)
            refocus(
                () =>
                    scope.querySelector<HTMLElement>(selector) ??
                    scope.closest('.chart-cell')?.querySelector<HTMLElement>('.chart-host'),
            );
    };
    /** Sau lượt cập nhật này, nếu tiêu điểm đã rơi khỏi trang thì đưa về `target`. */
    const refocus = (target: () => HTMLElement | null | undefined) =>
        queueMicrotask(() => {
            const now = document.activeElement;
            if (!now?.isConnected || now === document.body) target()?.focus();
        });
    const eye = () => `.legend-row[data-id="${id()}"] .legend-eye`;
    const toggle = () => keepFocus(() => props.onToggle(id()), eye());
    const remove = () => keepFocus(() => props.onRemove(id()), '.legend-toggle');
    // Đổi khung dựng lại dòng ở khối khác hay đổi chỗ các khối: tiêu điểm về nút "⋯" của dòng.
    const options = () => `.legend-row[data-id="${id()}"] .legend-button[aria-haspopup]`;
    const move = (delta: -1 | 1) => keepFocus(() => props.onMove(id(), delta), options());
    const place = (pane: 'main' | 'own') => keepFocus(() => props.onPlace(id(), pane), options());
    // Đang chạy lại thì nút "Thử lại" không còn.
    const retry = () => keepFocus(() => props.onRetry!(id()), options());
    const upgrade = () =>
        keepFocus(
            () => props.onUpgrade!(id()),
            `.legend-row[data-at="${props.index}"] .legend-button[aria-haspopup]`,
        );
    // Tải xong, lâu sau cú bấm, dòng mới sang khối của khung riêng: tiêu điểm đang ở nó thì theo sang.
    // Hai chuỗi lấy sẵn: lúc dọn, `props.instance` có thể không còn.
    const [toEye, toOptions] = [eye(), options()];
    onCleanup(() => {
        const active = document.activeElement;
        if (!active || !row?.contains(active)) return;
        const scope = row.closest<HTMLElement>('.chart-overlay');
        const selector = active.matches('.legend-eye') ? toEye : toOptions;
        refocus(() => scope?.querySelector<HTMLElement>(selector));
    });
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
        <div
            ref={(el) => (row = el)}
            class="legend-row"
            classList={{
                'is-hidden': props.reading.hidden,
                'is-failed': props.reading.error && !props.reading.hidden,
            }}
            data-id={props.instance.id}
            data-at={props.index}
        >
            <span class="legend-swatch" style={{ background: swatch() }} />
            <bdi class="legend-name" title={props.label}>
                {props.label}
            </bdi>
            <Show when={user()?.hidden}>
                <span
                    class="legend-lock"
                    role="img"
                    aria-label={t('indicator.user.hidden')}
                    title={t('indicator.user.hidden')}
                >
                    <Icon name="lock" size={12} />
                </span>
            </Show>
            <Show when={newer()}>
                <span
                    class="legend-newer"
                    role="img"
                    aria-label={t('legend.newVersion')}
                    title={t('legend.newVersion')}
                />
            </Show>
            <Show when={!props.reading.hidden}>
                <Show
                    when={!props.reading.error}
                    fallback={
                        <>
                            <Show
                                when={props.reading.failure === 'signIn'}
                                fallback={<span class="legend-error">{why()}</span>}
                            >
                                <a
                                    class="legend-error"
                                    href={`${localePath(props.locale, '/account/sign-in')}?next=${encodeURIComponent(location.pathname + location.search)}`}
                                >
                                    {why()}
                                </a>
                            </Show>
                            <Show
                                when={props.onRetry && RECOVERABLE.includes(props.reading.failure)}
                            >
                                <button
                                    type="button"
                                    class="legend-retry"
                                    aria-label={named('legend.retry')}
                                    onClick={retry}
                                >
                                    {t('legend.retry')}
                                </button>
                            </Show>
                        </>
                    }
                >
                    <Show when={waiting()}>
                        <span class="legend-value">{loading}</span>
                    </Show>
                    <Index each={props.reading.values}>
                        {(each) => (
                            <span class="legend-value" style={{ '--ink': each().color }}>
                                {value(each().value)}
                            </span>
                        )}
                    </Index>
                </Show>
            </Show>
            <button
                type="button"
                class="legend-button legend-eye"
                title={t(props.reading.hidden ? 'legend.show' : 'legend.hide')}
                aria-label={named(props.reading.hidden ? 'legend.show' : 'legend.hide')}
                onClick={toggle}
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
                onClick={remove}
            >
                <Icon name="close" />
            </button>
            <MenuButton
                class="legend-button"
                label={named('legend.options')}
                menu={(close) => (
                    <>
                        {/* Chỉ khi có khung để đổi chỗ (PF14): Vol MA trong khung khối lượng thì không. */}
                        <Show when={props.canMoveUp || props.canMoveDown}>
                            {item(t('legend.paneUp'), () => move(-1), close, !props.canMoveUp)}
                            {item(t('legend.paneDown'), () => move(1), close, !props.canMoveDown)}
                        </Show>
                        <Show when={placeable()}>
                            {placementOf(props.instance) === 'main'
                                ? item(t('legend.toOwn'), () => place('own'), close)
                                : item(t('legend.toMain'), () => place('main'), close)}
                        </Show>
                        <Show when={props.onUpgrade && newer()}>
                            {(next) =>
                                item(
                                    t('legend.upgrade', { version: next().version }),
                                    upgrade,
                                    close,
                                )
                            }
                        </Show>
                        <Show when={props.onEdit && props.instance.defId.startsWith('custom:')}>
                            {item(t('legend.edit'), () => props.onEdit!(id()), close)}
                        </Show>
                        <Show when={props.onTest && user()?.signals.includes('BUY')}>
                            {item(t('panel.tab.tester'), () => props.onTest!(id()), close)}
                        </Show>
                        {props.onAlert &&
                            untrack(alertable).map(({ plotId, title }, _, { length }) => {
                                const name = partName(title, t, 'plot', props.instance.defId);
                                const only = length === 1;
                                return item(
                                    only ? t('legend.alert') : t('legend.alertOn', { name }),
                                    () =>
                                        props.onAlert!(
                                            id(),
                                            plotId!,
                                            only ? props.label : `${props.label} ${name}`,
                                        ),
                                    close,
                                );
                            })}
                        {item(t('legend.remove'), remove, close)}
                    </>
                )}
            >
                <Icon name="more" />
            </MenuButton>
        </div>
    );
}
