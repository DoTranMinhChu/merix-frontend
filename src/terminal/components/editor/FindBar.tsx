/** Tìm và thay trong công thức. Lý do so chữ thế nào: `editor/find.ts`. */
import { createEffect, createMemo, createSignal, onCleanup, onMount, type JSX } from 'solid-js';
import { findAll, replaceAll } from '../../editor/find';
import type { EditorT } from '../../i18n/editor';
import { Icon } from '../icons';
import type { CodeApi, Range } from './CodeInput';

export function FindBar(props: {
    source: string;
    code: CodeApi;
    t: EditorT;
    /** Các chỗ khớp để tô, và chỗ đang đứng. */
    onMatches(matches: readonly Range[], at: number): void;
    onClose(): void;
}): JSX.Element {
    const [text, setText] = createSignal('');
    const [replacement, setReplacement] = createSignal('');
    const [caseSensitive, setCaseSensitive] = createSignal(false);
    const [wholeWord, setWholeWord] = createSignal(false);
    const [wanted, setWanted] = createSignal(0);
    let field!: HTMLInputElement;

    const options = () => ({ caseSensitive: caseSensitive(), wholeWord: wholeWord() });
    const matches = createMemo(() => findAll(props.source, text(), options()));
    const at = () => Math.min(wanted(), Math.max(0, matches().length - 1));
    createEffect(() => props.onMatches(matches(), at()));
    onCleanup(() => props.onMatches([], 0));
    onMount(() => field.focus());

    const reveal = () => {
        const match = matches()[at()];
        if (match) props.code.reveal(match.start);
    };
    const move = (step: number) => {
        const count = matches().length;
        if (count === 0) return;
        setWanted((at() + step + count) % count);
        reveal();
    };
    /** Sửa mã cần tiêu điểm ở ô mã; xong thì trả về nút hay ô vừa dùng. */
    const change = (run: () => void) => {
        const opener = document.activeElement as HTMLElement | null;
        run();
        opener?.focus();
        reveal();
    };
    const replaceOne = () => {
        const match = matches()[at()];
        if (match) change(() => props.code.replace(match.start, match.end, replacement()));
    };
    const all = () => {
        if (matches().length === 0) return;
        const next = replaceAll(props.source, text(), replacement(), options());
        change(() => props.code.replace(0, props.source.length, next));
    };
    const onKeyDown = (event: KeyboardEvent) => {
        if (event.isComposing) return;
        if (event.key === 'Escape') props.onClose();
        else if (event.key === 'Enter' && event.target === field) move(event.shiftKey ? -1 : 1);
        else return;
        event.preventDefault();
    };

    return (
        <div
            class="code-find"
            role="search"
            aria-label={props.t('editor.find')}
            on:keydown={onKeyDown}
        >
            <input
                ref={field}
                type="search"
                aria-label={props.t('find.text')}
                placeholder={props.t('find.text')}
                onInput={(event) => {
                    setText(event.currentTarget.value);
                    setWanted(0);
                    reveal();
                }}
            />
            <span class="code-find-count" role="status">
                {text() &&
                    props.t('find.count', {
                        at: matches().length && at() + 1,
                        count: matches().length,
                    })}
            </span>
            <button
                type="button"
                class="props-icon"
                title={props.t('find.previous')}
                aria-label={props.t('find.previous')}
                onClick={() => move(-1)}
            >
                <Icon name="chevronLeft" />
            </button>
            <button
                type="button"
                class="props-icon"
                title={props.t('find.next')}
                aria-label={props.t('find.next')}
                onClick={() => move(1)}
            >
                <Icon name="chevronRight" />
            </button>
            <label class="props-check">
                <input
                    type="checkbox"
                    onChange={(event) => setCaseSensitive(event.currentTarget.checked)}
                />
                {props.t('find.case')}
            </label>
            <label class="props-check">
                <input
                    type="checkbox"
                    onChange={(event) => setWholeWord(event.currentTarget.checked)}
                />
                {props.t('find.word')}
            </label>
            <input
                type="text"
                aria-label={props.t('find.replacement')}
                placeholder={props.t('find.replacement')}
                onInput={(event) => setReplacement(event.currentTarget.value)}
            />
            <button type="button" class="props-text-button" onClick={replaceOne}>
                {props.t('find.replace')}
            </button>
            <button type="button" class="props-text-button" onClick={all}>
                {props.t('find.replaceAll')}
            </button>
            <button
                type="button"
                class="props-icon"
                title={props.t('find.close')}
                aria-label={props.t('find.close')}
                onClick={() => props.onClose()}
            >
                <Icon name="close" />
            </button>
        </div>
    );
}
