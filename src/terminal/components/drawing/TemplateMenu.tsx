/**
 * Nút "Mẫu" của bảng thuộc tính (K-91): lưu kiểu hiện tại thành mẫu, áp một mẫu, về kiểu mặc định
 * của kind, xoá mẫu. Dựa trên phần mẫu của broker_intelligence `components/DrawingProperties.tsx`
 * (`750b1eb`); đã sửa: viết lại bằng Solid, ô tên kiểm bằng `nameError` như ô tên danh mục, xoá mẫu
 * đi ngay, nút hoàn tác nằm trong thông báo của terminal.
 */
import { createSignal, createUniqueId, For, Show, type JSX } from 'solid-js';
import { KIND_STYLES, TEXT_KINDS, type Drawing, type DrawingStyle } from '@merix/chart';
import { PALETTE } from '../../drawings/palette';
import { deleteTemplate, loadTemplates, saveTemplate } from '../../drawings/templates';
import type { TerminalT } from '../../i18n';
import type { NoticeStore } from '../../state/notices';
import { MAX_NAME_LENGTH, nameError, type NameError } from '../../workspace/names';
import { Icon } from '../icons';
import { MenuButton, MenuSeparator } from '../MenuButton';

/** The look a template keeps: everything but where it is and what it says. */
function look(style: DrawingStyle): Partial<DrawingStyle> {
    const kept: Record<string, unknown> = { ...style };
    // Line options belong to the line, not to how it looks.
    for (const field of [
        'extendLeft',
        'extendRight',
        'textAlign',
        'allAngles',
        'profileRows',
        'profileValueArea',
        'excludeAuction',
    ]) {
        delete kept[field];
    }
    return kept as Partial<DrawingStyle>;
}

/**
 * The look a drawing of this kind is made with: what "Apply default" puts
 * back. A note keeps its colour, which was the theme's when it was written.
 */
export function defaultLook(drawing: Drawing): Partial<DrawingStyle> {
    const text = TEXT_KINDS.has(drawing.kind);
    return {
        ...(text ? {} : { color: PALETTE[0]! }),
        lineWidth: 1.5,
        lineStyle: 'solid',
        opacity: 1,
        fill: true,
        fontSize: text ? 14 : 12,
        bold: false,
        italic: false,
        background: '',
        border: false,
        // A kind with a look of its own (a highlighter) goes back to that look.
        ...KIND_STYLES[drawing.kind],
    };
}

export interface TemplateMenuProps {
    drawing: Drawing;
    /** Nơi giữ mẫu; null khi trình duyệt chặn (mẫu chỉ sống trong phiên). */
    storage: Storage | null;
    /** Thông báo "Đã xoá mẫu" kèm nút hoàn tác; không có thì xoá không hoàn tác được. */
    notices?: Pick<NoticeStore, 'push'>;
    /** Không áp được kiểu (ô chưa sửa được, hình khoá); lưu thành mẫu vẫn được. */
    disabled: boolean;
    t: TerminalT;
    onStyle(style: Partial<DrawingStyle>): void;
}

export function TemplateMenu(props: TemplateMenuProps): JSX.Element {
    const t = props.t;
    const [templates, setTemplates] = createSignal(loadTemplates(props.storage));
    const [naming, setNaming] = createSignal(false);
    const [error, setError] = createSignal<NameError | null>(null);
    const errorId = createUniqueId();
    let button: HTMLButtonElement | undefined;
    const stopNaming = () => {
        setNaming(false);
        setError(null);
        // Ô tên vừa mất: tiêu điểm về nút "Mẫu" vừa dựng lại.
        button?.focus();
    };

    return (
        <Show
            when={naming()}
            fallback={
                <MenuButton
                    label={t('drawing.templates')}
                    class="props-text-button template-button"
                    ref={(el) => (button = el)}
                    menu={(close) => (
                        <div class="drawing-template-menu">
                            <button
                                type="button"
                                role="menuitem"
                                class="flyout-item"
                                onClick={() => {
                                    close();
                                    setNaming(true);
                                }}
                            >
                                {t('drawing.templateSaveAs')}
                            </button>
                            <button
                                type="button"
                                role="menuitem"
                                class="flyout-item"
                                disabled={props.disabled}
                                onClick={() => {
                                    close();
                                    props.onStyle(defaultLook(props.drawing));
                                }}
                            >
                                {t('drawing.templateDefault')}
                            </button>
                            <Show when={templates().length > 0}>
                                <MenuSeparator />
                            </Show>
                            <For each={templates()}>
                                {(template) => (
                                    <div class="template-row">
                                        <button
                                            type="button"
                                            role="menuitem"
                                            class="flyout-item"
                                            disabled={props.disabled}
                                            onClick={() => {
                                                close();
                                                props.onStyle(template.style);
                                            }}
                                        >
                                            {template.name}
                                        </button>
                                        {/* Mục của menu: mũi tên đi tới được, như nút sao của rail. */}
                                        <button
                                            type="button"
                                            role="menuitem"
                                            class="props-icon"
                                            title={t('drawing.templateDelete')}
                                            aria-label={`${t('drawing.templateDelete')}: ${template.name}`}
                                            onClick={() => {
                                                close();
                                                setTemplates(
                                                    deleteTemplate(template.id, props.storage),
                                                );
                                                // Hoàn tác thay cho hỏi lại, như BI.
                                                props.notices?.push(
                                                    'drawing.templateDeleted',
                                                    { name: template.name },
                                                    {
                                                        labelKey: 'toast.undo',
                                                        run: () =>
                                                            setTemplates(
                                                                saveTemplate(
                                                                    template.name,
                                                                    template.style,
                                                                    props.storage,
                                                                ),
                                                            ),
                                                    },
                                                );
                                            }}
                                        >
                                            <Icon name="close" />
                                        </button>
                                    </div>
                                )}
                            </For>
                        </div>
                    )}
                >
                    {t('drawing.templates')}
                    <span aria-hidden="true"> ▾</span>
                </MenuButton>
            }
        >
            <form
                class="name-field template-name"
                onSubmit={(e) => {
                    e.preventDefault();
                    const input = e.currentTarget.elements.namedItem('name') as HTMLInputElement;
                    const err = nameError(
                        input.value,
                        templates().map((x) => x.name),
                    );
                    if (err !== null) return setError(err);
                    setTemplates(
                        saveTemplate(input.value, look(props.drawing.style), props.storage),
                    );
                    stopNaming();
                }}
            >
                <input
                    ref={(el) => queueMicrotask(() => el.focus())}
                    name="name"
                    aria-label={t('drawing.templateName')}
                    aria-invalid={error() !== null}
                    aria-describedby={error() === null ? undefined : errorId}
                    onKeyDown={(e) => {
                        if (e.key !== 'Escape') return;
                        // Chỉ đóng ô tên: bảng thuộc tính quanh nó xem `defaultPrevented`.
                        e.preventDefault();
                        stopNaming();
                    }}
                />
                <span class="name-actions">
                    <button type="submit" class="name-button">
                        {t('names.save')}
                    </button>
                    <button type="button" class="name-button" onClick={stopNaming}>
                        {t('names.cancel')}
                    </button>
                </span>
                <Show when={error()}>
                    {(err) => (
                        <span id={errorId} class="name-error" role="alert">
                            {t(`names.${err()}`, { max: MAX_NAME_LENGTH })}
                        </span>
                    )}
                </Show>
            </form>
        </Show>
    );
}
