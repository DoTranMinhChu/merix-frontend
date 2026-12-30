/** Ô cho từng `input` mà công thức khai báo; giá trị lưu theo nháp. */
import { For, Show, type JSX } from 'solid-js';
import type { InputDeclaration, ParameterValue } from '@merix/formula';
import type { Locale } from '@core/i18n';
import type { Params } from '../../formula/protocol';
import type { TerminalT } from '../../i18n';
import { InputControl } from '../indicators/InputControl';

export function ParameterPanel(props: {
    inputs: readonly InputDeclaration[];
    /** Giá trị đang chạy, đã thay mặc định cho giá trị không còn hợp. */
    values: Params;
    onChange(name: string, value: ParameterValue): void;
    t: TerminalT;
    locale: Locale;
}): JSX.Element {
    return (
        <Show
            when={props.inputs.length > 0}
            fallback={<p class="editor-note">{props.t('settings.noInputs')}</p>}
        >
            <div class="editor-params">
                <For each={props.inputs}>
                    {(input) => (
                        <InputControl
                            input={input}
                            label={input.title ?? input.name}
                            value={props.values[input.name] ?? ''}
                            onValue={(value) => props.onChange(input.name, value)}
                            t={props.t}
                            locale={props.locale}
                        />
                    )}
                </For>
            </div>
        </Show>
    );
}
