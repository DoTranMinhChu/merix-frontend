/**
 * Nút "Mẫu biểu đồ" của thanh trên: áp mẫu cho ô đang chọn, lưu ô đang chọn thành mẫu, xoá có hoàn
 * tác. Ô tên và hàng mẫu dựng như `drawing/TemplateMenu.tsx`.
 */
import { createSignal, createUniqueId, For, Show, type JSX } from 'solid-js';
import { unwrap } from 'solid-js/store';
import type { Locale } from '@core/i18n';
import { terminalT } from '../i18n';
import '../i18n/vi-panels';
import type { NoticeStore } from '../state/notices';
import { noticeNewer } from '../state/workspace';
import type { WorkspaceActions } from '../state/workspace';
import { nameError, type NameError } from '../workspace/names';
import { applySync, SLOTS_PER_LAYOUT, type TerminalWorkspace } from '../workspace/storage';
import {
    applyChartTemplate,
    deleteChartTemplate,
    loadChartTemplates,
    MAX_TEMPLATE_NAME,
    restoreChartTemplate,
    revertChartTemplate,
    saveChartTemplate,
    templateFields,
    templateNamed,
    type ChartTemplate,
} from '../workspace/templates';
import { Icon } from './icons';
import { MenuButton, MenuSeparator } from './MenuButton';

/** Áp mẫu cho ô đang chọn, kèm thông báo có "Hoàn tác". Bảng lệnh dùng chung. */
export function applyTemplate(
    template: ChartTemplate,
    deps: {
        ws: TerminalWorkspace;
        actions: WorkspaceActions;
        notices: Pick<NoticeStore, 'push'>;
    },
): void {
    const ws = unwrap(deps.ws);
    const index = ws.activeSlot;
    // Bản chụp: `reconcile` sửa đối tượng của store tại chỗ.
    const before = structuredClone(ws.slots) as typeof ws.slots;
    // Khung đi qua `applySync`: đang đồng bộ khung thì các ô khác đổi theo, như bấm nút khung.
    const next = applySync(structuredClone(ws), index, { timeframe: template.timeframe });
    deps.actions.replaceWorkspace({
        ...next,
        slots: next.slots.map((slot, i) =>
            i === index ? applyChartTemplate(slot, template) : slot,
        ),
    });
    const signature = () => {
        const slot = deps.ws.slots[index]!;
        return JSON.stringify([templateFields(slot), slot.scaleBeforeCompare]);
    };
    const applied = signature();
    // Như `applySetWithUndo`: ô đã sửa sau khi áp, hay đã bị ẩn, thì không hoàn tác.
    const undo = () => {
        const now = unwrap(deps.ws);
        if (index >= SLOTS_PER_LAYOUT[now.layout] || signature() !== applied)
            return void deps.notices.push('template.undoStale');
        deps.actions.replaceWorkspace({
            ...now,
            slots: now.slots.map((slot, i) => {
                const old = before[i]!;
                if (i === index)
                    return {
                        ...slot,
                        ...templateFields(old),
                        scaleBeforeCompare: old.scaleBeforeCompare,
                    };
                // Ô khác chỉ đổi khung theo đồng bộ; người dùng đã đổi tiếp thì giữ.
                return slot.timeframe === next.slots[i]!.timeframe
                    ? { ...slot, timeframe: old.timeframe }
                    : slot;
            }),
        });
    };
    deps.notices.push(
        'template.applied',
        { name: template.name },
        { labelKey: 'toast.undo', run: undo },
    );
}

export function ChartTemplateMenu(props: {
    ws: TerminalWorkspace;
    actions: WorkspaceActions;
    locale: Locale;
    storage: Storage | null;
    notices: Pick<NoticeStore, 'push'>;
    /** Dáng và mặt của nút: thanh trên chỉ icon, trong "Thêm" kèm tên. */
    class?: string;
    face?: JSX.Element;
}): JSX.Element {
    const tt = terminalT(props.locale);
    const [naming, setNaming] = createSignal(false);
    const [error, setError] = createSignal<NameError | null>(null);
    const errorId = createUniqueId();
    let button: HTMLButtonElement | undefined;
    const stopNaming = () => {
        setNaming(false);
        setError(null);
        button?.focus();
    };

    const remove = (template: ChartTemplate, at: number) => {
        const left = deleteChartTemplate(template.id, props.storage);
        if (left.some((each) => each.id === template.id))
            return void props.notices.push('indicators.notSaved');
        props.notices.push(
            'template.deleted',
            { name: template.name },
            {
                labelKey: 'toast.undo',
                run: () => {
                    const all = restoreChartTemplate(template, at, props.storage);
                    if (!all.some((each) => each.id === template.id))
                        props.notices.push('indicators.notSaved');
                },
            },
        );
    };
    const save = (name: string) => {
        // Không kiểm "trùng": lưu trùng tên là thay mẫu cũ (có hoàn tác).
        const invalid = nameError(name, [], undefined, MAX_TEMPLATE_NAME);
        if (invalid !== null) return setError(invalid);
        const slot = unwrap(props.ws).slots[props.ws.activeSlot]!;
        const old = templateNamed(loadChartTemplates(props.storage), name);
        const result = saveChartTemplate(name, slot, props.storage);
        // Như bộ chỉ báo (`IndicatorBrowser`): báo đã lưu hay đã thay, tên đúng như đã lưu.
        const saved = { name: name.normalize('NFC').trim() };
        if (result === 'saved') props.notices.push('template.saved', saved);
        else if (result === 'replaced' && old)
            props.notices.push('template.replaced', saved, {
                labelKey: 'toast.undo',
                run: () => {
                    if (!revertChartTemplate(old, props.storage).includes(old))
                        props.notices.push('indicators.notSaved');
                },
            });
        else if (result === 'full') props.notices.push('template.full');
        else if (result === 'newer') noticeNewer(props.notices);
        else if (result === 'failed') props.notices.push('indicators.notSaved');
        stopNaming();
    };

    return (
        <Show
            when={naming()}
            fallback={
                <MenuButton
                    label={tt('template.menu')}
                    class={props.class ?? 'tb-button'}
                    ref={(el) => (button = el)}
                    menu={(close) => {
                        // Đọc mỗi lần mở: tab khác có thể vừa lưu.
                        const templates = loadChartTemplates(props.storage);
                        return (
                            <>
                                <button
                                    type="button"
                                    role="menuitem"
                                    class="flyout-item"
                                    onClick={() => {
                                        close();
                                        setNaming(true);
                                    }}
                                >
                                    {tt('template.save')}
                                </button>
                                <MenuSeparator />
                                <Show when={templates.length === 0}>
                                    <p class="menu-empty">{tt('template.empty')}</p>
                                </Show>
                                <For each={templates}>
                                    {(template, at) => (
                                        <div class="template-row">
                                            <button
                                                type="button"
                                                role="menuitem"
                                                class="flyout-item"
                                                onClick={() => {
                                                    close();
                                                    applyTemplate(template, props);
                                                }}
                                            >
                                                {template.name}
                                            </button>
                                            <button
                                                type="button"
                                                role="menuitem"
                                                class="props-icon"
                                                title={tt('template.delete', {
                                                    name: template.name,
                                                })}
                                                aria-label={tt('template.delete', {
                                                    name: template.name,
                                                })}
                                                onClick={() => {
                                                    close();
                                                    remove(template, at());
                                                }}
                                            >
                                                <Icon name="close" />
                                            </button>
                                        </div>
                                    )}
                                </For>
                            </>
                        );
                    }}
                >
                    {props.face ?? <Icon name="template" size={18} />}
                </MenuButton>
            }
        >
            <form
                class="name-field top-bar-name"
                // Form nằm trong menu "Thêm" thì Esc là của form, menu ở lại.
                data-own-escape
                onKeyDown={(e) => {
                    if (e.key !== 'Escape') return;
                    e.preventDefault();
                    stopNaming();
                }}
                onSubmit={(e) => {
                    e.preventDefault();
                    save((e.currentTarget.elements.namedItem('name') as HTMLInputElement).value);
                }}
            >
                <input
                    ref={(el) => queueMicrotask(() => el.focus())}
                    name="name"
                    aria-label={tt('template.name')}
                    placeholder={tt('template.name')}
                    aria-invalid={error() !== null}
                    aria-describedby={error() === null ? undefined : errorId}
                />
                <span class="name-actions">
                    <button type="submit" class="btn btn-primary">
                        {tt('template.confirm')}
                    </button>
                    <button type="button" class="btn btn-secondary" onClick={stopNaming}>
                        {tt('names.cancel')}
                    </button>
                </span>
                <Show when={error()}>
                    {(err) => (
                        <span id={errorId} class="name-error" role="alert">
                            {tt(`names.${err()}`, { max: MAX_TEMPLATE_NAME })}
                        </span>
                    )}
                </Show>
            </form>
        </Show>
    );
}
