/**
 * Hộp cài đặt của một chỉ báo trên một ô, luôn nạp chậm (`lazy`) từ `ChartCell`. Dựa trên
 * broker_intelligence `components/IndicatorSettings.tsx` (`750b1eb`); đã sửa:
 * - viết lại bằng Solid; là hộp thoại không chặn trong ô như bảng thuộc tính hình vẽ (tiêu điểm
 *   vào hộp khi mở, về chỗ mở khi đóng, Esc hay × đóng và giữ thay đổi); dạng `sheet` ở đáy màn
 *   hình cho điện thoại;
 * - bỏ tên tự đặt, thang, số lẻ, kiểu vẽ và nguồn là chỉ báo khác; thêm nút Huỷ (trả tham số và kiểu
 *   về lúc mở; ẩn, khung, chiều cao đổi ở chỗ khác thì giữ) và Xong;
 * - kiểu theo chỉ số đường và vùng tô; mức có nét và ô hiện; màu là `ColourField` dùng chung (PF11).
 *
 * Writes overrides, never a resolved copy, so an untouched field keeps
 * inheriting from the indicator's definition and "reset" can delete a field
 * rather than re-write its default. Changes apply immediately.
 */
import {
    createEffect,
    createMemo,
    createSignal,
    createUniqueId,
    For,
    Index,
    on,
    Show,
    type JSX,
} from 'solid-js';
import { DEFAULT_LINE_STYLE, profileColors, themeStyles, type ChartTheme } from '@merix/chart';
import type { InputDeclaration, ParameterValue } from '@merix/formula';
import type { Locale } from '@core/i18n';
import { type TerminalKey, type TerminalT } from '../../i18n';
import { formatNumber } from '../../i18n/numbers';
import {
    HEX_COLOUR,
    isColoured,
    MAX_LEVELS,
    type COLOUR_KEYS,
    type ColouredId,
    type FillStyle,
    type IndicatorInstance,
    type IndicatorPatch,
    type LevelStyle,
    type PlotStyle,
} from '../../indicators/instance';
import { builtinById } from '../../indicators/registry';
import {
    defaultLevels,
    definitionInputs,
    effectiveParams,
    indicatorName,
    LEVEL_COLOR,
    levelTitle,
    resolveSample,
    shortLabel,
    type RealOutput,
} from '../../indicators/resolve';
import { failureText, partName } from '../../indicators/lines';
import { isUserDefId, userInfo } from '../../indicators/user';
import { editorT } from '../../i18n/editor';
import { ColourField } from '../ColourField';
import { holdDialogFocus } from '../dialogFocus';
import { theme } from '../../themeSignal';
import { Icon } from '../icons';
import { InputControl } from './InputControl';

const WIDTHS = [1, 2, 3, 4];
const DASHES = ['solid', 'dashed', 'dotted'] as const;
/** Các trường hộp cài đặt sửa: Về mặc định xoá chúng, Huỷ trả chúng về lúc mở. */
const FIELDS = ['params', 'plots', 'levels', 'fills', 'colors'] as const;
/** `rgb()`/`rgba()` của engine thành `#rrggbb` (ô màu chỉ nhận màu đục); dạng khác giữ nguyên. */
export const opaque = (colour: string): string => {
    const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/.exec(colour);
    if (!rgb) return colour;
    return (
        '#' +
        rgb
            .slice(1)
            .map((part) => Number(part).toString(16).padStart(2, '0'))
            .join('')
    );
};
/**
 * Màu trong công thức của người dùng có thể là tên CSS hay hex 3, 4, 8 chữ số, còn kho chỉ giữ
 * `#rrggbb`. Để trình duyệt đọc giúp: canvas trả màu đục ở dạng `#rrggbb`, màu có alpha ở dạng
 * `rgba()` (phần trong suốt mất ở đây), và giữ màu đặt trước khi chuỗi không phải màu.
 */
function hexOf(colour: string): string {
    if (HEX_COLOUR.test(colour)) return colour;
    const ctx = document.createElement('canvas').getContext('2d');
    if (ctx === null) return LEVEL_COLOR;
    ctx.fillStyle = LEVEL_COLOR;
    ctx.fillStyle = colour;
    return opaque(ctx.fillStyle);
}
/** Tên ô màu và màu mặc định của engine (đục hẳn) theo công thức và khoá của `COLOUR_KEYS`. */
function coloursOf(theme: ChartTheme): {
    [Id in ColouredId]: Record<(typeof COLOUR_KEYS)[Id][number], [TerminalKey, string]>;
} {
    const { volume } = themeStyles(theme);
    const profile = profileColors(theme);
    return {
        volume: {
            up: ['settings.volumeUp', opaque(volume.upColor)],
            down: ['settings.volumeDown', opaque(volume.downColor)],
        },
        vpvr: {
            up: ['settings.profileUp', profile.up],
            down: ['settings.profileDown', profile.down],
            poc: ['settings.profilePoc', profile.poc],
            valueArea: ['settings.profileValueArea', profile.valueArea],
        },
    };
}
type Fields = Pick<IndicatorInstance, (typeof FIELDS)[number]>;
/** Đủ bốn khoá, `undefined` khi thiếu: dùng làm bản vá thì trường thiếu được xoá. */
const fieldsOf = (inst: Fields): IndicatorPatch =>
    Object.fromEntries(FIELDS.map((key) => [key, inst[key]]));
/** Ô giá trị mức: số thực trong miền kho đọc được. */
const LEVEL_INPUT: InputDeclaration = {
    name: 'level',
    type: { kind: 'number' },
    defaultValue: null,
    min: -1e12,
    max: 1e12,
    span: { start: 0, end: 0 },
};
export interface IndicatorSettingsProps {
    instance: IndicatorInstance;
    onPatch(patch: IndicatorPatch): void;
    onClose(): void;
    /**
     * Giá trị chỉ báo (không thì giá) đang đọc trên ô: mức đầu tiên thêm vào bắt đầu ở đó, trong
     * khoảng giá đang xem, thay vì 0 ép trục của chỉ báo vẽ trên khung giá.
     */
    latest?: number;
    /**
     * `IndicatorReading.output` của chỉ báo trên ô: thẻ kiểu liệt kê các đường nó vừa vẽ. Thiếu thì
     * theo lần chạy mẫu, không có những đường chỉ hiện với tham số hay dữ liệu khác.
     */
    output?: RealOutput;
    /** `sheet`: tấm ở đáy màn hình cho điện thoại; cùng nội dung, cùng hộp thoại. */
    variant: 'panel' | 'sheet';
    /** Chỗ đặt hộp trong ô (dạng `panel`). */
    style?: JSX.CSSProperties;
    /** Trả tiêu điểm khi hộp đóng; mặc định về phần tử có tiêu điểm lúc hộp dựng. */
    restoreFocus?(): void;
    t: TerminalT;
    locale: Locale;
}

export function IndicatorSettings(props: IndicatorSettingsProps): JSX.Element {
    const t = (...args: Parameters<TerminalT>) => props.t(...args);
    const ids = createUniqueId();
    const [tab, setTab] = createSignal<'inputs' | 'style'>('inputs');
    // Về mặc định dựng lại các ô: chữ bị từ chối còn trong ô số không ở lại khi giá trị không đổi.
    const [generation, setGeneration] = createSignal(1);
    // Bản chụp giá trị lúc mở cho nút Huỷ: store sửa đối tượng tại chỗ, không giữ tham chiếu. Chỉ
    // các trường của hộp: ẩn, khung, chiều cao đổi ở chỗ khác trong lúc hộp mở thì giữ nguyên.
    const opened = fieldsOf(JSON.parse(JSON.stringify(fieldsOf(props.instance))) as Fields);
    const inst = () => props.instance;
    const def = () => builtinById(inst().defId);
    // Theo `defId` để mỗi bản vá màu không dựng lại (và làm mất tiêu điểm) các ô màu.
    const defId = createMemo(() => inst().defId);
    const colours = createMemo(() => {
        const id = defId();
        return isColoured(id)
            ? Object.entries<[TerminalKey, string]>(coloursOf(theme())[id])
            : undefined;
    });
    // VPVR trên nến ngày: tuỳ chọn bỏ phiên ATO/ATC không có nghĩa, luôn tắt (ràng buộc chung).
    const inputs = () =>
        definitionInputs(inst().defId).filter(
            (input) => !(def()?.volumeProfile === true && input.name === 'excludeAuction'),
        );
    /** Tên đầy đủ kèm tên tắt; chỉ báo của người dùng chỉ có một tên. */
    const title = () => {
        const key = def()?.labelKey;
        return key === undefined ? indicatorName(inst(), props.locale, t) : t(key);
    };
    const short = () => def() && shortLabel(inst(), props.locale);
    /** `null` với chỉ báo dựng sẵn. */
    const user = () => {
        const id = inst().defId;
        return isUserDefId(id) ? userInfo(id) : null;
    };
    let el: HTMLDivElement | undefined;
    let held = false;
    /** Chưa có công thức để mà sửa: chỉ nói vì sao. */
    const status = createMemo(() => {
        // Đọc ở đây, trước khi các ô bị gỡ cùng tiêu điểm của chúng.
        held = el?.contains(document.activeElement) === true;
        const info = user();
        if (info?.state === 'loading') return t('indicator.user.loading');
        return info?.state === 'failed' ? failureText(info.reason, t, inst().defId) : null;
    });
    // Ô đang gõ nhường chỗ cho dòng trạng thái: tiêu điểm về hộp, kẻo Esc không đóng được nó.
    createEffect(
        on(
            status,
            () => {
                if (held && !el!.contains(document.activeElement)) el!.focus();
            },
            { defer: true },
        ),
    );
    // Prop đọc lại mỗi lần rê chuột dù kết quả vẫn thế: thẻ kiểu chỉ tính lại khi có kết quả mới.
    const output = createMemo(() => props.output);
    const et = editorT(props.locale);
    const sources = () => {
        const info = user();
        if (info?.state !== 'ready') return [];
        const { origin, basedOn } = info;
        return [
            ...(origin
                ? [`${et('library.by', { author: origin.author })} · ${origin.version}`]
                : []),
            ...(basedOn ? [et('editor.basedOn', { ...basedOn })] : []),
            ...(info.server ? [t('indicator.user.server')] : []),
        ];
    };
    const changed = () => FIELDS.some((key) => inst()[key] !== undefined);

    holdDialogFocus(() => el, props.restoreFocus);
    const onKey = (e: KeyboardEvent) => {
        if (e.key !== 'Escape' || e.defaultPrevented) return;
        e.preventDefault();
        e.stopPropagation();
        props.onClose();
    };

    /** Giá trị bằng mặc định của công thức thì bỏ khỏi `params`: chỉ lưu phần người dùng đổi. */
    const setParam = (input: InputDeclaration, value: ParameterValue) => {
        const kept = Object.entries({ ...inst().params, [input.name]: value }).filter(
            ([name, v]) => name !== input.name || v !== input.defaultValue,
        );
        props.onPatch({ params: kept.length > 0 ? Object.fromEntries(kept) : undefined });
    };

    const tabButton = (which: 'inputs' | 'style') => (
        <button
            type="button"
            role="tab"
            id={`${ids}-${which}-tab`}
            class="indicator-tab"
            aria-selected={tab() === which}
            aria-controls={`${ids}-panel`}
            tabIndex={tab() === which ? 0 : -1}
            onClick={() => setTab(which)}
            onKeyDown={(e) => {
                if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
                e.preventDefault();
                const other = which === 'inputs' ? 'style' : 'inputs';
                const next = document.getElementById(`${ids}-${other}-tab`);
                if (next === null) return;
                setTab(other);
                next.focus();
            }}
        >
            {t(which === 'inputs' ? 'settings.inputsTab' : 'settings.styleTab')}
        </button>
    );

    return (
        <div
            ref={(node) => (el = node)}
            class={`indicator-settings ${props.variant}`}
            role="dialog"
            aria-labelledby={`${ids}-title`}
            tabIndex={-1}
            style={props.variant === 'panel' ? props.style : undefined}
            onKeyDown={onKey}
            onContextMenu={(e) => e.preventDefault()}
        >
            <div class="props-head">
                <h2 id={`${ids}-title`} class="props-title">
                    <bdi>{title()}</bdi>
                    <Show when={short()}>
                        <span class="settings-short"> {short()}</span>
                    </Show>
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

            <For each={sources()}>{(line) => <p class="settings-origin">{line}</p>}</For>
            <Show
                when={status() === null}
                fallback={
                    <p class="settings-origin" role="status">
                        {status()}
                    </p>
                }
            >
                {form()}
            </Show>
        </div>
    );

    function form(): JSX.Element {
        return (
            <>
                <div class="indicator-tabs" role="tablist">
                    {tabButton('inputs')}
                    {tabButton('style')}
                </div>

                <div
                    class="settings-panel"
                    role="tabpanel"
                    id={`${ids}-panel`}
                    aria-labelledby={`${ids}-${tab()}-tab`}
                >
                    <Show when={generation()} keyed>
                        {(_generation) => (
                            <Show
                                when={tab() === 'inputs'}
                                fallback={
                                    // Khối lượng và VPVR do engine vẽ thẳng từ nến: chỉ có màu.
                                    <Show
                                        when={colours()}
                                        fallback={
                                            <StyleTab
                                                instance={inst()}
                                                onPatch={props.onPatch}
                                                latest={props.latest}
                                                output={output()}
                                                t={t}
                                                locale={props.locale}
                                            />
                                        }
                                    >
                                        {(entries) => (
                                            <For each={entries()}>
                                                {([key, [label, fallback]]) => {
                                                    return (
                                                        <div class="settings-part">
                                                            <p class="settings-section">
                                                                {t(label)}
                                                            </p>
                                                            <ColourField
                                                                value={
                                                                    inst().colors?.[key] ?? fallback
                                                                }
                                                                label={t(label)}
                                                                onColour={(color) =>
                                                                    props.onPatch({
                                                                        colors: {
                                                                            ...inst().colors,
                                                                            [key]: color,
                                                                        },
                                                                    })
                                                                }
                                                                t={t}
                                                            />
                                                        </div>
                                                    );
                                                }}
                                            </For>
                                        )}
                                    </Show>
                                }
                            >
                                <For each={inputs()}>
                                    {(input) => (
                                        <InputControl
                                            input={input}
                                            // Chữ của tác giả, không tra từ điển của chỉ báo dựng sẵn.
                                            label={user() ? (input.title ?? input.name) : undefined}
                                            value={effectiveParams(inst())[input.name] ?? ''}
                                            onValue={(value) => setParam(input, value)}
                                            t={t}
                                            locale={props.locale}
                                        />
                                    )}
                                </For>
                                <Show when={inputs().length === 0}>
                                    <p class="props-label">{t('settings.noInputs')}</p>
                                </Show>
                                <Show when={def()?.volumeProfile === true}>
                                    <p class="props-label">{t('indicators.vpvrNote')}</p>
                                </Show>
                            </Show>
                        )}
                    </Show>
                </div>

                <div class="settings-foot">
                    <button
                        type="button"
                        class="props-text-button"
                        disabled={!changed()}
                        onClick={() => {
                            props.onPatch({
                                params: undefined,
                                plots: undefined,
                                levels: undefined,
                                fills: undefined,
                                colors: undefined,
                            });
                            setGeneration((n) => n + 1);
                        }}
                    >
                        {t('settings.reset')}
                    </button>
                    <button
                        type="button"
                        class="props-text-button"
                        onClick={() => {
                            // Không sửa gì thì không ghi gì: kho chỉ được ghi khi người dùng đổi.
                            if (JSON.stringify(fieldsOf(inst())) !== JSON.stringify(opened))
                                props.onPatch(opened);
                            props.onClose();
                        }}
                    >
                        {t('settings.cancel')}
                    </button>
                    <button
                        type="button"
                        class="props-text-button primary"
                        onClick={() => props.onClose()}
                    >
                        {t('settings.done')}
                    </button>
                </div>
            </>
        );
    }
}

/** Đường, mức và vùng tô. Mỗi lần sửa ghi đúng phần nó chạm, theo khoá; mức thì cả danh sách. */
function StyleTab(props: {
    instance: IndicatorInstance;
    onPatch(patch: IndicatorPatch): void;
    latest: number | undefined;
    output: RealOutput;
    t: TerminalT;
    locale: Locale;
}): JSX.Element {
    const t = (...args: Parameters<TerminalT>) => props.t(...args);
    const inst = () => props.instance;
    // Mức mới: cạnh mức cuối nếu có, không thì ở giá trị mới nhất (bốn chữ số có nghĩa), rồi mức
    // đầu của công thức, để mức hiện ngay trong khoảng đang xem.
    const newLevel = () =>
        levels().at(-1)?.value ??
        (props.latest === undefined
            ? (defaultLevels(inst(), props.output)[0]?.value ?? 0)
            : Number(props.latest.toPrecision(4)));
    // Kiểu đang áp trên nến giả (hay lần chạy thật): màu của công thức khi người dùng chưa đổi.
    const sample = createMemo(() => (theme(), resolveSample(inst(), props.output)));
    const patchPlot = (key: string, patch: PlotStyle) =>
        props.onPatch({ plots: { ...inst().plots, [key]: { ...inst().plots?.[key], ...patch } } });
    const patchFill = (key: string, patch: FillStyle) =>
        props.onPatch({ fills: { ...inst().fills, [key]: { ...inst().fills?.[key], ...patch } } });
    // Danh sách người dùng khi đã có, không thì của công thức; sửa là ghi cả danh sách.
    const levels = () => inst().levels ?? defaultLevels(inst(), props.output);
    // Màu của các mức không sửa cũng phải ở dạng kho giữ được, kẻo chúng mất màu theo.
    const setLevels = (next: readonly LevelStyle[]) =>
        props.onPatch({
            levels: next.map((level) =>
                level.color === undefined ? level : { ...level, color: hexOf(level.color) },
            ),
        });
    const patchLevel = (i: number, patch: Partial<LevelStyle>) =>
        setLevels(levels().map((level, at) => (at === i ? { ...level, ...patch } : level)));
    const nameOf = (title: string, kind: 'level' | 'plot' | 'fill') =>
        partName(title, t, kind, inst().defId);
    const levelName = (level: LevelStyle, i: number) =>
        nameOf(levelTitle(inst(), i, props.output), 'level') ||
        formatNumber(level.value, props.locale);

    return (
        <>
            <Show when={sample().plots.length > 0}>
                <p class="settings-section">{t('settings.plots')}</p>
            </Show>
            <Index each={sample().plots}>
                {(plot) => (
                    <fieldset class="settings-part">
                        <legend>{nameOf(plot().title, 'plot')}</legend>
                        <label class="props-check">
                            <input
                                type="checkbox"
                                checked={!plot().hidden}
                                onChange={(e) =>
                                    patchPlot(plot().key, {
                                        hidden: e.currentTarget.checked ? undefined : true,
                                    })
                                }
                            />
                            {t('settings.showPart', { name: nameOf(plot().title, 'plot') })}
                        </label>
                        <ColourField
                            value={plot().color}
                            label={`${t('style.colour')} ${nameOf(plot().title, 'plot')}`}
                            onColour={(color) => patchPlot(plot().key, { color })}
                            t={t}
                        />
                        <div
                            class="props-row"
                            role="group"
                            aria-label={`${t('style.width')} ${nameOf(plot().title, 'plot')}`}
                        >
                            <For each={WIDTHS}>
                                {(width) => (
                                    <button
                                        type="button"
                                        class="props-choice"
                                        aria-label={String(width)}
                                        // Không ai đặt thì engine vẽ bề dày mặc định của nó.
                                        aria-pressed={
                                            width === (plot().width ?? DEFAULT_LINE_STYLE.lineWidth)
                                        }
                                        onClick={() => patchPlot(plot().key, { width })}
                                    >
                                        <span
                                            class="selection-rule"
                                            style={{ height: `${width}px` }}
                                        />
                                    </button>
                                )}
                            </For>
                        </div>
                    </fieldset>
                )}
            </Index>

            <p class="settings-section">{t('settings.levels')}</p>
            <Index each={levels()}>
                {(level, i) => (
                    <fieldset class="settings-part">
                        <legend>{levelName(level(), i)}</legend>
                        <InputControl
                            input={LEVEL_INPUT}
                            value={level().value}
                            label={t('settings.levelValue', { index: i + 1 })}
                            onValue={(value) => patchLevel(i, { value: value as number })}
                            t={t}
                            locale={props.locale}
                        />
                        <label class="props-check">
                            <input
                                type="checkbox"
                                checked={level().hidden !== true}
                                onChange={(e) =>
                                    patchLevel(i, {
                                        hidden: e.currentTarget.checked ? undefined : true,
                                    })
                                }
                            />
                            {t('settings.showPart', { name: levelName(level(), i) })}
                        </label>
                        <ColourField
                            value={level().color ?? LEVEL_COLOR}
                            label={`${t('style.colour')} ${levelName(level(), i)}`}
                            onColour={(color) => patchLevel(i, { color })}
                            t={t}
                        />
                        <div class="props-row">
                            <label class="props-field">
                                <span class="props-label">{t('style.lineStyle')}</span>
                                <select
                                    value={level().dash ?? 'solid'}
                                    onChange={(e) => {
                                        const dash = e.currentTarget.value;
                                        patchLevel(i, {
                                            dash:
                                                dash === 'dashed' || dash === 'dotted'
                                                    ? dash
                                                    : undefined,
                                        });
                                    }}
                                >
                                    <For each={DASHES}>
                                        {(dash) => (
                                            <option value={dash}>{t(`style.${dash}`)}</option>
                                        )}
                                    </For>
                                </select>
                            </label>
                            <button
                                type="button"
                                class="props-icon danger"
                                title={t('settings.removeLevel', {
                                    value: formatNumber(level().value, props.locale),
                                })}
                                aria-label={t('settings.removeLevel', {
                                    value: formatNumber(level().value, props.locale),
                                })}
                                onClick={() => setLevels(levels().filter((_, at) => at !== i))}
                            >
                                <Icon name="trash" />
                            </button>
                        </div>
                    </fieldset>
                )}
            </Index>
            <button
                type="button"
                class="props-text-button"
                disabled={levels().length >= MAX_LEVELS}
                onClick={() => setLevels([...levels(), { value: newLevel(), color: LEVEL_COLOR }])}
            >
                {t('settings.addLevel')}
            </button>

            <Show when={sample().fills.length > 0}>
                <p class="settings-section">{t('settings.fills')}</p>
            </Show>
            <Index each={sample().fills}>
                {(fill) => {
                    const percent = () => Math.round(fill().opacity * 100);
                    return (
                        <fieldset class="settings-part">
                            <legend>{nameOf(fill().title, 'fill')}</legend>
                            <ColourField
                                value={fill().color}
                                label={`${t('style.colour')} ${nameOf(fill().title, 'fill')}`}
                                onColour={(color) => patchFill(fill().key, { color })}
                                t={t}
                            />
                            <label class="props-field">
                                <span class="props-label">
                                    {t('style.opacity')} {percent()}%
                                </span>
                                <input
                                    type="range"
                                    min={0}
                                    max={100}
                                    step={1}
                                    value={percent()}
                                    aria-label={`${t('style.opacity')} ${nameOf(fill().title, 'fill')}`}
                                    aria-valuetext={`${percent()}%`}
                                    onChange={(e) =>
                                        patchFill(fill().key, {
                                            opacity: Number(e.currentTarget.value) / 100,
                                        })
                                    }
                                />
                            </label>
                        </fieldset>
                    );
                }}
            </Index>
        </>
    );
}
