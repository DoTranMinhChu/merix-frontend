/**
 * Hình đọc từ `view.objects`, nên hoàn tác và làm lại hiện ngay khi bảng đang mở; mỗi đổi đi qua
 * store (kiểm `ready`, hoàn tác được). Hộp thoại không chặn: Esc đóng, tiêu điểm về chỗ mở. `sheet`
 * là cùng nội dung ở đáy màn hình.
 */
import { createSignal, createUniqueId, For, Show, type JSX } from 'solid-js';
import {
    hasLevels,
    LINE_OPTION_KINDS,
    PROFILE_ROWS,
    PROFILE_VALUE_AREA,
    TEXT_ALONG,
    TEXT_KINDS,
    type Drawing,
    type DrawingLineStyle,
    type DrawingPatch,
    type TextAlong,
} from '@merix/chart';
import type { Locale } from '@core/i18n';
import { drawingName } from '../../drawings/names';
import { colourName, palette } from '../../drawings/palette';
import type { TerminalKey, TerminalT } from '../../i18n';
import { formatNumber } from '../../i18n/numbers';
import type { DrawingStore } from '../../state/drawing';
import type { NoticeStore } from '../../state/notices';
import { ColourField } from '../ColourField';
import { holdDialogFocus } from '../dialogFocus';
import { Icon } from '../icons';
import { FibLevels } from './FibLevels';
import { TemplateMenu } from './TemplateMenu';

const WIDTHS = [1, 1.5, 2, 3, 4];
/** Bút dạ tô một vùng nên nét to; nút vẽ mẫu ở nửa cỡ. */
const HIGHLIGHTER_WIDTHS = [6, 12, 18, 24];
const OPACITIES = [1, 0.75, 0.5, 0.25];
const LINE_STYLES: readonly DrawingLineStyle[] = ['solid', 'dashed', 'dotted'];
const FONT_SIZES = [10, 12, 14, 18, 24];
/** Các loại tô được phần trong. */
const FILLABLE = new Set<string>([
    'rectangle',
    'ellipse',
    'circle',
    'trianglePattern',
    'cypherPattern',
    'parallelChannel',
    'callout',
    'fixedRangeVolumeProfile',
]);
/** Các loại có chữ chỉnh cỡ được. */
const TEXTUAL = new Set<string>([...TEXT_KINDS, ...LINE_OPTION_KINDS, 'fib', 'fibExtension']);
/** Các loại vẽ bằng quạt góc Gann. */
const GANN_FANS = new Set<string>(['gannFan', 'gannAngles']);
const LINE_OPTIONS = [
    ['extendLeft', 'drawing.extendLeft'],
    ['extendRight', 'drawing.extendRight'],
    ['showPriceLabels', 'drawing.priceLabels'],
    ['showStats', 'drawing.stats'],
] as const;
const TEXT_ALONG_KEYS: Record<TextAlong, TerminalKey> = {
    start: 'drawing.textStart',
    middle: 'drawing.textMiddle',
    end: 'drawing.textEnd',
};

export interface DrawingPropertiesProps {
    store: DrawingStore;
    drawingId: string;
    /** Khung của ô, cho lựa chọn "Chỉ khung này". */
    timeframe: string;
    /** `sheet`: tấm ở đáy màn hình cho điện thoại. */
    variant: 'panel' | 'sheet';
    onClose(): void;
    t: TerminalT;
    locale: Locale;
    /** null khi trình duyệt chặn kho. */
    storage: Storage | null;
    /** Cho nút hoàn tác khi xoá mẫu. */
    notices?: Pick<NoticeStore, 'push'>;
    style?: JSX.CSSProperties;
    /** Mặc định về phần tử có tiêu điểm lúc bảng dựng. */
    restoreFocus?(): void;
}

export function DrawingProperties(props: DrawingPropertiesProps): JSX.Element {
    const view = props.store.view;
    const act = props.store.actions;
    const t = props.t;
    const titleId = createUniqueId();
    const [levelsOpen, setLevelsOpen] = createSignal(false);
    let el: HTMLDivElement | undefined;

    const drawing = () => view.objects.find((d) => d.id === props.drawingId);
    const ready = () => view.docState === 'ready';
    /** Khoá giữ cả hình dạng, kiểu và chữ. */
    const off = () => !ready() || drawing()?.locked === true;
    const set = (patch: DrawingPatch) => act.update(props.drawingId, patch);

    holdDialogFocus(() => el, props.restoreFocus);
    const onKey = (e: KeyboardEvent) => {
        // Esc đã có người nhận (menu mẫu, ô tên mẫu) thì để yên.
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        props.onClose();
    };

    return (
        <Show when={drawing()}>
            {(d) => (
                <div
                    ref={(node) => (el = node)}
                    class={`drawing-properties ${props.variant}`}
                    role="dialog"
                    aria-labelledby={titleId}
                    tabIndex={-1}
                    style={props.variant === 'panel' ? props.style : undefined}
                    onKeyDown={onKey}
                    onContextMenu={(e) => e.preventDefault()}
                >
                    <div class="props-head">
                        <h2 id={titleId} class="props-title">
                            {d().name ?? drawingName(d().kind, props.locale)}
                        </h2>
                        <button
                            type="button"
                            class="props-icon"
                            aria-pressed={d().locked}
                            title={t('drawing.lock')}
                            aria-label={t('drawing.lock')}
                            disabled={!ready()}
                            onClick={() => set({ locked: !d().locked })}
                        >
                            <Icon name={d().locked ? 'lock' : 'unlock'} />
                        </button>
                        <button
                            type="button"
                            class="props-icon"
                            title={t('drawing.close')}
                            aria-label={t('drawing.close')}
                            onClick={() => props.onClose()}
                        >
                            <Icon name="close" />
                        </button>
                    </div>

                    <label class="props-field">
                        <span class="props-label">{t('objects.renameField')}</span>
                        <input
                            type="text"
                            value={d().name ?? ''}
                            placeholder={drawingName(d().kind, props.locale)}
                            disabled={!ready()}
                            onChange={(e) => act.rename(props.drawingId, e.currentTarget.value)}
                        />
                    </label>

                    <TemplateMenu
                        drawing={d()}
                        storage={props.storage}
                        notices={props.notices}
                        disabled={off()}
                        t={t}
                        onStyle={(style) => set({ style })}
                    />

                    {/* Dựng lại khi bảng sang hình khác: chữ hex sai của hình trước không ở lại. */}
                    <Show when={props.drawingId} keyed>
                        <ColourField
                            value={d().style.color}
                            label={t('style.colour')}
                            disabled={off()}
                            onColour={(color) => set({ style: { color } })}
                            t={t}
                        />
                    </Show>

                    <div class="props-row" role="group" aria-label={t('style.width')}>
                        <For each={d().kind === 'highlighter' ? HIGHLIGHTER_WIDTHS : WIDTHS}>
                            {(lineWidth) => (
                                <button
                                    type="button"
                                    class="props-choice"
                                    aria-label={formatNumber(lineWidth, props.locale)}
                                    aria-pressed={lineWidth === d().style.lineWidth}
                                    disabled={off()}
                                    onClick={() => set({ style: { lineWidth } })}
                                >
                                    <span
                                        class="selection-rule"
                                        style={{
                                            height: `${d().kind === 'highlighter' ? lineWidth / 2 : lineWidth}px`,
                                        }}
                                    />
                                </button>
                            )}
                        </For>
                    </div>

                    {/* Vạch của mẫu nến chỉ dài 4px: nét đứt không thấy gì, nên luôn liền. */}
                    <Show when={d().kind !== 'barsPattern'}>
                        <div class="props-row" role="group" aria-label={t('style.lineStyle')}>
                            <For each={LINE_STYLES}>
                                {(lineStyle) => (
                                    <button
                                        type="button"
                                        class="props-choice"
                                        title={t(`style.${lineStyle}`)}
                                        aria-label={t(`style.${lineStyle}`)}
                                        aria-pressed={lineStyle === d().style.lineStyle}
                                        disabled={off()}
                                        onClick={() => set({ style: { lineStyle } })}
                                    >
                                        <span class={`selection-dash ${lineStyle}`} />
                                    </button>
                                )}
                            </For>
                        </div>
                    </Show>

                    <div class="props-row">
                        <label class="props-field">
                            <span class="props-label">{t('style.opacity')}</span>
                            <select
                                class="sel"
                                value={String(d().style.opacity)}
                                disabled={off()}
                                onChange={(e) =>
                                    set({ style: { opacity: Number(e.currentTarget.value) } })
                                }
                            >
                                <For each={OPACITIES}>
                                    {(o) => (
                                        <option value={String(o)}>{Math.round(o * 100)}%</option>
                                    )}
                                </For>
                            </select>
                        </label>
                        <Show when={TEXTUAL.has(d().kind)}>
                            <label class="props-field">
                                <span class="props-label">{t('style.fontSize')}</span>
                                <select
                                    class="sel"
                                    value={String(d().style.fontSize)}
                                    disabled={off()}
                                    onChange={(e) =>
                                        set({ style: { fontSize: Number(e.currentTarget.value) } })
                                    }
                                >
                                    <For each={FONT_SIZES}>
                                        {(size) => <option value={String(size)}>{size}px</option>}
                                    </For>
                                </select>
                            </label>
                        </Show>
                        <Show when={FILLABLE.has(d().kind)}>
                            <button
                                type="button"
                                class="btn btn-secondary"
                                aria-pressed={d().style.fill}
                                disabled={off()}
                                onClick={() => set({ style: { fill: !d().style.fill } })}
                            >
                                {t('style.fill')}
                            </button>
                        </Show>
                    </div>

                    <Show when={TEXT_KINDS.has(d().kind)}>
                        <TextStyle d={d()} t={t} off={off()} set={set} />
                    </Show>

                    <Show when={TEXT_KINDS.has(d().kind) || LINE_OPTION_KINDS.has(d().kind)}>
                        <label class="props-field">
                            <span class="props-label">
                                {/* Nhãn ô chữ khác nhau giữa ghi chú và đường xu hướng. */}
                                {t(
                                    TEXT_KINDS.has(d().kind)
                                        ? 'drawing.textPlaceholder'
                                        : 'drawing.lineText',
                                )}
                            </span>
                            <input
                                type="text"
                                value={d().text ?? ''}
                                disabled={off()}
                                onChange={(e) => set({ text: e.currentTarget.value })}
                            />
                        </label>
                    </Show>

                    <Show when={LINE_OPTION_KINDS.has(d().kind)}>
                        <label class="props-field">
                            <span class="props-label">{t('drawing.textAlong')}</span>
                            <select
                                class="sel"
                                value={d().style.textAlign ?? 'middle'}
                                disabled={off()}
                                onChange={(e) =>
                                    set({
                                        style: { textAlign: e.currentTarget.value as TextAlong },
                                    })
                                }
                            >
                                <For each={TEXT_ALONG}>
                                    {(along) => (
                                        <option value={along}>{t(TEXT_ALONG_KEYS[along])}</option>
                                    )}
                                </For>
                            </select>
                        </label>
                        <For each={LINE_OPTIONS}>
                            {([name, key]) => (
                                <label class="props-check">
                                    <input
                                        type="checkbox"
                                        checked={d().style[name] === true}
                                        disabled={off()}
                                        onChange={(e) =>
                                            set({ style: { [name]: e.currentTarget.checked } })
                                        }
                                    />
                                    {t(key)}
                                </label>
                            )}
                        </For>
                    </Show>
                    <Show when={GANN_FANS.has(d().kind)}>
                        <label class="props-check">
                            <input
                                type="checkbox"
                                checked={d().style.allAngles === true}
                                disabled={off()}
                                onChange={(e) =>
                                    set({ style: { allAngles: e.currentTarget.checked } })
                                }
                            />
                            {t('drawing.allAngles')}
                        </label>
                    </Show>

                    <Show when={d().kind === 'fixedRangeVolumeProfile'}>
                        <div class="props-row">
                            <Bounded
                                label={t('indicator.input.rows')}
                                bounds={PROFILE_ROWS}
                                value={d().style.profileRows}
                                disabled={off()}
                                onValue={(profileRows) => set({ style: { profileRows } })}
                            />
                            <Bounded
                                label={t('indicator.input.valueArea')}
                                bounds={PROFILE_VALUE_AREA}
                                value={d().style.profileValueArea}
                                disabled={off()}
                                onValue={(profileValueArea) => set({ style: { profileValueArea } })}
                            />
                        </div>
                    </Show>

                    {/* Bảng mức mở riêng: bảy hàng sẽ đẩy mọi điều khiển khác xuống dưới. */}
                    <Show when={hasLevels(d().kind)}>
                        <button
                            type="button"
                            class="btn btn-secondary"
                            aria-expanded={levelsOpen()}
                            onClick={() => setLevelsOpen(!levelsOpen())}
                        >
                            {t('fib.levels')}
                        </button>
                        <Show when={levelsOpen()}>
                            <FibLevels
                                drawing={d()}
                                locale={props.locale}
                                t={t}
                                disabled={off()}
                                onLevels={(levels) => act.setLevels(props.drawingId, levels)}
                            />
                        </Show>
                    </Show>

                    <div class="props-scope" role="radiogroup" aria-label={t('drawing.appliesTo')}>
                        <span class="props-label">{t('drawing.appliesTo')}</span>
                        <label class="props-check">
                            <input
                                type="radio"
                                name={`${titleId}-scope`}
                                checked={(d().timeframes ?? []).length === 0}
                                disabled={!ready()}
                                onChange={() => set({ timeframes: [] })}
                            />
                            {t('drawing.allTimeframes')}
                        </label>
                        <label class="props-check">
                            <input
                                type="radio"
                                name={`${titleId}-scope`}
                                checked={(d().timeframes ?? []).includes(props.timeframe)}
                                disabled={!ready()}
                                onChange={() => set({ timeframes: [props.timeframe] })}
                            />
                            {t('drawing.thisTimeframe')}
                        </label>
                    </div>
                </div>
            )}
        </Show>
    );
}

/** Đậm, nghiêng, nền và viền của hình chữ. */
function TextStyle(props: {
    d: Drawing;
    t: TerminalT;
    off: boolean;
    set(patch: DrawingPatch): void;
}): JSX.Element {
    const t = props.t;
    const style = () => props.d.style;
    const noBackground = () => (style().background ?? '') === '';
    return (
        <>
            <div class="props-row">
                <For each={['bold', 'italic'] as const}>
                    {(name) => (
                        <button
                            type="button"
                            class={`props-choice ${name}`}
                            title={t(`style.${name}`)}
                            aria-label={t(`style.${name}`)}
                            aria-pressed={style()[name] === true}
                            disabled={props.off}
                            onClick={() => props.set({ style: { [name]: style()[name] !== true } })}
                        >
                            {name === 'bold' ? 'B' : 'I'}
                        </button>
                    )}
                </For>
                <label class="props-check">
                    <input
                        type="checkbox"
                        checked={style().border === true}
                        disabled={props.off}
                        onChange={(e) => props.set({ style: { border: e.currentTarget.checked } })}
                    />
                    {t('style.border')}
                </label>
            </div>
            <div class="props-row" role="group" aria-label={t('style.background')}>
                <button
                    type="button"
                    class="swatch small none"
                    title={t('style.noBackground')}
                    aria-label={t('style.noBackground')}
                    aria-pressed={noBackground()}
                    disabled={props.off}
                    onClick={() => props.set({ style: { background: '' } })}
                />
                <For each={palette()}>
                    {(color) => (
                        <button
                            type="button"
                            class="swatch small"
                            style={{ background: color }}
                            aria-label={`${t('style.background')} ${t(colourName(color))}`}
                            aria-pressed={color === style().background}
                            disabled={props.off}
                            onClick={() => props.set({ style: { background: color } })}
                        />
                    )}
                </For>
            </div>
            <Show when={!noBackground()}>
                <label class="props-field">
                    <span class="props-label">{t('style.backgroundOpacity')}</span>
                    <select
                        class="sel"
                        value={String(style().backgroundOpacity ?? 1)}
                        disabled={props.off}
                        onChange={(e) =>
                            props.set({
                                style: { backgroundOpacity: Number(e.currentTarget.value) },
                            })
                        }
                    >
                        <For each={OPACITIES}>
                            {(o) => <option value={String(o)}>{Math.round(o * 100)}%</option>}
                        </For>
                    </select>
                </label>
            </Show>
        </>
    );
}

/** Ô số nguyên kẹp trong `bounds`. */
function Bounded(props: {
    label: string;
    bounds: { readonly min: number; readonly max: number; readonly default: number };
    value: number | undefined;
    disabled: boolean;
    onValue(value: number): void;
}): JSX.Element {
    return (
        <label class="props-field">
            <span class="props-label">{props.label}</span>
            <input
                type="number"
                inputMode="numeric"
                min={props.bounds.min}
                max={props.bounds.max}
                step={1}
                value={props.value ?? props.bounds.default}
                disabled={props.disabled}
                onChange={(e) => {
                    const input = e.currentTarget;
                    const raw = Number(input.value);
                    const value =
                        Number.isFinite(raw) && input.value !== ''
                            ? Math.min(
                                  props.bounds.max,
                                  Math.max(props.bounds.min, Math.round(raw)),
                              )
                            : (props.value ?? props.bounds.default);
                    // Giá trị bị kẹp hay bỏ: ô hiện lại đúng con số đã ghi.
                    input.value = String(value);
                    if (value !== props.value) props.onValue(value);
                }}
            />
        </label>
    );
}
