/**
 * Một ô cho một `input` của công thức. Dựa trên broker_intelligence `indicators/input-control.tsx`
 * (`750b1eb`); đã sửa: Solid, nhãn là `indicator.input.<tên>`, không thì tên (chỉ báo của người
 * dùng thì người gọi đưa `label`), nguồn chỉ là năm trường nến, ô số có thêm phím mũi tên
 * (`numberText.ts`).
 *
 * A number is committed on change (blur or Enter), not per keystroke: "5" on
 * the way to "50" would recompute the chart at length 5 first. A refused value
 * keeps the chart on the last good one and says why under the field.
 */
import {
    createEffect,
    createMemo,
    createSignal,
    createUniqueId,
    For,
    on,
    Show,
    type JSX,
} from 'solid-js';
import { controlBounds, type InputDeclaration, type ParameterValue } from '@merix/formula';
import type { Locale } from '@core/i18n';
import { vi, type TerminalKey, type TerminalT } from '../../i18n';
import { parseNumber } from '../../i18n/numbers';
import { MAX_PARAM_TEXT } from '../../indicators/instance';
import { checkNumber } from '../checkNumber';
import { keypad, stepKey, writeNumber } from '../numberText';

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
    /** Nhãn thay cho tên của input (giá trị một mức, chữ của tác giả). */
    label?: string | undefined;
}

export function InputControl(props: InputControlProps): JSX.Element {
    const id = createUniqueId();
    const label = () => {
        if (props.label !== undefined) return props.label;
        const key = `indicator.input.${props.input.name}`;
        return key in vi ? props.t(key as TerminalKey) : props.input.name;
    };
    const kind = () => props.input.type.kind;
    // Prop báo đổi mà giá trị vẫn thế (chỉ báo khác vừa tải xong, rê chuột trên biểu đồ) thì không
    // ghi lại vào ô: chữ đang gõ dở còn nguyên.
    const current = createMemo(() => props.value);
    return (
        <Show
            when={kind() === 'bool'}
            fallback={
                <Show
                    when={kind() === 'series'}
                    fallback={
                        <Show
                            when={kind() === 'string'}
                            fallback={
                                <Show when={kind() === 'int' || kind() === 'number'}>
                                    <NumberField
                                        {...props}
                                        value={current()}
                                        id={id}
                                        label={label()}
                                    />
                                </Show>
                            }
                        >
                            <div class="props-field">
                                <label class="props-label" for={id}>
                                    <bdi>{label()}</bdi>
                                </label>
                                <input
                                    id={id}
                                    type="text"
                                    maxLength={MAX_PARAM_TEXT}
                                    value={String(current())}
                                    onChange={(e) => props.onValue(e.currentTarget.value)}
                                />
                            </div>
                        </Show>
                    }
                >
                    <div class="props-field">
                        <label class="props-label" for={id}>
                            <bdi>{label()}</bdi>
                        </label>
                        <select
                            id={id}
                            value={String(current())}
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
                    checked={current() === true}
                    onChange={(e) => props.onValue(e.currentTarget.checked)}
                />
                <bdi>{label()}</bdi>
            </label>
        </Show>
    );
}

function NumberField(props: InputControlProps & { id: string; label: string }): JSX.Element {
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

    const number = () => (typeof props.value === 'number' ? props.value : undefined);
    const shown = () => {
        const value = number();
        return value === undefined ? String(props.value) : writeNumber(value, props.locale);
    };

    function commit(field: HTMLInputElement, value: number | null) {
        const checked = checkNumber(
            String(value ?? ''),
            { ...bounds(), whole: whole() },
            props.t,
            props.locale,
        );
        setError(typeof checked === 'string' ? checked : null);
        if (typeof checked === 'string') return;
        // Hiện số đã hiểu: "1.125" ở tiếng Việt là một nghìn một trăm hai mươi lăm.
        field.value = writeNumber(checked, props.locale);
        if (checked !== props.value) props.onValue(checked);
    }

    return (
        <div class="props-field">
            <label class="props-label" for={props.id}>
                <bdi>{props.label}</bdi>
            </label>
            <input
                id={props.id}
                type="text"
                role="spinbutton"
                autocomplete="off"
                inputMode={keypad(bounds(), whole())}
                aria-valuemin={bounds().min}
                aria-valuemax={bounds().max}
                aria-valuenow={number()}
                value={shown()}
                aria-invalid={error() !== null}
                aria-describedby={error() === null ? undefined : `${props.id}-error`}
                onChange={(e) =>
                    commit(e.currentTarget, parseNumber(e.currentTarget.value, props.locale))
                }
                onKeyDown={(e) => {
                    const next = stepKey(
                        e,
                        number() ?? 0,
                        { ...bounds(), step: bounds().step ?? (whole() ? 1 : undefined) },
                        props.locale,
                    );
                    if (next !== null) commit(e.currentTarget, next);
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
