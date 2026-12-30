/**
 * Cây đối tượng: trang `objects` của thanh bên, luôn nạp chậm. Dựa trên broker_intelligence
 * `frontend/src/components/ObjectTree.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid, mã so sánh là
 * một danh sách thường riêng ở đầu (mắt và nút gỡ), thêm hàng tiêu đề nhóm, danh sách hình là `treegrid` nhiều lựa chọn có phím (↑/↓,
 * Home/End, Space, Delete, F2, Alt+↑/↓, ←/→ giữa hàng và các nút của nó), và hàng của hình không
 * thuộc khung đang xem được đánh dấu. Treegrid chứ không `listbox`: `option` không được chứa nút.
 * Hàng là `row` (thành viên nhóm ở `aria-level` 2), tên và cụm nút là hai `gridcell`. Hàng nhóm có
 * `aria-expanded` và thu gọn được (Enter, ←/→ trên hàng, hay mũi tên trước tên); ← trên thành viên
 * về hàng nhóm, ↑/↓ trên một nút sang hàng trên, dưới.
 *
 * Chỉ báo của ô đang chọn (1d) nằm trên hình vẽ, trong một danh sách thường riêng (không chọn được):
 * mỗi dòng có ẩn hiện, cài đặt (trừ Khối lượng, như chú giải) và gỡ. Hàm gỡ và kênh cài đặt là của
 * thanh bên (PF6), cây chỉ gọi.
 *
 * - Hàng theo thứ tự vẽ, trên cùng trước. Hình cùng `groupId` nằm ngay dưới một hàng tiêu đề, đặt ở
 *   chỗ thành viên trên cùng.
 * - Mọi thay đổi đi qua `actions` của store (kiểm `ready`, khoá). Hàng giữ khoá theo id (chuỗi), nên
 *   sửa một hình không dựng lại hàng và tiêu điểm không rơi. Hàng mất đi (xoá, bỏ nhóm) thì tiêu điểm
 *   sang hàng gần nhất còn lại, hết hàng thì sang dòng "chưa có gì".
 * - Roving tabindex: cả cây là một điểm dừng Tab, là hàng hiện tại; các nút (khoá, ẩn, xoá, bỏ nhóm)
 *   luôn `tabIndex=-1`, chỉ tới bằng ←/→. Tên truy cập của hàng chỉ là tên hình (`aria-label`).
 * - Shift+bấm chọn dải theo thứ tự đang hiện (như `rangeTo` của BI), từ hàng neo của cây; nhóm trong
 *   dải được chọn trọn.
 */
import {
    createEffect,
    createMemo,
    createSignal,
    createUniqueId,
    For,
    on,
    onCleanup,
    Show,
    untrack,
    type JSX,
} from 'solid-js';
import type { Drawing } from '@merix/chart';
import type { Locale } from '@core/i18n';
import { drawingLabel } from '../../drawings/label';
import type { TerminalKey, TerminalT } from '../../i18n';
import type { IndicatorInstance } from '../../indicators/instance';
import type { IndicatorReading } from '../../indicators/layer';
import { failureText } from '../../indicators/lines';
import { indicatorName } from '../../indicators/resolve';
import { isUserDefId, userInfo } from '../../indicators/user';
import type { DrawingStore } from '../../state/drawing';
import type { CompareEntry } from '../../workspace/storage';
import { Icon } from '../icons';

/** Khoá của hàng tiêu đề nhóm; hàng hình dùng chính id của hình. */
const GROUP = 'group:';

type Mode = 'replace' | 'toggle' | 'range';
const modeOf = (e: MouseEvent): Mode =>
    e.shiftKey ? 'range' : e.ctrlKey || e.metaKey ? 'toggle' : 'replace';
const inRename = (e: Event) => (e.target as Element).closest('.object-rename') !== null;

export interface ObjectTreeProps {
    store: DrawingStore;
    t: TerminalT;
    locale: Locale;
    /** Khung của ô đang chọn: hình chỉ thuộc khung khác được đánh dấu. */
    timeframe: string;
    /** Chỉ báo của ô đang chọn; không có (hay rỗng) thì không có mục "Chỉ báo". */
    indicators?: {
        list: readonly IndicatorInstance[];
        /** `readout.indicators` của ô: lỗi lúc chạy chỉ có ở đây. Thiếu thì chỉ biết lỗi lúc tải. */
        readings?: readonly Pick<IndicatorReading, 'id' | 'failure'>[];
        locale: Locale;
        onToggle(id: string): void;
        onSettings(id: string, opener: HTMLElement): void;
        onRemove(id: string): void;
    };
    /** Mã so sánh của ô đang chọn; rỗng thì không có mục "So sánh". */
    compare?: {
        /** Mã của ô: mục trùng mã không được vẽ. */
        symbol: string;
        list: readonly CompareEntry[];
        onToggle(symbol: string): void;
        onRemove(symbol: string): void;
    };
}

export function ObjectTree(props: ObjectTreeProps): JSX.Element {
    const { view, actions } = props.store;
    const t = props.t;
    const byId = createMemo(() => new Map(view.objects.map((d) => [d.id, d])));
    const members = (groupId: string) => view.objects.filter((d) => d.groupId === groupId);
    // Nhóm đang thu gọn (theo groupId): hàng tiêu đề còn, thành viên không hiện và không đi tới được.
    const [collapsed, setCollapsed] = createSignal<ReadonlySet<string>>(new Set());
    const toggleGroup = (groupId: string, open = collapsed().has(groupId)) => {
        const next = new Set(collapsed());
        if (open) next.delete(groupId);
        else next.add(groupId);
        setCollapsed(next);
    };
    /** Các hàng đang hiện, theo thứ tự: phím, dải Shift và tiêu điểm chỉ đi trên chúng. */
    const keys = createMemo(() => {
        const out: string[] = [];
        const seen = new Set<string>();
        for (const d of view.objects) {
            if (d.groupId === undefined) out.push(d.id);
            else if (!seen.has(d.groupId)) {
                seen.add(d.groupId);
                out.push(GROUP + d.groupId);
                if (!collapsed().has(d.groupId)) out.push(...members(d.groupId).map((m) => m.id));
            }
        }
        return out;
    });
    const isSelected = (id: string) => view.selectedIds.includes(id);
    // Tài liệu của ô chưa sửa được (đang tải, đang tính lại giá, hỏng): nút tắt, F2 không mở ô tên.
    const live = () => view.docState === 'ready';

    const rows = new Map<string, HTMLElement>();
    let empty: HTMLElement | undefined;
    const [current, setCurrent] = createSignal<string | null>(null);
    // Tiêu điểm đang ở một nút của hàng: hàng rời thứ tự Tab, để cả cây chỉ là một điểm dừng Tab.
    const [inButton, setInButton] = createSignal<HTMLButtonElement | null>(null);
    // Nút có tiêu điểm bị gỡ (xoá, bỏ nhóm) hay bị tắt thì trình duyệt không báo `blur`: mỗi lần hàng
    // hay trạng thái tài liệu đổi, xem lại khi DOM đã cập nhật, kẻo cả cây mất điểm dừng Tab. `keys` là
    // mảng mới sau mỗi lượt `refresh` của store, nên khoá đổi từ ngoài (nút xoá bị tắt) cũng chạy lại
    // đây; đừng thêm `equals` cho `keys` (test "a lock from outside the tree…" canh việc này).
    createEffect(
        on(
            [keys, live],
            () =>
                queueMicrotask(() => {
                    const b = untrack(inButton);
                    if (b && (!b.isConnected || b.disabled || document.activeElement !== b))
                        setInButton(null);
                }),
            { defer: true },
        ),
    );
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
    /** Hàng `list[at]` vừa mất: tiêu điểm sang hàng sau gần nhất còn lại, không có thì hàng trước. */
    const refocus = (list: readonly string[], at: number) =>
        later(() => {
            const alive = keys();
            const next = [...list.slice(at + 1), ...list.slice(0, at).reverse()].find((k) =>
                alive.includes(k),
            );
            if (next !== undefined) focusKey(next);
            else empty?.focus();
        });
    const removeRow = (id: string) => {
        const list = keys();
        // Hình khoá: store từ chối, tiêu điểm ở yên.
        if (actions.remove(id)) refocus(list, list.indexOf(id));
    };

    // Hàng bị gỡ khi còn dưới con trỏ thì không bao giờ báo "rời": tắt sáng khi cây bị gỡ (BI M-5).
    onCleanup(() => actions.highlight(null));

    /** Các hình một hàng đại diện: cả nhóm với hàng tiêu đề hay thành viên, không thì chính nó. */
    const idsOf = (key: string): string[] => {
        const groupId = key.startsWith(GROUP) ? key.slice(GROUP.length) : byId().get(key)?.groupId;
        return groupId === undefined ? [key] : members(groupId).map((m) => m.id);
    };
    // Hàng neo của dải Shift: đặt ở lần bấm thường, Ctrl hay Space; dải không dời nó.
    let anchor: string | null = null;
    const select = (key: string, mode: Mode) => {
        const list = keys();
        const from = anchor === null ? -1 : list.indexOf(anchor);
        if (mode === 'range' && from >= 0) {
            const to = list.indexOf(key);
            const run = list.slice(Math.min(from, to), Math.max(from, to) + 1);
            actions.selectMany([...new Set(run.flatMap(idsOf))]);
            return;
        }
        anchor = key;
        const id = idsOf(key)[0];
        // Engine chọn một thành viên là chọn cả nhóm.
        if (id !== undefined) actions.select(id, mode === 'toggle' ? 'toggle' : 'replace');
    };

    const [renaming, setRenaming] = createSignal<string | null>(null);
    const startRename = (id: string) => {
        if (!live()) return;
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
        // Phím của ô đổi tên là của nó.
        if (inRename(e)) return;
        const row = e.currentTarget as HTMLElement;
        const onRow = e.target === row;
        const groupId = key.startsWith(GROUP) ? key.slice(GROUP.length) : null;
        const list = keys();
        const at = list.indexOf(key);
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            const right = e.key === 'ArrowRight';
            const parent = byId().get(key)?.groupId;
            // Như treegrid: trên hàng nhóm ← thu gọn, → mở ra; ← trên thành viên về hàng nhóm.
            if (onRow && groupId !== null && collapsed().has(groupId) === right)
                toggleGroup(groupId, right);
            else if (onRow && !right && parent !== undefined) focusKey(GROUP + parent);
            else {
                // Còn lại: ←/→ đi giữa hàng và các nút còn bấm được của nó, như ô của một treegrid.
                const stops = [
                    row,
                    ...row.querySelectorAll<HTMLElement>('.row-button:not(:disabled)'),
                ];
                const from = stops.indexOf(e.target as HTMLElement);
                if (from < 0) return;
                stops[from + (right ? 1 : -1)]?.focus();
            }
            e.preventDefault();
            return;
        }
        // ↑/↓ trên một nút sang hàng trên, dưới; phím khác của nút là của nút.
        if (!onRow) {
            if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.altKey) return;
            focusKey(list[at + (e.key === 'ArrowUp' ? -1 : 1)]);
            e.preventDefault();
            return;
        }
        const id = groupId === null ? key : null;
        if (e.key === 'Enter' && groupId !== null) toggleGroup(groupId);
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            const up = e.key === 'ArrowUp';
            if (!e.altKey) focusKey(list[at + (up ? -1 : 1)]);
            else if (id !== null) {
                if (up) actions.bringToFront(id);
                else actions.sendToBack(id);
                later(() => focusKey(id));
            } else return;
        } else if (e.key === 'Home') focusKey(list[0]);
        else if (e.key === 'End') focusKey(list.at(-1));
        else if (e.key === ' ') select(key, 'toggle');
        else if (e.key === 'Delete' && id !== null) removeRow(id);
        else if (e.key === 'F2' && id !== null && live()) startRename(id);
        else return;
        e.preventDefault();
    };

    /** Nút trong hàng: không đổi lựa chọn, không nằm trong thứ tự Tab (←/→ từ hàng đi tới nó). */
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
            tabIndex={-1}
            title={p.label}
            aria-label={p.label}
            aria-pressed={p.pressed}
            disabled={p.disabled === true || !live()}
            onFocus={(e) => {
                setCurrent(p.key);
                setInButton(e.currentTarget);
            }}
            onBlur={() => setInButton(null)}
            onClick={(e) => {
                e.stopPropagation();
                p.onClick();
            }}
        >
            <Icon name={p.icon} />
        </button>
    );

    const DrawingRow = (p: { id: string; d: () => Drawing; name: () => string }) => (
        <>
            <span class="object-cell" role="gridcell">
                <Show
                    when={renaming() === p.id}
                    fallback={
                        <span class="object-name" title={p.name()}>
                            {p.name()}
                        </span>
                    }
                >
                    <input
                        class="object-rename"
                        type="text"
                        aria-label={t('objects.renameField')}
                        // Bắt đầu từ tên riêng; nhãn tự sinh chỉ là gợi ý (BI M-1).
                        value={untrack(() => p.d().name ?? '')}
                        placeholder={untrack(p.name)}
                        onKeyDown={(e) => {
                            if (e.key !== 'Enter' && e.key !== 'Escape') return;
                            // Esc thuộc ô nhập: ngăn kéo của thanh bên không đóng theo.
                            e.preventDefault();
                            stopRename(p.id, e.key === 'Enter' ? e.currentTarget.value : null);
                        }}
                        onBlur={(e) => stopRename(p.id, e.currentTarget.value)}
                    />
                </Show>
            </span>
            <span class="object-controls" role="gridcell">
                <RowButton
                    key={p.id}
                    label={`${t('objects.lock')} ${p.name()}`}
                    icon={p.d().locked ? 'lock' : 'unlock'}
                    pressed={p.d().locked}
                    onClick={() => actions.update(p.id, { locked: !p.d().locked })}
                />
                <RowButton
                    key={p.id}
                    label={`${t('objects.hide')} ${p.name()}`}
                    icon={p.d().visible ? 'eye' : 'eyeOff'}
                    pressed={!p.d().visible}
                    onClick={() => actions.update(p.id, { visible: !p.d().visible })}
                />
                <RowButton
                    key={p.id}
                    label={`${t('objects.remove')} ${p.name()}`}
                    icon="trash"
                    danger
                    disabled={p.d().locked}
                    onClick={() => removeRow(p.id)}
                />
            </span>
        </>
    );

    // --- Chỉ báo: hàng giữ khoá theo id, sửa (ẩn, đổi tham số) không dựng lại hàng.
    const indicatorIds = () => props.indicators?.list.map((each) => each.id) ?? [];
    const indicatorRows = new Map<string, HTMLElement>();
    const indicatorsHeading = createUniqueId();
    const compareHeading = createUniqueId();
    /** Gỡ: tiêu điểm rơi theo dòng thì sang nút gỡ của dòng gần nhất còn lại, hết thì sang hình. */
    const removeIndicator = (id: string) => {
        const list = indicatorIds();
        const at = list.indexOf(id);
        props.indicators!.onRemove(id);
        later(() => {
            const now = document.activeElement;
            if (now?.isConnected && now !== document.body) return;
            const alive = indicatorIds();
            const next = [...list.slice(at + 1), ...list.slice(0, at).reverse()].find((k) =>
                alive.includes(k),
            );
            if (next !== undefined)
                indicatorRows.get(next)?.querySelector<HTMLElement>('.danger')?.focus();
            else if (keys().length > 0) focusKey(tabbable());
            else empty?.focus();
        });
    };
    // --- Mã so sánh: hàng giữ khoá theo mã.
    const compareSymbols = () => props.compare?.list.map((each) => each.symbol) ?? [];
    const compareRows = new Map<string, HTMLElement>();
    /**
     * Gỡ: tiêu điểm rơi theo dòng thì sang nút gỡ của dòng gần nhất còn lại, hết thì sang dòng chỉ
     * báo đầu, rồi hình vẽ, như `removeIndicator`.
     */
    const removeCompare = (symbol: string) => {
        const list = compareSymbols();
        const at = list.indexOf(symbol);
        props.compare!.onRemove(symbol);
        later(() => {
            const now = document.activeElement;
            if (now?.isConnected && now !== document.body) return;
            const alive = compareSymbols();
            const next = [...list.slice(at + 1), ...list.slice(0, at).reverse()].find((k) =>
                alive.includes(k),
            );
            const firstIndicator = indicatorRows.get(indicatorIds()[0] ?? '');
            if (next !== undefined)
                compareRows.get(next)?.querySelector<HTMLElement>('.danger')?.focus();
            else if (firstIndicator) firstIndicator.querySelector<HTMLElement>('button')?.focus();
            else if (keys().length > 0) focusKey(tabbable());
            else empty?.focus();
        });
    };
    const IndicatorButton = (p: {
        key: TerminalKey;
        name: string;
        icon: Parameters<typeof Icon>[0]['name'];
        danger?: boolean;
        description?: string;
        onClick(button: HTMLElement): void;
    }) => (
        // Như chú giải: tên nói việc sẽ làm ("Ẩn", "Hiện"), không kèm `aria-pressed`.
        <button
            type="button"
            class="row-button"
            classList={{ danger: p.danger === true }}
            title={t(p.key)}
            aria-label={`${t(p.key)} ${p.name}`}
            aria-description={p.description}
            onClick={(e) => p.onClick(e.currentTarget)}
        >
            <Icon name={p.icon} />
        </button>
    );

    return (
        <section class="object-tree">
            <h2 class="object-tree-title">{t('objects.title')}</h2>
            <Show when={props.compare?.list.length}>
                <h3 id={compareHeading} class="object-tree-subtitle">
                    {t('compare.title')}
                </h3>
                <ul class="object-rows" role="list" aria-labelledby={compareHeading}>
                    {/* Theo mã (chuỗi): ẩn hiện thay mục của store mà không dựng lại hàng. */}
                    <For each={compareSymbols()}>
                        {(symbol) => {
                            const hidden = () =>
                                props.compare?.list.find((e) => e.symbol === symbol)?.hidden ===
                                true;
                            // Mục trùng mã của ô: ô không vẽ nó, hàng mờ và nói lý do.
                            const same = () => props.compare?.symbol === symbol;
                            const reason = () => (same() ? t('compare.notDrawn') : undefined);
                            onCleanup(() => compareRows.delete(symbol));
                            return (
                                <li
                                    ref={(el) => compareRows.set(symbol, el)}
                                    class="object-row indicator-row"
                                    classList={{ 'is-hidden': hidden() || same() }}
                                    title={reason()}
                                >
                                    <span class="object-name">{symbol}</span>
                                    <span class="object-controls">
                                        <IndicatorButton
                                            key={hidden() ? 'legend.show' : 'legend.hide'}
                                            name={symbol}
                                            icon={hidden() ? 'eyeOff' : 'eye'}
                                            description={reason()}
                                            onClick={() => props.compare!.onToggle(symbol)}
                                        />
                                        <button
                                            type="button"
                                            class="row-button danger"
                                            title={t('compare.remove', { symbol })}
                                            aria-label={t('compare.remove', { symbol })}
                                            aria-description={reason()}
                                            onClick={() => removeCompare(symbol)}
                                        >
                                            <Icon name="trash" />
                                        </button>
                                    </span>
                                </li>
                            );
                        }}
                    </For>
                </ul>
            </Show>
            <Show when={indicatorIds().length > 0}>
                <h3 id={indicatorsHeading} class="object-tree-subtitle">
                    {t('objects.indicators')}
                </h3>
                {/* `role="list"`: Safari bỏ vai danh sách khi `list-style: none`. */}
                <ul class="object-rows" role="list" aria-labelledby={indicatorsHeading}>
                    <For each={indicatorIds()}>
                        {(id) => {
                            const inst = () => props.indicators?.list.find((i) => i.id === id);
                            onCleanup(() => indicatorRows.delete(id));
                            return (
                                <Show when={inst()}>
                                    {(i) => {
                                        const name = () =>
                                            indicatorName(i(), props.indicators!.locale, t);
                                        // Hỏng thì ô không vẽ nó: như mã so sánh trùng. `createMemo`:
                                        // `readings` đổi theo từng lần rê chuột.
                                        const reason = createMemo(() => {
                                            const { defId } = i();
                                            if (!isUserDefId(defId)) return undefined;
                                            const info = userInfo(defId);
                                            const failure =
                                                info.state === 'failed'
                                                    ? info.reason
                                                    : props.indicators?.readings?.find(
                                                          (each) => each.id === id,
                                                      )?.failure;
                                            return failure
                                                ? failureText(failure, t, defId)
                                                : undefined;
                                        });
                                        return (
                                            <li
                                                ref={(el) => indicatorRows.set(id, el)}
                                                class="object-row indicator-row"
                                                classList={{
                                                    'is-hidden':
                                                        i().hidden === true ||
                                                        reason() !== undefined,
                                                }}
                                                title={reason()}
                                            >
                                                <span
                                                    class="object-name"
                                                    title={[name(), reason()]
                                                        .filter(Boolean)
                                                        .join(': ')}
                                                >
                                                    <bdi>{name()}</bdi>
                                                </span>
                                                <span class="object-controls">
                                                    <IndicatorButton
                                                        key={
                                                            i().hidden
                                                                ? 'legend.show'
                                                                : 'legend.hide'
                                                        }
                                                        name={name()}
                                                        description={reason()}
                                                        icon={i().hidden ? 'eyeOff' : 'eye'}
                                                        onClick={() =>
                                                            props.indicators!.onToggle(id)
                                                        }
                                                    />
                                                    <Show when={i().defId !== 'volume'}>
                                                        <IndicatorButton
                                                            key="legend.settings"
                                                            name={name()}
                                                            description={reason()}
                                                            icon="settings"
                                                            onClick={(button) =>
                                                                props.indicators!.onSettings(
                                                                    id,
                                                                    button,
                                                                )
                                                            }
                                                        />
                                                    </Show>
                                                    <IndicatorButton
                                                        key="legend.remove"
                                                        name={name()}
                                                        description={reason()}
                                                        icon="trash"
                                                        danger
                                                        onClick={() => removeIndicator(id)}
                                                    />
                                                </span>
                                            </li>
                                        );
                                    }}
                                </Show>
                            );
                        }}
                    </For>
                </ul>
            </Show>
            {/* Có mục "So sánh" hay "Chỉ báo" thì hình vẽ cũng có tiêu đề, kẻo đọc như một phần của nó. */}
            <Show when={indicatorIds().length > 0 || props.compare?.list.length}>
                <h3 class="object-tree-subtitle">{t('objects.drawings')}</h3>
            </Show>
            <Show
                when={keys().length > 0}
                fallback={
                    // Nhận tiêu điểm khi hàng cuối vừa mất, kẻo tiêu điểm rơi xuống `body`.
                    <p ref={(el) => (empty = el)} class="object-empty" tabIndex={-1}>
                        {t('objects.empty')}
                    </p>
                }
            >
                <ul
                    class="object-rows"
                    role="treegrid"
                    aria-multiselectable="true"
                    aria-label={t('objects.title')}
                >
                    <For each={keys()}>
                        {(key) => {
                            const group = key.startsWith(GROUP) ? key.slice(GROUP.length) : null;
                            const d = () => byId().get(key);
                            const name = () => {
                                const x = d();
                                return group !== null
                                    ? t('objects.group', { count: members(group).length })
                                    : x
                                      ? drawingLabel(x, props.locale)
                                      : '';
                            };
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
                                    role="row"
                                    aria-level={
                                        group === null && d()?.groupId !== undefined ? 2 : 1
                                    }
                                    data-id={key}
                                    tabIndex={tabbable() === key && !inButton() ? 0 : -1}
                                    aria-expanded={
                                        group !== null ? !collapsed().has(group) : undefined
                                    }
                                    // Tên của hàng chỉ là tên hình, không gộp nhãn của các nút.
                                    aria-label={name()}
                                    aria-selected={selected()}
                                    aria-description={
                                        elsewhere() ? t('objects.otherTimeframe') : undefined
                                    }
                                    onClick={(e) => !inRename(e) && select(key, modeOf(e))}
                                    onDblClick={(e) =>
                                        group === null && !inRename(e) && startRename(key)
                                    }
                                    onKeyDown={(e) => onKey(e, key)}
                                    onFocus={(e) => {
                                        if (e.target !== e.currentTarget) return;
                                        setCurrent(key);
                                        setInButton(null);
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
                                                {(drawing) => (
                                                    <DrawingRow id={key} d={drawing} name={name} />
                                                )}
                                            </Show>
                                        }
                                    >
                                        {(g) => (
                                            <>
                                                <span class="object-cell" role="gridcell">
                                                    {/* Cho chuột; bàn phím dùng Enter, ←/→, và
                                                        trạng thái đọc qua `aria-expanded`. */}
                                                    <span
                                                        class="object-chevron"
                                                        aria-hidden="true"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            toggleGroup(g());
                                                        }}
                                                    >
                                                        <Icon name="chevronRight" />
                                                    </span>
                                                    <span class="object-name">{name()}</span>
                                                </span>
                                                <span class="object-controls" role="gridcell">
                                                    <RowButton
                                                        key={key}
                                                        label={t('menu.ungroup')}
                                                        icon="close"
                                                        onClick={() => {
                                                            const first = members(g())[0]?.id;
                                                            if (first === undefined) return;
                                                            actions.ungroup(first);
                                                            // Hàng tiêu đề mất: tiêu điểm sang thành viên đầu.
                                                            later(() => focusKey(first));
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
