/** Mọi lỗi của công thức cùng lúc; bấm một lỗi thì con trỏ tới đúng chỗ. */
import { For, Show, type JSX } from 'solid-js';
import type { EditorT } from '../../i18n/editor';
import type { Range } from './CodeInput';

export interface Problem {
    readonly text: string;
    /** `null`: lỗi của cả công thức (chạy quá lâu, mất mạng), không ở dòng nào. */
    readonly at: (Range & { readonly line: number; readonly column: number }) | null;
    readonly warning?: boolean;
}

export function DiagnosticList(props: {
    problems: readonly Problem[];
    /** Công thức đang có đã kiểm xong và chạy được. */
    fine: boolean;
    t: EditorT;
    onJump(range: Range): void;
}): JSX.Element {
    return (
        <Show
            when={props.problems.length > 0}
            fallback={
                <p class="editor-note" role="status">
                    {props.fine ? props.t('editor.noErrors') : ''}
                </p>
            }
        >
            <ul class="editor-problems" aria-label={props.t('editor.errors')}>
                <For each={props.problems}>
                    {({ text, at, warning }) => (
                        <li classList={{ warning: warning === true }}>
                            {at ? (
                                <button type="button" onClick={() => props.onJump(at)}>
                                    <span class="editor-where">
                                        {props.t('editor.errorAt', { ...at })}
                                    </span>{' '}
                                    <bdi>{text}</bdi>
                                </button>
                            ) : (
                                text
                            )}
                        </li>
                    )}
                </For>
            </ul>
        </Show>
    );
}
