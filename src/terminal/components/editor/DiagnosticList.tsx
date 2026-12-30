/** Mọi lỗi của công thức cùng lúc; bấm một lỗi thì con trỏ tới đúng chỗ. */
import { For, Show, type JSX } from 'solid-js';
import { positionAt } from '@merix/formula';
import { diagnosticText } from '../../editor/diagnostics';
import { PREVIEW_ID, type Checked, type Failure } from '../../formula/protocol';
import type { TerminalT } from '../../i18n';
import type { EditorT } from '../../i18n/editor';
import { failureText } from '../../indicators/lines';
import type { Range } from './CodeInput';

export interface Problem {
    readonly text: string;
    /** `null`: lỗi của cả công thức (chạy quá lâu, mất mạng), không ở dòng nào. */
    readonly at: (Range & { readonly line: number; readonly column: number }) | null;
    readonly warning?: boolean;
}

/** Lỗi của lần kiểm gần nhất `last` và của bước hỏng gần nhất sau nó, mỗi thứ kèm mã mà nó nói về. */
export function listProblems(
    last: { readonly source: string; readonly found: Checked } | null,
    failed: { readonly source: string; readonly why: Failure } | null,
    hostFailed: boolean,
    t: EditorT,
    tt: TerminalT,
): readonly Problem[] {
    const out: Problem[] = [];
    const add = (list: Failure['diagnostics'], of: string) => {
        for (const each of list)
            out.push({
                text: diagnosticText(each, t, of),
                at: { ...each.start, start: each.start.offset, end: each.end.offset },
                warning: each.severity !== 'error',
            });
    };
    const whole = (why: Failure['reason'], code: Failure['code'] = 'EXTEND_PROTECTED') => {
        let text = `${t('editor.preview')}: ${failureText(why, tt, PREVIEW_ID)}.`;
        // Bộ kiểm ở đây luôn chỉ ra dòng: không có dòng là lỗi máy chủ thấy.
        if (why === 'compile') text = t('publish.error.SOURCE_INVALID');
        // Không có dòng: `extend` một bản ẩn, hay một bản mở được gọi tới mới là chỗ gọi sai.
        if (why === 'argument') text = t(`publish.error.${code}`);
        out.push({ text, at: null });
    };
    if (last) add(last.found.diagnostics, last.source);
    if (failed) {
        const { diagnostics, problems = [], reason, code } = failed.why;
        add(diagnostics, failed.source);
        for (const { ref, code: why } of problems) {
            const line = last?.found.imports.find(
                ({ slug, version }) => `${slug}@${version}` === ref,
            );
            const removed = why === 'INDICATOR_REMOVED';
            out.push({
                text: t(removed ? 'editor.importRemoved' : 'editor.importMissing', { ref }),
                at: line
                    ? {
                          ...positionAt(failed.source, line.start),
                          start: line.start,
                          end: line.end,
                      }
                    : null,
            });
        }
        if (diagnostics.length + problems.length === 0) whole(reason, code);
    }
    if (hostFailed) whole('offline');
    // Vài lỗi chỉ khác nhau ở câu tiếng Anh của bộ biên dịch: dịch xong thì đọc y hệt.
    const keyOf = ({ text, at }: Problem) => `${at?.start} ${text}`;
    return [...new Map(out.map((each) => [keyOf(each), each])).values()];
}

export function DiagnosticList(props: {
    problems: readonly Problem[];
    /** Công thức đang có đã kiểm xong và chạy được. */
    fine: boolean;
    t: EditorT;
    onJump(range: Range): void;
}): JSX.Element {
    const kind = (warning?: boolean) => (
        <Show when={warning}>
            <strong>{props.t('editor.warning')}</strong>{' '}
        </Show>
    );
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
                                    {kind(warning)}
                                    <span class="editor-where">
                                        {props.t('editor.errorAt', { ...at })}
                                    </span>{' '}
                                    <bdi>{text}</bdi>
                                </button>
                            ) : (
                                <>
                                    {kind(warning)}
                                    {text}
                                </>
                            )}
                        </li>
                    )}
                </For>
            </ul>
        </Show>
    );
}
