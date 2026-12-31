import { For, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import { terminalT } from '../i18n';
import { LAYOUTS, SLOTS_PER_LAYOUT, type LayoutId } from '../workspace/storage';

export function LayoutPicker(props: {
    layout: LayoutId;
    locale: Locale;
    onPick(layout: LayoutId): void;
}): JSX.Element {
    const tt = terminalT(props.locale);
    return (
        <div class="layout-options">
            <For each={LAYOUTS}>
                {(id) => (
                    <button
                        type="button"
                        role="menuitemradio"
                        class="layout-option"
                        classList={{ active: id === props.layout }}
                        aria-checked={id === props.layout}
                        aria-label={tt(`layout.${id}`)}
                        title={tt(`layout.${id}`)}
                        onClick={() => props.onPick(id)}
                    >
                        <span class={`layout-glyph layout-glyph-${id}`} aria-hidden="true">
                            <For each={Array.from({ length: SLOTS_PER_LAYOUT[id] })}>
                                {() => <span />}
                            </For>
                        </span>
                    </button>
                )}
            </For>
        </div>
    );
}
