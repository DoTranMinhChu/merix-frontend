/**
 * Ô số dùng chung cho tham số chỉ báo, kiểu biểu đồ và mức Fibonacci: ô chữ (vì sao: `numberText.ts`),
 * và câu báo ngay sau ô.
 *
 * Ghi khi đổi xong (rời ô, Enter) hay bấm mũi tên, không theo từng phím: "5" trên đường tới "50" sẽ
 * làm biểu đồ tính lại với 5 trước. Giá trị bị từ chối thì biểu đồ giữ số đúng gần nhất.
 */
import { createEffect, createSignal, createUniqueId, on, Show, type JSX } from 'solid-js';
import type { ParameterValue } from '@merix/formula';
import type { Locale } from '@core/i18n';
import type { TerminalT } from '../i18n';
import { parseNumber } from '../i18n/numbers';
import { checkNumber, type NumberBounds } from './checkNumber';
import { keypad, stepKey, writeNumber } from './numberText';

export function NumberInput(props: {
    /** Của ô, khi đã có `<label for>`; không thì đưa `label`. */
    id?: string;
    label?: string;
    class?: string;
    disabled?: boolean;
    value: ParameterValue;
    bounds: NumberBounds & { readonly step?: number };
    /** Số không bao giờ tới hàng nghìn (tỉ lệ): "1.618" và "1,618" là một, ở ngôn ngữ nào cũng vậy. */
    small?: boolean;
    /** Câu báo khi nơi gọi không nhận số này, dù nó nằm trong `bounds`. */
    refuse?(value: number): string | null;
    t: TerminalT;
    locale: Locale;
    onValue(value: number): void;
}): JSX.Element {
    const errorId = createUniqueId();
    const [error, setError] = createSignal<string | null>(null);
    // Giá trị đổi từ ngoài (về mặc định, huỷ, đổi cách tính): lời báo lỗi cũ không còn đúng.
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

    const read = (text: string) =>
        props.small ? parseNumber(text.replace(',', '.'), 'en') : parseNumber(text, props.locale);

    function commit(field: HTMLInputElement, value: number | null) {
        const checked = checkNumber(String(value ?? ''), props.bounds, props.t, props.locale);
        if (typeof checked === 'string') {
            setError(checked);
            return;
        }
        // Hiện số đã hiểu: "1.125" ở tiếng Việt là một nghìn một trăm hai mươi lăm.
        field.value = writeNumber(checked, props.locale);
        const changed = checked !== props.value;
        const refused = (changed && props.refuse?.(checked)) || null;
        setError(refused);
        if (changed && !refused) props.onValue(checked);
    }

    return (
        <>
            <input
                id={props.id}
                class={props.class}
                type="text"
                role="spinbutton"
                autocomplete="off"
                inputMode={keypad(props.bounds, props.bounds.whole === true)}
                aria-label={props.label}
                aria-valuemin={props.bounds.min}
                aria-valuemax={props.bounds.max}
                aria-valuenow={number()}
                value={shown()}
                disabled={props.disabled}
                aria-invalid={error() !== null}
                aria-describedby={error() === null ? undefined : errorId}
                onChange={(e) => commit(e.currentTarget, read(e.currentTarget.value))}
                onKeyDown={(e) => {
                    const { step = props.bounds.whole ? 1 : undefined, ...limits } = props.bounds;
                    const now = number() ?? 0;
                    const next = stepKey(e, now, { ...limits, step }, props.locale, read);
                    if (next !== null) commit(e.currentTarget, next);
                }}
            />
            <Show when={error()}>
                {(message) => (
                    <span id={errorId} class="field-error" role="alert">
                        {message()}
                    </span>
                )}
            </Show>
        </>
    );
}
