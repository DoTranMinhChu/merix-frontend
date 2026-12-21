/**
 * Bảng thuộc tính của một hình vẽ, luôn nạp chậm (`lazy`) từ `ChartCell`. Dựa trên
 * broker_intelligence `components/DrawingProperties.tsx` (`750b1eb`); đã sửa:
 * - viết lại bằng Solid trên store vẽ: hình đọc từ `view.objects` (hoàn tác, làm lại khi bảng đang
 *   mở hiện ngay), mỗi đổi là `update`, `setLevels` hay `rename` của store (kiểm `ready`, hoàn tác
 *   được); ô chưa `ready` thì mọi điều khiển tắt;
 * - là hộp thoại không chặn (`role="dialog"`, tên là tên hình, tiêu điểm vào bảng khi mở và về chỗ
 *   mở khi đóng, Esc đóng), đặt trong ô; dạng `sheet` là cùng nội dung ở đáy màn hình (điện thoại);
 * - bảng mức Fibonacci mở ngay trong bảng; mẫu kiểu tách ra `TemplateMenu`;
 * - phạm vi chỉ còn "Mọi khung" / "Chỉ khung này" (tài liệu đã thuộc về một mã);
 * - thêm ô nhập hex và ô tên; bỏ nút nhân bản, ẩn, xoá (menu chuột phải có), giữ nút khoá;
 * - hồ sơ khối lượng ẩn tuỳ chọn bỏ phiên đấu giá: chỉ có nghĩa với nến trong phiên.
 */
import {
    createEffect,
    createSignal,
    createUniqueId,
    For,
    on,
    onCleanup,
    onMount,
    Show,
    type JSX,
} from 'solid-js';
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
import { colourName, PALETTE } from '../../drawings/palette';
import type { TerminalKey, TerminalT } from '../../i18n';
import { formatNumber } from '../../i18n/numbers';
import type { DrawingStore } from '../../state/drawing';
import type { NoticeStore } from '../../state/notices';
import { Icon } from '../icons';
import { FibLevels } from './FibLevels';
import { TemplateMenu } from './TemplateMenu';

const WIDTHS = [1, 1.5, 2, 3, 4];
/** A highlighter marks an area: its widths are a marker's, drawn at half size in an 18px button. */
const HIGHLIGHTER_WIDTHS = [6, 12, 18, 24];
const OPACITIES = [1, 0.75, 0.5, 0.25];
const LINE_STYLES: readonly DrawingLineStyle[] = ['solid', 'dashed', 'dotted'];
const FONT_SIZES = [10, 12, 14, 18, 24];
/** Kinds whose interior can be tinted. */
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
/** Kinds that carry text worth sizing. */
const TEXTUAL = new Set<string>([...TEXT_KINDS, ...LINE_OPTION_KINDS, 'fib', 'fibExtension']);
/** Kinds drawn as a fan of Gann angles: the 1x1 and its neighbours, or every one. */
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
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export interface DrawingPropertiesProps {
    store: DrawingStore;
    drawingId: string;
    /** Khung của ô, cho lựa chọn "Chỉ khung này". */
    timeframe: string;
    /** `sheet`: tấm ở đáy màn hình cho điện thoại (task 12 nối); cùng nội dung, cùng hộp thoại. */
    variant: 'panel' | 'sheet';
    onClose(): void;
    t: TerminalT;
    locale: Locale;
    /** Nơi giữ mẫu kiểu; null khi trình duyệt chặn. */
    storage: Storage | null;
    /** Thông báo của trang, cho nút hoàn tác khi xoá mẫu. */
    notices?: Pick<NoticeStore, 'push'>;
    /** Chỗ đặt bảng trong ô (dạng `panel`). */
    style?: JSX.CSSProperties;
    /** Trả tiêu điểm khi bảng đóng; mặc định về phần tử có tiêu điểm lúc bảng dựng. */
    restoreFocus?(): void;
}

export function DrawingProperties(props: DrawingPropertiesProps): JSX.Element {
    const view = props.store.view;
    const act = props.store.actions;
    const t = props.t;
    const titleId = createUniqueId();
    const [levelsOpen, setLevelsOpen] = createSignal(false);
    const [badHex, setBadHex] = createSignal(false);
    let el: HTMLDivElement | undefined;

    const drawing = () => view.objects.find((d) => d.id === props.drawingId);
    const ready = () => view.docState === 'ready';
    /** Kiểu và chữ: tắt khi ô chưa sửa được hay hình khoá (khoá giữ hình dạng và kiểu, như BI). */
    const off = () => !ready() || drawing()?.locked === true;
    const set = (patch: DrawingPatch) => act.update(props.drawingId, patch);
    // Màu đổi theo lối khác (ô màu, hoàn tác) hay bảng sang hình khác: hết báo sai.
    createEffect(
        on(
            () => `${props.drawingId} ${drawing()?.style.color}`,
            () => setBadHex(false),
            { defer: true },
        ),
    );

    const opener = document.activeElement as HTMLElement | null;
    onMount(() => el?.focus());
    onCleanup(() => {
        const inside = el?.contains(document.activeElement) === true;
        // Sau lượt cập nhật này: nút mở (bánh răng) hiện lại rồi mới nhận tiêu điểm.
        queueMicrotask(() => {
            const lost =
                document.activeElement === null || document.activeElement === document.body;
            if (!inside && !lost) return;
            if (props.restoreFocus) props.restoreFocus();
            else if (opener?.isConnected) opener.focus();
        });
    });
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

                    <div class="props-row" role="group" aria-label={t('style.colour')}>
                        <For each={PALETTE}>
                            {(color) => (
                                <button
                                    type="button"
                                    class="swatch small"
                                    style={{ background: color }}
                                    aria-label={t(colourName(color))}
                                    aria-pressed={color === d().style.color}
                                    disabled={off()}
                                    onClick={() => set({ style: { color } })}
                                />
                            )}
                        </For>
                    </div>
                    <label class="props-field">
                        <span class="props-label">{t('style.hex')}</span>
                        <input
                            type="text"
                            class="props-hex"
                            value={d().style.color}
                            spellcheck={false}
                            aria-invalid={badHex()}
                            disabled={off()}
                            onChange={(e) => {
                                const value = e.currentTarget.value.trim();
                                setBadHex(!HEX.test(value));
                                if (!HEX.test(value)) return;
                                // Dạng của bảng màu (#RRGGBB hoa), để ô màu trùng sáng lên.
                                const color = (
                                    value.length === 4
                                        ? `#${value.slice(1).replace(/./g, (c) => c + c)}`
                                        : value
                                ).toUpperCase();
                                e.currentTarget.value = color;
                                set({ style: { color } });
                            }}
                        />
                    </label>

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

                    {/* A bars pattern's ticks are always solid: dashing a 4px tick shows nothing. */}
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
                                class="props-text-button"
                                aria-pressed={d().style.fill}
                                disabled={off()}
                                onClick={() => set({ style: { fill: !d().style.fill } })}
                            >
                                {t('style.fill')}
                            </button>
                        </Show>
                    </div>

                    {/* A note's lettering and its box (K-90). */}
                    <Show when={TEXT_KINDS.has(d().kind)}>
                        <TextStyle d={d()} t={t} off={off()} set={set} />
                    </Show>

                    <Show when={TEXT_KINDS.has(d().kind) || LINE_OPTION_KINDS.has(d().kind)}>
                        <label class="props-field">
                            <span class="props-label">
                                {/* A note's field says "Note…"; a trend line's says what it is (review M-4). */}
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

                    {/* A trend line's own options (K-84). */}
                    <Show when={LINE_OPTION_KINDS.has(d().kind)}>
                        <label class="props-field">
                            <span class="props-label">{t('drawing.textAlong')}</span>
                            <select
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

                    {/* The level table is opened from here: seven rows would bury every other control. */}
                    <Show when={hasLevels(d().kind)}>
                        <button
                            type="button"
                            class="props-text-button"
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
                <For each={PALETTE}>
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

/** Ô số nguyên kẹp trong `bounds` (số hàng, vùng giá trị của hồ sơ khối lượng). */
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
