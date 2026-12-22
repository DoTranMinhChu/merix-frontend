/**
 * Một ô cho một `input` của công thức. Dựa trên broker_intelligence `indicators/input-control.tsx`
 * (`750b1eb`); đã sửa: Solid, chỉ chỉ báo dựng sẵn (nhãn là `indicator.input.<tên>`, không thì
 * tên), nguồn chỉ là năm trường nến, ô số là `type="number"` có `min`/`max`/`step` theo
 * `controlBounds` thay ô chữ tự đọc dấu thập phân.
 *
 * A number is committed on change (blur or Enter), not per keystroke: "5" on
 * the way to "50" would recompute the chart at length 5 first. A refused value
 * keeps the chart on the last good one and says why under the field.
 */
import { createEffect, createSignal, createUniqueId, For, on, Show, type JSX } from 'solid-js';
import { controlBounds, type InputDeclaration, type ParameterValue } from '@merix/formula';
import type { Locale } from '@core/i18n';
import { vi, type TerminalKey, type TerminalT } from '../../i18n';
import { formatNumber } from '../../i18n/numbers';

/** What a `source` input may be set to. Volume is a series like any other. */
const FIELDS = {
    open: 'settings.fieldOpen',
    high: 'settings.fieldHigh',
    low: 'settings.fieldLow',
    close: 'settings.fieldClose',
    volume: 'settings.fieldVolume',
} as const satisfies Record<string, TerminalKey>;

export interface InputControlProps {
    input: InputDeclaration;
    value: ParameterValue;
    onValue(v: ParameterValue): void;
    t: TerminalT;
    locale: Locale;
    /** Nhãn thay cho tên của input (giá trị một mức). */
    label?: string;
}

export function InputControl(props: InputControlProps): JSX.Element {
    const id = createUniqueId();
    const label = () => {
        if (props.label !== undefined) return props.label;
        const key = `indicator.input.${props.input.name}`;
        return key in vi ? props.t(key as TerminalKey) : props.input.name;
    };
    const kind = () => props.input.type.kind;
    return (
        <Show
            when={kind() === 'bool'}
            fallback={
                <Show
                    when={kind() === 'series'}
                    fallback={
                        <Show when={kind() === 'int' || kind() === 'number'}>
                            <NumberField {...props} id={id} label={label()} />
                        </Show>
                    }
                >
                    <div class="props-field">
                        <label class="props-label" for={id}>
                            {label()}
                        </label>
                        <select
                            id={id}
                            value={String(props.value)}
                            onChange={(e) => props.onValue(e.currentTarget.value)}
                        >
                            <For each={Object.entries(FIELDS)}>
                                {([field, key]) => <option value={field}>{props.t(key)}</option>}
                            </For>
                        </select>
                    </div>
                </Show>
            }
        >
            <label class="props-check">
                <input
                    type="checkbox"
                    checked={props.value === true}
                    onChange={(e) => props.onValue(e.currentTarget.checked)}
                />
                {label()}
            </label>
        </Show>
    );
}

function NumberField(props: InputControlProps & { id: string; label: string }): JSX.Element {
    const t = (...args: Parameters<TerminalT>) => props.t(...args);
    const [error, setError] = createSignal<string | null>(null);
    const whole = () => props.input.type.kind === 'int';
    const bounds = () => controlBounds(props.input);
    // Giá trị đổi từ ngoài (về mặc định, huỷ): lời báo lỗi cũ không còn đúng.
    createEffect(
        on(
            () => props.value,
            () => setError(null),
            { defer: true },
        ),
    );

    const check = (text: string): number | string => {
        const value = Number(text);
        const { min, max } = bounds();
        if (text === '' || !Number.isFinite(value)) return t('input.errorNumber');
        if (whole() && !Number.isInteger(value)) return t('input.errorInteger');
        if (min !== undefined && value < min)
            return t('input.errorMin', { min: formatNumber(min, props.locale) });
        if (max !== undefined && value > max)
            return t('input.errorMax', { max: formatNumber(max, props.locale) });
        return value;
    };

    return (
        <div class="props-field">
            <label class="props-label" for={props.id}>
                {props.label}
            </label>
            <input
                id={props.id}
                type="number"
                inputMode={whole() ? 'numeric' : 'decimal'}
                min={bounds().min}
                max={bounds().max}
                step={bounds().step ?? (whole() ? 1 : 'any')}
                value={String(props.value)}
                aria-invalid={error() !== null}
                aria-describedby={error() === null ? undefined : `${props.id}-error`}
                onChange={(e) => {
                    const checked = check(e.currentTarget.value.trim());
                    setError(typeof checked === 'string' ? checked : null);
                    if (typeof checked === 'number' && checked !== props.value)
                        props.onValue(checked);
                }}
            />
            <Show when={error()}>
                {(message) => (
                    <span id={`${props.id}-error`} class="field-error" role="alert">
                        {message()}
                    </span>
                )}
            </Show>
        </div>
    );
}
