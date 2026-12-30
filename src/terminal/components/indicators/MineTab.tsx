/**
 * Thẻ "Của tôi" của trình duyệt chỉ báo: các bản nháp trên máy (hay của tài khoản). Thẻ chỉ đưa dòng
 * và nút; ô tìm và danh sách là của `IndicatorBrowser`, dùng chung cho mọi thẻ.
 */
import { createMemo, createSignal, onCleanup, Show, type JSX } from 'solid-js';
import type { Locale } from '@core/i18n';
import type { TerminalT } from '../../i18n';
import { editorT } from '../../i18n/editor';
import { foldVi } from '../../i18n/fold';
import { deleteDraft, loadDrafts, onDraftsChange, type Draft } from '../../indicators/drafts';
import type { DefId } from '../../indicators/user';
import type { NoticeStore } from '../../state/notices';
import type { EditorTarget } from '../editor/EditorPanel';
import { Icon } from '../icons';

const DOUBLE_PRESS = 500;

/** Dòng của "Của tôi" và "Thư viện": thẻ tự vẽ nội dung và các nút của nó. */
export interface UserRow {
    id: string;
    label: string;
    /** `disabled`: chỉ để đọc, không thêm được. */
    user: { disabled?: boolean; add(): void; body(): JSX.Element; actions(): JSX.Element };
}

export interface UserTab {
    /** Đã lọc theo ô tìm. */
    rows(): readonly UserRow[];
    /** Chữ khi không có dòng nào; rỗng khi `foot` đã nói. */
    empty(): string;
    search: string;
    head?(): JSX.Element;
    foot?(): JSX.Element;
}

export interface UserTabDeps {
    active(): boolean;
    query(): string;
    storage: Storage | null;
    notices: Pick<NoticeStore, 'push'>;
    t: TerminalT;
    locale: Locale;
    /** Thêm vào ô đang chọn, báo khi không thêm được; `true` khi đã thêm. */
    add(defId: DefId, name: string): boolean;
    /** Dấu "Đã thêm" của dòng. */
    mark(defId: DefId): string | null;
    /** Mở trình soạn rồi đóng trình duyệt; không có thì không có nút nào dẫn tới trình soạn. */
    edit: ((target: EditorTarget) => void) | undefined;
    /** Chạy `change`; nút đang có tiêu điểm mất đi vì nó thì tiêu điểm về thân thẻ, không về trang. */
    holdFocus(change: () => void): void;
}

const sameDrafts = (a: readonly Draft[], b: readonly Draft[]) =>
    a.length === b.length &&
    a.every((d, i) => {
        const other = b[i]!;
        return d.id === other.id && d.name === other.name && d.updatedAt === other.updatedAt;
    });

export function createMineTab(deps: UserTabDeps): UserTab {
    const et = editorT(deps.locale);
    const [version, setVersion] = createSignal(0);
    onCleanup(onDraftsChange(() => setVersion((n) => n + 1)));
    // Chỉ đọc kho khi thẻ đang mở. Danh sách cùng nội dung thì giữ mảng cũ: các dòng không dựng lại.
    const drafts = createMemo<readonly Draft[]>(
        () => {
            version();
            return deps.active() ? loadDrafts(deps.storage) : [];
        },
        [],
        { equals: sameDrafts },
    );

    const DeleteButton = (props: { draft: Draft }) => {
        const [armed, setArmed] = createSignal(false);
        let armedAt = 0;
        const label = () => et(armed() ? 'mine.deleteAgain' : 'mine.delete');
        return (
            <button
                type="button"
                class="search-star"
                classList={{ armed: armed() }}
                title={label()}
                aria-label={`${label()} ${props.draft.name}`}
                onBlur={() => setArmed(false)}
                // Giữ Enter: mỗi lần phím lặp là một cú bấm nữa.
                onKeyDown={(event) => event.repeat && event.preventDefault()}
                onClick={(event) => {
                    if (!armed()) {
                        // Safari không đưa tiêu điểm vào nút khi bấm chuột, mà rời nút mới thôi xoá.
                        event.currentTarget.focus();
                        armedAt = performance.now();
                        setArmed(true);
                        return;
                    }
                    // Xoá không hoàn tác được: nửa sau của một cú bấm đúp (`detail`) hay chạm đúp
                    // (có máy không đếm) chưa phải là lần xác nhận.
                    if (event.detail > 1 || performance.now() - armedAt < DOUBLE_PRESS) return;
                    deps.holdFocus(() => {
                        if (!deleteDraft(props.draft.id, deps.storage))
                            deps.notices.push('indicators.notSaved');
                    });
                }}
            >
                <Icon name="trash" />
                <Show when={armed()}>
                    <span>{label()}</span>
                </Show>
            </button>
        );
    };

    const all = createMemo(() =>
        drafts().map((draft): UserRow => {
            const defId: DefId = `custom:${draft.id}`;
            return {
                id: defId,
                label: draft.name,
                user: {
                    add: () => void deps.add(defId, draft.name),
                    body: () => (
                        <span class="user-row">
                            <bdi class="search-label">{draft.name}</bdi>
                            <span class="search-mark">{deps.mark(defId)}</span>
                        </span>
                    ),
                    actions: () => (
                        <>
                            <Show when={deps.edit}>
                                {(edit) => (
                                    <button
                                        type="button"
                                        class="search-star"
                                        title={deps.t('legend.edit')}
                                        aria-label={`${deps.t('legend.edit')} ${draft.name}`}
                                        onClick={() => edit()({ kind: 'draft', id: draft.id })}
                                    >
                                        <Icon name="pencil" />
                                    </button>
                                )}
                            </Show>
                            <DeleteButton draft={draft} />
                        </>
                    ),
                },
            };
        }),
    );

    return {
        rows: () => {
            const needle = foldVi(deps.query().trim());
            return needle === ''
                ? all()
                : all().filter((row) => foldVi(row.label).includes(needle));
        },
        empty: () => et(drafts().length === 0 ? 'mine.empty' : 'mine.none'),
        search: et('mine.search'),
        head: () => (
            <Show when={deps.edit}>
                {(edit) => (
                    <button
                        type="button"
                        class="props-text-button"
                        onClick={() => edit()({ kind: 'new' })}
                    >
                        <Icon name="plus" />
                        {et('editor.new')}
                    </button>
                )}
            </Show>
        ),
    };
}
