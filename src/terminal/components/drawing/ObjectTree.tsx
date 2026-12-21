/**
 * Cây đối tượng: trang `objects` của thanh bên, luôn nạp chậm. Dựa trên broker_intelligence
 * `frontend/src/components/ObjectTree.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid, chỉ phần hình
 * vẽ (chỉ báo để kế hoạch 1d, không có so sánh mã), thêm hàng tiêu đề nhóm, danh sách là `listbox`
 * nhiều lựa chọn có phím (↑/↓, Space, Delete, F2, Alt+↑/↓), và hàng của hình không thuộc khung đang
 * xem được đánh dấu.
 *
 * - Hàng theo thứ tự vẽ, trên cùng trước. Hình cùng `groupId` nằm ngay dưới một hàng tiêu đề, đặt ở
 *   chỗ thành viên trên cùng.
 * - Mọi thay đổi đi qua `actions` của store (kiểm `ready`, khoá). Hàng giữ khoá theo id (chuỗi), nên
 *   sửa một hình không dựng lại hàng và tiêu điểm không rơi.
 * - Roving tabindex: một hàng trong thứ tự Tab; các nút của hàng đó (khoá, ẩn, xoá, bỏ nhóm) nằm ngay
 *   sau nó, nút của hàng khác thì không.
 */
import { createMemo, createSignal, For, onCleanup, Show, untrack, type JSX } from 'solid-js';
import type { Drawing } from '@merix/chart';
import type { Locale } from '@core/i18n';
import { drawingLabel } from '../../drawings/label';
import type { TerminalT } from '../../i18n';
import type { DrawingStore } from '../../state/drawing';
import { Icon } from '../icons';

/** Khoá của hàng tiêu đề nhóm; hàng hình dùng chính id của hình. */
const GROUP = 'group:';

type Mode = 'replace' | 'toggle' | 'range';
const modeOf = (e: MouseEvent): Mode =>
    e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : 'replace';

export interface ObjectTreeProps {
    store: DrawingStore;
    t: TerminalT;
    locale: Locale;
    /** Khung của ô đang chọn: hình chỉ thuộc khung khác được đánh dấu. */
    timeframe: string;
}

export function ObjectTree(props: ObjectTreeProps): JSX.Element {
    const { view, actions } = props.store;
    const t = props.t;
    const byId = createMemo(() => new Map(view.objects.map((d) => [d.id, d])));
    const members = (groupId: string) => view.objects.filter((d) => d.groupId === groupId);
    const keys = createMemo(() => {
        const out: string[] = [];
        const seen = new Set<string>();
        for (const d of view.objects) {
            if (d.groupId === undefined) out.push(d.id);
            else if (!seen.has(d.groupId)) {
                seen.add(d.groupId);
                out.push(GROUP + d.groupId, ...members(d.groupId).map((m) => m.id));
            }
        }
        return out;
    });
    const isSelected = (id: string) => view.selectedIds.includes(id);

    const rows = new Map<string, HTMLElement>();
    const [current, setCurrent] = createSignal<string | null>(null);
    const tabbable = () => {
        const c = current();
        return c !== null && keys().includes(c) ? c : keys()[0];
    };
    const focusKey = (key: string | undefined) => {
        if (key === undefined) return;
        setCurrent(key);
        rows.get(key)?.focus();
    };
    // Sau lượt `refresh` của store (cũng xếp hàng bằng microtask, và xếp trước): hàng đã ở chỗ mới.
    const later = (fn: () => void) => queueMicrotask(fn);

    // Hàng bị gỡ khi còn dưới con trỏ thì không bao giờ báo "rời": tắt sáng khi cây bị gỡ (BI M-5).
    onCleanup(() => actions.highlight(null));

    const select = (key: string, mode: Mode) => {
        if (key.startsWith(GROUP)) {
            const first = members(key.slice(GROUP.length))[0];
            // Engine chọn một thành viên là chọn cả nhóm.
            if (first) actions.select(first.id, mode === 'toggle' ? 'toggle' : 'replace');
        } else actions.select(key, mode);
    };

    const [renaming, setRenaming] = createSignal<string | null>(null);
    const startRename = (id: string) => {
        setRenaming(id);
        const input = rows.get(id)?.querySelector('input');
        input?.focus();
        // Bôi đen tên cũ: gõ là thay, mũi tên là sửa.
        input?.select();
    };
    const stopRename = (id: string, name: string | null) => {
        if (renaming() !== id) return;
        setRenaming(null);
        if (name !== null) actions.rename(id, name);
        focusKey(id);
    };

    const onKey = (e: KeyboardEvent, key: string) => {
        // Phím của nút hay ô nhập trong hàng là của chúng.
        if (e.target !== e.currentTarget) return;
        const list = keys();
        const at = list.indexOf(key);
        const id = key.startsWith(GROUP) ? null : key;
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            const up = e.key === 'ArrowUp';
            if (!e.altKey) focusKey(list[at + (up ? -1 : 1)]);
            else if (id !== null) {
                if (up) actions.bringToFront(id);
                else actions.sendToBack(id);
                later(() => focusKey(id));
            } else return;
        } else if (e.key === ' ') select(key, 'toggle');
        else if (e.key === 'Delete' && id !== null) {
            const next = list[at + 1] ?? list[at - 1];
            // Hình khoá: store từ chối, tiêu điểm ở yên.
            if (actions.remove(id))
                later(() => focusKey(keys().includes(next!) ? next : keys()[0]));
        } else if (e.key === 'F2' && id !== null) startRename(id);
        else return;
        e.preventDefault();
    };

    /** Nút trong hàng: không đổi lựa chọn, chỉ nằm trong thứ tự Tab khi hàng của nó có. */
    const RowButton = (p: {
        key: string;
        label: string;
        icon: Parameters<typeof Icon>[0]['name'];
        pressed?: boolean;
        disabled?: boolean;
        danger?: boolean;
        onClick(): void;
    }) => (
        <button
            type="button"
            class="row-button"
            classList={{ danger: p.danger === true }}
            tabIndex={tabbable() === p.key ? 0 : -1}
            title={p.label}
            aria-label={p.label}
            aria-pressed={p.pressed}
            disabled={p.disabled}
            onClick={(e) => {
                e.stopPropagation();
                p.onClick();
            }}
        >
            <Icon name={p.icon} />
        </button>
    );

    const DrawingRow = (p: { id: string; d: () => Drawing }) => {
        const name = () => drawingLabel(p.d(), props.locale);
        return (
            <>
                <Show
                    when={renaming() === p.id}
                    fallback={
                        <span class="object-name" title={name()}>
                            {name()}
                        </span>
                    }
                >
                    <input
                        class="object-rename"
                        type="text"
                        aria-label={t('objects.renameField')}
                        // Bắt đầu từ tên riêng; nhãn tự sinh chỉ là gợi ý (BI M-1).
                        value={untrack(() => p.d().name ?? '')}
                        placeholder={untrack(name)}
                        onKeyDown={(e) => {
                            if (e.key !== 'Enter' && e.key !== 'Escape') return;
                            // Esc thuộc ô nhập: ngăn kéo của thanh bên không đóng theo.
                            e.preventDefault();
                            stopRename(p.id, e.key === 'Enter' ? e.currentTarget.value : null);
                        }}
                        onBlur={(e) => stopRename(p.id, e.currentTarget.value)}
                    />
                </Show>
                <span class="object-controls">
                    <RowButton
                        key={p.id}
                        label={`${t('objects.lock')} ${name()}`}
                        icon={p.d().locked ? 'lock' : 'unlock'}
                        pressed={p.d().locked}
                        onClick={() => actions.update(p.id, { locked: !p.d().locked })}
                    />
                    <RowButton
                        key={p.id}
                        label={`${t('objects.hide')} ${name()}`}
                        icon={p.d().visible ? 'eye' : 'eyeOff'}
                        pressed={!p.d().visible}
                        onClick={() => actions.update(p.id, { visible: !p.d().visible })}
                    />
                    <RowButton
                        key={p.id}
                        label={`${t('objects.remove')} ${name()}`}
                        icon="trash"
                        danger
                        disabled={p.d().locked}
                        onClick={() => actions.remove(p.id)}
                    />
                </span>
            </>
        );
    };

    return (
        <section class="object-tree">
            <h2 class="object-tree-title">{t('objects.title')}</h2>
            <Show
                when={keys().length > 0}
                fallback={<p class="object-empty">{t('objects.empty')}</p>}
            >
                <ul
                    class="object-rows"
                    role="listbox"
                    aria-multiselectable="true"
                    aria-label={t('objects.title')}
                >
                    <For each={keys()}>
                        {(key) => {
                            const group = key.startsWith(GROUP) ? key.slice(GROUP.length) : null;
                            const d = () => byId().get(key);
                            const elsewhere = () => {
                                const tf = d()?.timeframes ?? [];
                                return tf.length > 0 && !tf.includes(props.timeframe);
                            };
                            onCleanup(() => rows.delete(key));
                            const selected = () =>
                                group !== null
                                    ? members(group).every((m) => isSelected(m.id))
                                    : isSelected(key);
                            return (
                                <li
                                    ref={(el) => rows.set(key, el)}
                                    class="object-row"
                                    classList={{
                                        'is-group': group !== null,
                                        'in-group': group === null && d()?.groupId !== undefined,
                                        'is-elsewhere': elsewhere(),
                                        'is-hidden': d()?.visible === false,
                                    }}
                                    role="option"
                                    data-id={key}
                                    tabIndex={tabbable() === key ? 0 : -1}
                                    aria-selected={selected()}
                                    aria-description={
                                        elsewhere() ? t('objects.otherTimeframe') : undefined
                                    }
                                    onClick={(e) => select(key, modeOf(e))}
                                    onDblClick={() => group === null && startRename(key)}
                                    onKeyDown={(e) => onKey(e, key)}
                                    onFocus={(e) => {
                                        if (e.target !== e.currentTarget) return;
                                        setCurrent(key);
                                        if (group === null) actions.highlight(key);
                                    }}
                                    onBlur={() => actions.highlight(null)}
                                    onPointerEnter={() => group === null && actions.highlight(key)}
                                    onPointerLeave={() => actions.highlight(null)}
                                >
                                    <Show
                                        when={group}
                                        fallback={
                                            <Show when={d()}>
                                                {(drawing) => <DrawingRow id={key} d={drawing} />}
                                            </Show>
                                        }
                                    >
                                        {(g) => (
                                            <>
                                                <span class="object-name">
                                                    {t('objects.group', {
                                                        count: members(g()).length,
                                                    })}
                                                </span>
                                                <span class="object-controls">
                                                    <RowButton
                                                        key={key}
                                                        label={t('menu.ungroup')}
                                                        icon="close"
                                                        onClick={() => {
                                                            const first = members(g())[0];
                                                            if (first) actions.ungroup(first.id);
                                                        }}
                                                    />
                                                </span>
                                            </>
                                        )}
                                    </Show>
                                </li>
                            );
                        }}
                    </For>
                </ul>
            </Show>
        </section>
    );
}
