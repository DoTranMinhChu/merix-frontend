/** Ai đọc được công thức sắp đăng: hai nút chọn, và điều cần biết trước khi ẩn. */
import { createMemo, createUniqueId, For, Show, type JSX } from 'solid-js';
import { tokenize, TokenKind, type Signal } from '@merix/formula';
import type { Visibility } from '../../../library/types';
import type { Checked, Described } from '../../formula/protocol';
import type { TerminalT } from '../../i18n';
import type { EditorT } from '../../i18n/editor';

/** Những tên mà người dùng một bản ẩn vẫn thấy, và những gì họ làm được với nó. */
export interface Exposed {
    readonly inputs: readonly string[];
    readonly plots: readonly string[];
    readonly imports: readonly string[];
    readonly signals: readonly Signal[];
}

/** `null`: chưa kiểm hay chưa chạy được mã đang có. */
export function exposedBy(
    found: Checked | null,
    shown: Pick<Described, 'sample' | 'signals'> | null,
): Exposed {
    const { plots = [], levels = [], fills = [], shapes = [], columns = [] } = shown?.sample ?? {};
    const drawn = [...plots, ...levels, ...fills, ...shapes].map(({ title }) => title);
    return {
        inputs: (found?.inputs ?? []).map(({ name, title }) =>
            title && title !== name ? `${title} (${name})` : name,
        ),
        plots: [...new Set([...drawn, ...columns.map(({ name }) => name)])].filter(Boolean),
        imports: (found?.imports ?? []).map(({ slug, version }) => `${slug}@${version}`),
        signals: shown?.signals ?? [],
    };
}

/** `COPY_CHECK_TOKENS` của backend: ngắn hơn thì trùng nhau là thường. */
const SHORT = 40;

export function LevelChoice(props: {
    /** Của nút đầu, để form đưa tiêu điểm tới. */
    id: string;
    level: Visibility | null;
    /** Vì sao không ẩn được. */
    locked: string | null;
    wrong: boolean;
    source: string;
    exposed: Exposed;
    /** Phiên bản mới nhất, khi nó để mở. */
    openVersion: string | null;
    onChange(level: Visibility): void;
    t: EditorT;
    tt: TerminalT;
}): JSX.Element {
    const id = createUniqueId();
    const { t, tt } = props;
    const tokens = createMemo(() => tokenize(props.source).tokens);
    // Đếm như máy chủ: không tính xuống dòng, có tính dấu hết công thức.
    const isShort = () => tokens().filter(({ kind }) => kind !== TokenKind.Newline).length < SHORT;
    /** Danh sách lấy từ một lần chạy với tham số mặc định, nên thiếu đường ở nhánh không chạy. */
    const mayMiss = () =>
        tokens().some(({ kind, value }) => kind === TokenKind.Keyword && value === 'if');
    const exposed = () =>
        [
            { label: t('editor.params'), names: props.exposed.inputs },
            { label: t('publish.exposedPlots'), names: props.exposed.plots },
            { label: t('publish.exposedImports'), names: props.exposed.imports },
        ].filter(({ names }) => names.length > 0);

    /** Lộ ra phiên nào; `column()` thì không, và đã có trong danh sách trên. */
    const tellsSessions = () => props.exposed.signals.some((signal) => signal !== 'COLUMN');

    const choice = (level: Visibility, inputId: string, name: string, why: () => string) => (
        <label class="editor-level">
            <input
                id={inputId}
                type="radio"
                name={`${id}-level`}
                aria-labelledby={`${inputId}-name`}
                aria-describedby={`${inputId}-why`}
                checked={props.level === level}
                disabled={level === 'PROTECTED' && props.locked !== null}
                onChange={() => props.onChange(level)}
            />
            <span id={`${inputId}-name`}>{name}</span>
            <span id={`${inputId}-why`} class="editor-note">
                {why()}
            </span>
        </label>
    );

    return (
        <>
            <div
                class="props-scope"
                role="radiogroup"
                aria-labelledby={`${id}-label`}
                aria-invalid={props.wrong}
            >
                <span id={`${id}-label`} class="props-label">
                    {t('publish.level')}
                </span>
                {choice('OPEN', props.id, t('library.open'), () => t('publish.levelOpen'))}
                {choice(
                    'PROTECTED',
                    `${id}-hidden`,
                    tt('indicator.user.hidden'),
                    () => props.locked ?? t('publish.levelProtected'),
                )}
            </div>
            <div class="editor-exposed" aria-live="polite">
                <Show when={props.level === 'PROTECTED'}>
                    <p class="editor-note warn">{t('publish.disclosureProtected')}</p>
                    <Show when={exposed().length > 0}>
                        <ul>
                            <For each={exposed()}>
                                {({ label, names }) => (
                                    <li>
                                        {label}: {names.join(', ')}
                                    </li>
                                )}
                            </For>
                        </ul>
                    </Show>
                    <Show when={mayMiss()}>
                        <p class="editor-note">{t('publish.exposedHidden')}</p>
                    </Show>
                    <Show when={tellsSessions()}>
                        <p class="editor-note warn">{t('publish.disclosureSignals')}</p>
                    </Show>
                    <Show when={props.openVersion}>
                        {(version) => (
                            <p class="editor-note warn">
                                {t('publish.staysOpen', { version: version() })}
                            </p>
                        )}
                    </Show>
                    <Show when={isShort()}>
                        <p class="editor-note warn">{t('publish.shortFormula')}</p>
                    </Show>
                </Show>
            </div>
        </>
    );
}
