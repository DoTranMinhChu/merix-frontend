/** Mọi hàm mà công thức gọi được, đọc thẳng từ bảng của ngôn ngữ nên không lệch với bộ kiểm lỗi. */
import { For, type JSX } from 'solid-js';
import { REFERENCE } from '@merix/formula';
import { signatureOf } from '../../editor/completion';
import type { EditorT } from '../../i18n/editor';

export function FunctionReference(props: { t: EditorT }): JSX.Element {
    return (
        <>
            <p class="editor-note">{props.t('editor.units')}</p>
            <ul class="editor-reference">
                <For each={REFERENCE}>
                    {(signature) => (
                        <li>
                            <code>{signature.name}</code>
                            <span>{signatureOf(signature)}</span>
                        </li>
                    )}
                </For>
            </ul>
        </>
    );
}
