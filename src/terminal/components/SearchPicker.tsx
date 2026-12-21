/**
 * Ô tìm có danh sách chọn bằng bàn phím. Dựa trên broker_intelligence `components/SearchPicker.tsx`
 * (`750b1eb`); đã sửa: viết lại bằng Solid, bỏ `initialQuery`, `filter`, `autoFocus`, cột phụ
 * (`detail`, `meta`, `keys`, `mark`) thay bằng `renderItem`. Có `onQuery` thì người gọi tự lọc
 * (tìm ở máy chủ) và danh sách hiện nguyên như được đưa; không có thì lọc theo `label`.
 *
 * Searching a list without reaching for the mouse: one component for every picker, so the keys do
 * the same thing in each.
 */
import {
    createEffect,
    createMemo,
    createSignal,
    createUniqueId,
    For,
    onCleanup,
    onMount,
    Show,
    type JSX,
} from 'solid-js';

export interface SearchPickerProps<T extends { id: string; label: string }> {
    items: readonly T[];
    onChoose(item: T): void;
    onClose(): void;
    label: string;
    placeholder: string;
    /** Chữ khi danh sách trống; người gọi chọn theo ngữ cảnh (chưa gõ, không khớp, lỗi). */
    emptyText: string;
    renderItem?(item: T): JSX.Element;
    renderAction?(item: T): JSX.Element;
    onQuery?(q: string): void;
}

export function SearchPicker<T extends { id: string; label: string }>(
    props: SearchPickerProps<T>,
): JSX.Element {
    const [query, setQuery] = createSignal('');
    const [highlighted, setHighlighted] = createSignal(0);
    const listId = createUniqueId();
    let input: HTMLInputElement | undefined;
    let root: HTMLDivElement | undefined;
    // Nút đã mở ô tìm: đóng thì tiêu điểm về lại đó.
    const opener = document.activeElement as HTMLElement | null;

    const matches = createMemo(() => {
        if (props.onQuery) return props.items;
        const needle = query().trim().toLowerCase();
        return needle === ''
            ? props.items
            : props.items.filter((item) => item.label.toLowerCase().includes(needle));
    });
    // Danh sách mới (kết quả tìm về) thì vạch sáng về dòng đầu, kẻo Enter chọn một dòng khuất.
    createEffect(() => {
        matches();
        setHighlighted(0);
    });
    const optionId = (index: number) => `${listId}-${index}`;
    createEffect(() => {
        document.getElementById(optionId(highlighted()))?.scrollIntoView?.({ block: 'nearest' });
    });

    onMount(() => input?.focus());
    onCleanup(() => {
        const active = document.activeElement;
        if (active === null || active === document.body || root?.contains(active) === true)
            opener?.focus();
    });

    const choose = (index: number) => {
        const item = matches()[index];
        if (item !== undefined) props.onChoose(item);
    };

    const onKeyDown = (event: KeyboardEvent) => {
        // An input method's Enter finishes its word (Vietnamese Telex), not the search.
        if (event.isComposing || event.keyCode === 229) return;
        const n = matches().length;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (n === 0) return;
            const step = event.key === 'ArrowDown' ? 1 : -1;
            setHighlighted((current) => (current + step + n) % n);
        } else if (event.key === 'Enter') {
            event.preventDefault();
            choose(highlighted());
        } else if (event.key === 'Escape') {
            // Esc đóng ô tìm thôi, không tới ngăn kéo hay menu đang chứa nó.
            event.preventDefault();
            event.stopPropagation();
            props.onClose();
        }
    };

    return (
        <div ref={(el) => (root = el)} class="search-picker" role="group" aria-label={props.label}>
            <input
                ref={(el) => (input = el)}
                type="search"
                class="search-input"
                role="combobox"
                aria-label={props.label}
                aria-expanded="true"
                aria-autocomplete="list"
                aria-controls={listId}
                aria-activedescendant={
                    matches()[highlighted()] === undefined ? undefined : optionId(highlighted())
                }
                placeholder={props.placeholder}
                value={query()}
                onInput={(event) => {
                    setQuery(event.currentTarget.value);
                    setHighlighted(0);
                    props.onQuery?.(event.currentTarget.value);
                }}
                onKeyDown={onKeyDown}
            />
            <Show
                when={matches().length > 0}
                fallback={
                    <Show when={props.emptyText !== ''}>
                        <p class="search-empty">{props.emptyText}</p>
                    </Show>
                }
            >
                <ul class="search-options" id={listId} role="listbox" aria-label={props.label}>
                    <For each={matches()}>
                        {(item, index) => (
                            <li
                                id={optionId(index())}
                                class="search-option"
                                classList={{ active: index() === highlighted() }}
                                role="option"
                                aria-selected={index() === highlighted()}
                            >
                                <button type="button" tabIndex={-1} onClick={() => choose(index())}>
                                    {props.renderItem?.(item) ?? (
                                        <span class="search-label">{item.label}</span>
                                    )}
                                </button>
                                {props.renderAction?.(item)}
                            </li>
                        )}
                    </For>
                </ul>
            </Show>
        </div>
    );
}
