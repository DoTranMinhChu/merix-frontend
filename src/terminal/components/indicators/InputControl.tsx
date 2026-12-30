/**
 * Một ô cho một `input` của công thức. Dựa trên broker_intelligence `indicators/input-control.tsx`
 * (`750b1eb`); đã sửa: Solid, nhãn là `indicator.input.<tên>`, không thì tên (chỉ báo của người
 * dùng thì người gọi đưa `label`), nguồn chỉ là năm trường nến, ô số là `NumberInput`.
 */
import { createMemo, createUniqueId, For, Show, type JSX } from 'solid-js';
import { controlBounds, type InputDeclaration, type ParameterValue } from '@merix/formula';
import type { Locale } from '@core/i18n';
import { vi, type TerminalKey, type TerminalT } from '../../i18n';
import { MAX_PARAM_TEXT } from '../../indicators/instance';
import { NumberInput } from '../NumberInput';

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
                            class="sel"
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
    return (
        <div class="props-field">
            <label class="props-label" for={props.id}>
                <bdi>{props.label}</bdi>
            </label>
            <NumberInput
                id={props.id}
                value={props.value}
                bounds={{
                    ...controlBounds(props.input),
                    whole: props.input.type.kind === 'int',
                }}
                t={props.t}
                locale={props.locale}
                onValue={(value) => props.onValue(value)}
            />
        </div>
    );
}
