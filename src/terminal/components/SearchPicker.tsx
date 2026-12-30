/**
 * Ô tìm có danh sách chọn bằng bàn phím. Dựa trên broker_intelligence `components/SearchPicker.tsx`
 * (`750b1eb`); đã sửa: viết lại bằng Solid, bỏ `filter`, cột phụ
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
    /** Esc. Trả `false` thì danh sách vẫn mở (bảng nằm cố định, không có gì để đóng). */
    onClose(): void | false;
    label: string;
    /** Mặc định `true`; `false` cho bảng ở thanh bên: mở trang không lấy tiêu điểm (bàn phím ảo). */
    autoFocus?: boolean;
    placeholder: string;
    /** Chữ khi danh sách trống; người gọi chọn theo ngữ cảnh (chưa gõ, không khớp, lỗi). */
    emptyText: string;
    renderItem?(item: T): JSX.Element;
    /** Nút phụ của dòng (sao ưa thích); nằm ngoài `role="option"`, không nhận Tab. */
    renderAction?(item: T): JSX.Element;
    /** Dòng chỉ để đọc: không chọn được, và trình đọc màn hình nói thế. */
    disabled?(item: T): boolean;
    /** Việc phụ của dòng đang chọn, gọi bằng Shift+Enter (thường là việc của `renderAction`). */
    onAction?(item: T): void;
    /** Việc phụ là xoá dòng: Delete cũng gọi `onAction`, khi phím không xoá chữ nào trong ô tìm. */
    deleteKey?: boolean;
    onQuery?(q: string): void;
    /** Dòng đã đi tới bằng mũi tên vẫn sáng khi danh sách dựng lại (theo `id`). */
    keepHighlight?: boolean;
    /** Chữ có sẵn trong ô lúc mở (gõ để tìm). */
    initialQuery?: string;
}

export function SearchPicker<T extends { id: string; label: string }>(
    props: SearchPickerProps<T>,
): JSX.Element {
    const [query, setQuery] = createSignal(props.initialQuery ?? '');
    const [highlighted, setHighlighted] = createSignal(0);
    // Esc thu danh sách lại; gõ tiếp thì mở ra.
    const [open, setOpen] = createSignal(true);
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
    const expanded = () => open() && matches().length > 0;
    // Danh sách mới (kết quả tìm về) thì vạch sáng về dòng đầu, kẻo Enter chọn một dòng khuất.
    let picked: string | undefined;
    createEffect(() => {
        setHighlighted(
            Math.max(
                matches().findIndex((item) => item.id === picked),
                0,
            ),
        );
    });
    const optionId = (index: number) => `${listId}-${index}`;
    createEffect(() => {
        document.getElementById(optionId(highlighted()))?.scrollIntoView?.({ block: 'nearest' });
    });

    onMount(() => {
        if (props.autoFocus !== false) input?.focus();
    });
    onCleanup(() => {
        const active = document.activeElement;
        if (active === null || active === document.body || root?.contains(active) === true)
            opener?.focus();
    });

    const choose = (index: number) => {
        const item = matches()[index];
        if (item !== undefined && !props.disabled?.(item)) props.onChoose(item);
    };

    const onKeyDown = (event: KeyboardEvent) => {
        // An input method's Enter finishes its word (Vietnamese Telex), not the search.
        if (event.isComposing || event.keyCode === 229) return;
        const n = matches().length;
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            if (n === 0) return;
            const step = event.key === 'ArrowDown' ? 1 : -1;
            const at = setHighlighted((current) => (current + step + n) % n);
            if (props.keepHighlight) picked = matches()[at]?.id;
        } else if (event.key === 'Enter') {
            event.preventDefault();
            if (!expanded()) return; // Danh sách đã thu: không chọn dòng người đọc không thấy.
            const item = matches()[highlighted()];
            // Giữ phím thì việc phụ chạy một lần: sau mỗi lần xoá, vạch sáng về dòng đầu, và phím
            // lặp sẽ xoá tiếp từng dòng.
            if (event.shiftKey && props.onAction) {
                if (item !== undefined && !event.repeat) props.onAction(item);
            } else choose(highlighted());
        } else if (event.key === 'Delete' && props.deleteKey && props.onAction) {
            // Con trỏ ở cuối ô, không bôi đen: Delete vốn không làm gì, nên là của dòng đang sáng.
            // Phím lặp (giữ Delete để xoá chữ) không bao giờ xoá dòng.
            const box = event.currentTarget as HTMLInputElement;
            const end = box.value.length;
            if (event.repeat || box.selectionStart !== end || box.selectionEnd !== end) return;
            if (!expanded()) return;
            const item = matches()[highlighted()];
            if (item === undefined) return;
            event.preventDefault();
            props.onAction(item);
        } else if (event.key === 'Escape') {
            // Esc đóng ô tìm thôi, không tới ngăn kéo hay menu đang chứa nó.
            event.preventDefault();
            event.stopPropagation();
            if (props.onClose() !== false) setOpen(false);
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
                aria-expanded={expanded()}
                aria-autocomplete="list"
                aria-controls={listId}
                aria-activedescendant={
                    expanded() && matches()[highlighted()] !== undefined
                        ? optionId(highlighted())
                        : undefined
                }
                aria-keyshortcuts={
                    props.onAction
                        ? props.deleteKey
                            ? 'Shift+Enter Delete'
                            : 'Shift+Enter'
                        : undefined
                }
                placeholder={props.placeholder}
                value={query()}
                onInput={(event) => {
                    picked = undefined;
                    setQuery(event.currentTarget.value);
                    setHighlighted(0);
                    setOpen(true);
                    props.onQuery?.(event.currentTarget.value);
                }}
                onKeyDown={onKeyDown}
            />
            <Show when={matches().length === 0 && props.emptyText !== ''}>
                <p class="search-empty">{props.emptyText}</p>
            </Show>
            {/* Luôn có trong cây để `aria-controls` trỏ tới; thu lại thì ẩn. */}
            <ul
                class="search-options"
                id={listId}
                role="listbox"
                aria-label={props.label}
                hidden={!expanded()}
            >
                <For each={matches()}>
                    {(item, index) => (
                        <li
                            class="search-option"
                            classList={{ active: index() === highlighted() }}
                            role="presentation"
                        >
                            {/* Nhấn chuột không lấy tiêu điểm của ô nhập: phím vẫn đi tiếp được. */}
                            <div
                                id={optionId(index())}
                                class="search-choice"
                                role="option"
                                aria-selected={index() === highlighted()}
                                aria-disabled={props.disabled?.(item) || undefined}
                                onMouseDown={(event) => event.preventDefault()}
                                onClick={() => choose(index())}
                            >
                                {props.renderItem?.(item) ?? (
                                    <span class="search-label">{item.label}</span>
                                )}
                            </div>
                            {props.renderAction?.(item)}
                        </li>
                    )}
                </For>
            </ul>
        </div>
    );
}
