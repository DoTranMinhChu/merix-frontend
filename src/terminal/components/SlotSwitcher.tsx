/**
 * Nút chuyển biểu đồ trên thanh trên của điện thoại: điện thoại chỉ gắn một engine (ô đang chọn),
 * nên lưới nhiều ô thành "Biểu đồ 1/8" và một danh sách các ô kèm mã để chuyển.
 */
import { For, type JSX } from 'solid-js';
import type { TerminalT } from '../i18n';
import { MenuButton } from './MenuButton';

export function SlotSwitcher(props: {
    active: number;
    count: number;
    /** Mã của từng ô, theo chỉ số ô. */
    symbols: readonly string[];
    onSelect(i: number): void;
    t: TerminalT;
}): JSX.Element {
    const name = (i: number) => props.t('phone.slot', { n: i + 1, count: props.count });
    return (
        <MenuButton
            class="tb-button slot-switcher"
            label={`${props.t('phone.slots')}: ${name(props.active)}`}
            align="right"
            menu={(close) => (
                <For each={Array.from({ length: props.count }, (_, i) => i)}>
                    {(i) => (
                        <button
                            type="button"
                            role="menuitemradio"
                            class="flyout-item"
                            classList={{ active: i === props.active }}
                            aria-checked={i === props.active}
                            onClick={() => {
                                props.onSelect(i);
                                close();
                            }}
                        >
                            {name(i)}
                            <span class="slot-symbol">{props.symbols[i]}</span>
                        </button>
                    )}
                </For>
            )}
        >
            {name(props.active)}
        </MenuButton>
    );
}
