/**
 * Ô gõ công thức: `<textarea>` chữ trong suốt nằm trên bản tô màu. Dựa trên broker_intelligence
 * `ide/IndicatorEditor.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid, không xuống dòng tự động nên số
 * dòng luôn khớp, gạch dưới lỗi, chữ ký hàm, Ctrl+Space, Tab, và mọi lần sửa bằng máy đều hoàn tác
 * được.
 *
 * Phím nghe bằng `on:keydown` (gắn thẳng vào ô): `EditorPanel` chặn phím nổi lên `document`, nơi Solid
 * nghe hộ `onKeyDown`.
 */
import {
    createEffect,
    createMemo,
    createSignal,
    createUniqueId,
    For,
    Index,
    onCleanup,
    Show,
    type JSX,
} from 'solid-js';
import { Portal } from 'solid-js/web';
import { completionsAt, type CompletionResult, type KnownNames } from '../../editor/completion';
import { highlight } from '../../editor/highlight';
import { signatureAt } from '../../editor/signature';
import type { EditorT } from '../../i18n/editor';

export interface Range {
    readonly start: number;
    readonly end: number;
}

/** Việc mà phần khác của trình soạn làm trên ô. */
export interface CodeApi {
    focus(): void;
    caret(): number;
    /** Về đầu công thức mà không lấy tiêu điểm. */
    home(): void;
    /** Chọn đoạn này, lấy tiêu điểm và cuộn tới nó. */
    select(start: number, end: number): void;
    /** Cuộn tới chỗ này mà không lấy tiêu điểm. */
    reveal(at: number): void;
    /** Như người dùng gõ đè lên đoạn: Ctrl+Z trả lại được. */
    replace(start: number, end: number, text: string): void;
}

export interface CodeInputProps {
    source: string;
    onInput(source: string): void;
    known: KnownNames | null;
    /** Chỗ sai trong đúng `source` này. */
    errors: readonly Range[];
    errorLines: ReadonlySet<number>;
    matches: readonly Range[];
    /** Thứ tự của kết quả tìm đang đứng. */
    match: number;
    /** Dòng đang dừng khi chạy từng bước, đếm từ 1. */
    debugLine: number | null;
    t: EditorT;
    api(api: CodeApi): void;
}

/** Bằng `line-height` của `.code-text` trong `editor.css`. */
const LINE_HEIGHT = 20;
const NONE: CompletionResult = { items: [], from: 0, to: 0 };
const TAB = '    ';

export function CodeInput(props: CodeInputProps): JSX.Element {
    const id = createUniqueId();
    let el!: HTMLTextAreaElement;
    let scroller!: HTMLDivElement;

    const [found, setFound] = createSignal<CompletionResult>(NONE);
    const [active, setActive] = createSignal(0);
    const [caret, setCaret] = createSignal(0);
    /** Vừa nhấn Esc: Tab kế tiếp rời ô. */
    let leaving = false;

    const spans = createMemo(() => highlight(props.source));
    const lines = createMemo(() => props.source.split('\n').length);
    const signature = createMemo(() => signatureAt(props.source, caret()));
    const isOpen = () => found().items.length > 0;
    const close = () => setFound(NONE);

    const offer = () => {
        const next = completionsAt(el.value, el.selectionStart, props.known);
        // Đã gõ đủ tên: danh sách ở lại thì Enter chọn lại chính nó thay vì xuống dòng.
        const whole = next.items[0]?.name === el.value.slice(next.from, el.selectionStart);
        setFound(whole ? NONE : next);
        setActive(0);
    };

    const replace = (start: number, end: number, text: string) => {
        const old = el.value.slice(start, end);
        // Chỉ đưa phần thật sự đổi: thay cả đoạn nhiều dòng rồi Ctrl+Z, Ctrl+Y thì Chromium có lúc làm
        // mất dòng đầu (đo ở Edge 12/2026: hỏng 52 trên 82 lần, thay phần đổi thì không lần nào).
        let head = 0;
        while (head < old.length && head < text.length && old[head] === text[head]) head += 1;
        let tail = 0;
        const most = Math.min(old.length, text.length) - head;
        while (tail < most && old.at(-1 - tail) === text.at(-1 - tail)) tail += 1;
        // Không cắt giữa hai nửa của một emoji.
        if (/[\uD800-\uDBFF]/.test(old[head - 1] ?? '')) head -= 1;
        if (tail > 0 && /[\uDC00-\uDFFF]/.test(old.at(-tail)!)) tail -= 1;
        const [from, to] = [start + head, end - tail];
        const changed = text.slice(head, text.length - tail);

        el.focus();
        el.setSelectionRange(from, to);
        // `setRangeText` xoá lịch sử hoàn tác của trình duyệt; `execCommand` là lối duy nhất giữ nó.
        if (
            (from < to || changed) &&
            !document.execCommand?.(changed ? 'insertText' : 'delete', false, changed)
        ) {
            el.setRangeText(changed, from, to, 'end');
            el.dispatchEvent(new Event('input', { bubbles: true }));
        }
        el.setSelectionRange(start + text.length, start + text.length);
        setCaret(el.selectionStart);
    };
    const accept = (index: number) => {
        const { items, from, to } = found();
        const item = items[index];
        if (!item) return;
        replace(from, to, item.name);
        close();
    };
    const indent = () => {
        const { selectionStart: start, selectionEnd: end, value } = el;
        if (!value.slice(start, end).includes('\n')) return replace(start, end, TAB);
        // Nhiều dòng thì lùi cả khối, không thay nó bằng khoảng trắng.
        const from = value.slice(0, start).lastIndexOf('\n') + 1;
        const block = value.slice(from, end).replace(/^/gm, TAB);
        replace(from, end, block);
        el.setSelectionRange(from, from + block.length);
    };

    const onKeyDown = (event: KeyboardEvent) => {
        if (event.isComposing || event.keyCode === 229) return;
        const { key } = event;
        const plain = !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey;
        const wasLeaving = leaving;
        if (key !== 'Shift') leaving = false;
        if (event.ctrlKey && key === ' ') offer();
        else if (isOpen() && plain && (key === 'ArrowDown' || key === 'ArrowUp')) {
            const count = found().items.length;
            setActive((now) => (now + (key === 'ArrowDown' ? 1 : -1) + count) % count);
        } else if (isOpen() && plain && (key === 'Enter' || key === 'Tab')) accept(active());
        else if (key === 'Escape' && (isOpen() || !wasLeaving)) {
            leaving = !isOpen();
            close();
        } else if (key === 'Tab' && plain && !wasLeaving) indent();
        else {
            // Con trỏ rời chữ đang gõ, hay đang chọn chữ: danh sách không còn nói về chỗ này.
            if (/^(Arrow|Home|End|Page)/.test(key)) close();
            return;
        }
        event.preventDefault();
    };

    const reveal = (at: number) => {
        const before = el.value.slice(0, at);
        const line = before.split('\n').length;
        scroller.scrollTop = line * LINE_HEIGHT - scroller.clientHeight / 2;
        // Kết quả nằm xa bên phải của một dòng dài.
        const column = at - before.lastIndexOf('\n');
        scroller.scrollLeft = Math.max(0, column * 8 - scroller.clientWidth / 2);
    };
    props.api({
        focus: () => el.focus(),
        caret: () => el.selectionStart,
        home() {
            el.setSelectionRange(0, 0);
            setCaret(0);
            scroller.scrollTop = 0;
        },
        select(start, end) {
            el.focus();
            el.setSelectionRange(start, end);
            reveal(start);
        },
        reveal,
        replace,
    });
    createEffect(() => {
        const line = props.debugLine;
        if (line !== null) scroller.scrollTop = line * LINE_HEIGHT - scroller.clientHeight / 2;
    });

    // --- Danh sách gợi ý đứng ngay dưới chỗ đang gõ, ngoài khung cuộn để không bị cắt.
    let mark: HTMLSpanElement | undefined;
    let list: HTMLUListElement | undefined;
    const place = () => {
        if (!mark || !list) return;
        const at = mark.getBoundingClientRect();
        const { width, height } = list.getBoundingClientRect();
        const below = at.top + LINE_HEIGHT;
        const top = below + height <= window.innerHeight ? below : Math.max(0, at.top - height);
        list.style.top = `${top}px`;
        list.style.left = `${Math.max(0, Math.min(at.left, window.innerWidth - width))}px`;
    };
    createEffect(() => {
        if (!isOpen()) return;
        place();
        list?.children[active()]?.scrollIntoView?.({ block: 'nearest' });
        window.addEventListener('scroll', place, true);
        window.addEventListener('resize', place);
        onCleanup(() => {
            window.removeEventListener('scroll', place, true);
            window.removeEventListener('resize', place);
        });
    });

    return (
        <div class="code-input">
            <div class="code-scroll" ref={scroller}>
                <div class="code-gutter" aria-hidden="true">
                    <For each={Array.from({ length: lines() }, (_, i) => i + 1)}>
                        {(line) => (
                            <div
                                class="code-line"
                                classList={{
                                    'has-error': props.errorLines.has(line),
                                    'at-debug-line': props.debugLine === line,
                                }}
                            >
                                {line}
                            </div>
                        )}
                    </For>
                </div>
                <div class="code-text">
                    <Show when={props.debugLine}>
                        {(line) => (
                            <div
                                class="code-debug"
                                style={{ top: `calc(8px + ${(line() - 1) * LINE_HEIGHT}px)` }}
                            />
                        )}
                    </Show>
                    <pre aria-hidden="true">
                        <Index each={spans()}>
                            {(span) => <span class={span().className}>{span().text}</span>}
                        </Index>
                        {/* Dòng cuối rỗng vẫn phải có chiều cao. */}
                        {'\n'}
                    </pre>
                    <Marks source={props.source} ranges={props.errors} class="code-error" />
                    <Marks
                        source={props.source}
                        ranges={props.matches}
                        class="code-match"
                        current={props.match}
                    />
                    <Show when={isOpen()}>
                        <pre class="code-marks" aria-hidden="true">
                            {props.source.slice(0, found().from)}
                            <span ref={mark} />
                        </pre>
                    </Show>
                    <textarea
                        ref={el}
                        class="code-field"
                        aria-label={props.t('editor.code')}
                        aria-describedby={`${id}-hint`}
                        aria-invalid={props.errorLines.size > 0}
                        aria-autocomplete="list"
                        aria-controls={isOpen() ? `${id}-list` : undefined}
                        aria-activedescendant={isOpen() ? `${id}-${active()}` : undefined}
                        spellcheck={false}
                        autocomplete="off"
                        autocapitalize="off"
                        wrap="off"
                        value={props.source}
                        on:keydown={onKeyDown}
                        onInput={(event) => {
                            leaving = false;
                            props.onInput(el.value);
                            setCaret(el.selectionStart);
                            // Bộ gõ đang ghép chữ thì chữ dưới con trỏ chưa xong.
                            if (event.isComposing) close();
                            else offer();
                        }}
                        onKeyUp={() => setCaret(el.selectionStart)}
                        onClick={() => {
                            setCaret(el.selectionStart);
                            close();
                        }}
                        onBlur={() => {
                            leaving = false;
                            close();
                        }}
                    />
                </div>
            </div>
            <span id={`${id}-hint`} class="sr-only">
                {props.t('editor.codeHint')}
            </span>
            <div class="code-signature">
                <Show when={signature()}>
                    {(call) => (
                        <>
                            {`${call().name}(`}
                            <For each={call().parameters}>
                                {(parameter, i) => (
                                    <>
                                        {i() > 0 && ', '}
                                        {i() === call().activeParameter ? (
                                            <strong>{parameter}</strong>
                                        ) : (
                                            parameter
                                        )}
                                    </>
                                )}
                            </For>
                            {')'}
                        </>
                    )}
                </Show>
            </div>
            <Show when={isOpen()}>
                <Portal mount={(document.fullscreenElement as HTMLElement | null) ?? document.body}>
                    <ul
                        ref={list}
                        id={`${id}-list`}
                        class="code-completion"
                        role="listbox"
                        aria-label={props.t('editor.suggestions')}
                    >
                        <For each={found().items}>
                            {(item, i) => (
                                <li
                                    id={`${id}-${i()}`}
                                    role="option"
                                    aria-selected={i() === active()}
                                    // Không để ô mất tiêu điểm: mất là danh sách đóng trước khi chọn.
                                    onPointerDown={(event) => event.preventDefault()}
                                    onMouseDown={(event) => event.preventDefault()}
                                    onClick={() => accept(i())}
                                >
                                    <span>{item.name}</span>
                                    <span class="code-completion-detail">{item.detail}</span>
                                </li>
                            )}
                        </For>
                    </ul>
                </Portal>
            </Show>
        </div>
    );
}

/** Nhiều hơn ngần này thì không ai đọc hết, mà trình duyệt thì chậm. */
const MAX_MARKS = 500;

/** Một lớp chữ trong suốt chỉ để tô nền hay gạch dưới vài đoạn. */
function Marks(props: {
    source: string;
    ranges: readonly Range[];
    class: string;
    current?: number;
}): JSX.Element {
    const parts = createMemo(() => {
        const { source } = props;
        const out: { text: string; mark: number }[] = [];
        let at = 0;
        props.ranges
            .map((range, index) => ({ ...range, index }))
            .sort((a, b) => a.start - b.start)
            .slice(0, MAX_MARKS)
            .forEach(({ start, end, index }) => {
                // Lỗi "thiếu ở cuối" không dài chữ nào: gạch ký tự cuối.
                const from = Math.max(at, Math.min(start, source.length - 1));
                const to = Math.min(source.length, Math.max(end, start + 1, from + 1));
                if (to <= from || end < at) return;
                out.push({ text: source.slice(at, from), mark: -1 });
                out.push({ text: source.slice(from, to), mark: index });
                at = to;
            });
        return out;
    });
    return (
        <Show when={props.ranges.length > 0}>
            <pre class="code-marks" aria-hidden="true">
                <For each={parts()}>
                    {({ text, mark }) =>
                        mark < 0 ? (
                            text
                        ) : (
                            <span
                                class={props.class}
                                classList={{ current: mark === props.current }}
                            >
                                {text}
                            </span>
                        )
                    }
                </For>
            </pre>
        </Show>
    );
}
