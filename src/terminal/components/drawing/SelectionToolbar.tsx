/**
 * Thanh chọn nhanh nổi trên hình đang chọn. Dựa trên broker_intelligence
 * `components/SelectionToolbar.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid trên store vẽ, bảng con
 * dùng `MenuButton` của 1b, thanh nằm trong ô và kẹp trong ô thay vì cổng ra `body`, mỗi đổi đi qua
 * `actions.update` (kiểm `ready`), chọn một nhóm thì sửa mọi hình của nhóm, bỏ nút ẩn và nhân bản
 * (menu chuột phải có), nút khoá giữ một tên (trạng thái ở `aria-pressed`), bánh răng gọi
 * `openProperties`.
 */
import { createEffect, createMemo, createSignal, For, onCleanup, Show, type JSX } from 'solid-js';
import type { DrawingLineStyle, DrawingPatch, Rect } from '@merix/chart';
import type { ChartCell } from '../../chartCell';
import { colourName, palette } from '../../drawings/palette';
import type { TerminalT } from '../../i18n';
import { formatNumber } from '../../i18n/numbers';
import type { DrawingStore } from '../../state/drawing';
import { Icon } from '../icons';
import { MenuButton } from '../MenuButton';

const WIDTHS = [1, 1.5, 2, 3, 4];
const LINE_STYLES: readonly DrawingLineStyle[] = ['solid', 'dashed', 'dotted'];
/** Clear of the selection, so the toolbar never sits on what it is editing. */
const GAP = 10;
/** Khoảng chừa với mép ô. */
const EDGE = 4;

export interface SelectionToolbarProps {
    store: DrawingStore;
    cell: ChartCell;
    /** Khung biểu đồ của ô: `bounds` tính theo nó, thanh đặt trong phần tử cha của nó (ô). */
    host: HTMLElement;
    t: TerminalT;
    locale: string;
}

/** Hộp bao mọi hộp còn trên màn hình, hay null. */
function union(boxes: readonly (Rect | null)[]): Rect | null {
    const r = boxes.filter((b): b is Rect => b !== null);
    if (r.length === 0) return null;
    const x = Math.min(...r.map((b) => b.x));
    const y = Math.min(...r.map((b) => b.y));
    const right = Math.max(...r.map((b) => b.x + b.width));
    const bottom = Math.max(...r.map((b) => b.y + b.height));
    return { x, y, width: right - x, height: bottom - y };
}

export function SelectionToolbar(props: SelectionToolbarProps): JSX.Element {
    const view = props.store.view;
    const act = props.store.actions;
    const t = props.t;
    let el: HTMLDivElement | undefined;

    /** Hình được chọn: đúng một hình, hay mọi hình của một nhóm; không thì null. */
    const target = createMemo(() => {
        if (view.docState !== 'ready') return null;
        const ids = view.selectedIds;
        const list = view.objects.filter((d) => ids.includes(d.id));
        if (list.length === 0 || list.length !== ids.length) return null;
        const group = list[0]!.groupId;
        if (list.length > 1 && (group === undefined || list.some((d) => d.groupId !== group)))
            return null;
        return list;
    });
    const key = createMemo(
        () =>
            target()
                ?.map((d) => d.id)
                .join(' ') ?? '',
    );
    const first = () => target()![0]!;
    const locked = () => target()?.every((d) => d.locked) === true;
    // Cả nhóm là một bước hoàn tác.
    const set = (patch: DrawingPatch) => act.updateMany(target()?.map((d) => d.id) ?? [], patch);

    // Phía trên hình, không đủ chỗ thì phía dưới; ngang kẹp trong ô. Đo lại mỗi khung hình như BI:
    // kéo, phóng to thu nhỏ biểu đồ đổi chỗ hình mà không báo `onChange`.
    const [pos, setPos] = createSignal<{ left: number; top: number } | null>(null, {
        equals: (a, b) => a?.left === b?.left && a?.top === b?.top,
    });
    const place = (ids: readonly string[]) => {
        const d = props.cell.chart.drawings();
        const b = union(ids.map((id) => d.bounds(id)));
        const box = props.host.parentElement;
        if (b === null || box === null) return null;
        const w = el?.offsetWidth ?? 0;
        const h = el?.offsetHeight ?? 0;
        const x = props.host.offsetLeft + b.x;
        const y = props.host.offsetTop + b.y;
        const above = y - GAP - h;
        const top =
            above >= EDGE ? above : Math.min(y + b.height + GAP, box.clientHeight - h - EDGE);
        return {
            left: Math.max(EDGE, Math.min(x + b.width / 2 - w / 2, box.clientWidth - w - EDGE)),
            top: Math.max(EDGE, top),
        };
    };
    createEffect(() => {
        const ids = key();
        if (ids === '') return setPos(null);
        // Đang ẩn sau bảng thuộc tính: giữ chỗ cũ, không đo mỗi khung hình; bảng đóng thì đo lại.
        if (view.propertiesId !== null) return;
        let frame = 0;
        const tick = () => {
            setPos(place(ids.split(' ')));
            frame = requestAnimationFrame(tick);
        };
        tick();
        onCleanup(() => cancelAnimationFrame(frame));
    });

    // A finger's tap that selected the drawing is followed by the browser's click, sent after this
    // toolbar appeared under it: only a press that began here is the toolbar's. Phím (detail 0) qua.
    let pressedHere = false;
    const onPress = (e: Event) => {
        pressedHere = el?.contains(e.target as Node) === true;
    };
    document.addEventListener('pointerdown', onPress, true);
    onCleanup(() => document.removeEventListener('pointerdown', onPress, true));
    const guard = (e: MouseEvent) => {
        if (e.detail > 0 && !pressedHere) {
            e.preventDefault();
            e.stopPropagation();
        }
    };

    return (
        <Show when={target() && pos()}>
            {(p) => (
                <div
                    ref={(node) => {
                        el = node;
                        node.addEventListener('click', guard, true);
                    }}
                    class="selection-toolbar"
                    // Ẩn chứ không gỡ khi bảng thuộc tính mở: bảng đóng trả tiêu điểm về đúng nút.
                    hidden={view.propertiesId !== null}
                    role="toolbar"
                    aria-label={t('drawing.properties')}
                    style={{ left: `${p().left}px`, top: `${p().top}px` }}
                    onContextMenu={(e) => e.preventDefault()}
                >
                    <MenuButton
                        label={t('style.colour')}
                        class="selection-button"
                        disabled={locked()}
                        menu={(close) => (
                            <div class="swatch-grid">
                                <For each={palette()}>
                                    {(color) => (
                                        <button
                                            type="button"
                                            role="menuitemradio"
                                            class="swatch"
                                            aria-label={t(colourName(color))}
                                            aria-checked={color === first().style.color}
                                            style={{ background: color }}
                                            onClick={() => {
                                                set({ style: { color } });
                                                close();
                                            }}
                                        />
                                    )}
                                </For>
                            </div>
                        )}
                    >
                        <span
                            class="selection-swatch"
                            style={{ background: first().style.color }}
                        />
                    </MenuButton>
                    <MenuButton
                        label={t('style.width')}
                        class="selection-button"
                        disabled={locked()}
                        menu={(close) => (
                            <For each={WIDTHS}>
                                {(lineWidth) => (
                                    <button
                                        type="button"
                                        role="menuitemradio"
                                        class="flyout-item"
                                        aria-label={formatNumber(lineWidth, props.locale)}
                                        aria-checked={lineWidth === first().style.lineWidth}
                                        onClick={() => {
                                            set({ style: { lineWidth } });
                                            close();
                                        }}
                                    >
                                        <span
                                            class="selection-rule"
                                            style={{ height: `${lineWidth}px` }}
                                        />
                                        {formatNumber(lineWidth, props.locale)}
                                    </button>
                                )}
                            </For>
                        )}
                    >
                        <span
                            class="selection-rule"
                            style={{ height: `${first().style.lineWidth}px` }}
                        />
                    </MenuButton>
                    <MenuButton
                        label={t('style.lineStyle')}
                        class="selection-button"
                        disabled={locked()}
                        menu={(close) => (
                            <For each={LINE_STYLES}>
                                {(lineStyle) => (
                                    <button
                                        type="button"
                                        role="menuitemradio"
                                        class="flyout-item"
                                        aria-checked={lineStyle === first().style.lineStyle}
                                        onClick={() => {
                                            set({ style: { lineStyle } });
                                            close();
                                        }}
                                    >
                                        <span class={`selection-dash ${lineStyle}`} />
                                        {t(`style.${lineStyle}`)}
                                    </button>
                                )}
                            </For>
                        )}
                    >
                        <span class={`selection-dash ${first().style.lineStyle}`} />
                    </MenuButton>
                    <span class="selection-divider" />
                    <button
                        type="button"
                        class="selection-button"
                        title={t('drawing.lock')}
                        aria-label={t('drawing.lock')}
                        aria-pressed={locked()}
                        onClick={() => set({ locked: !locked() })}
                    >
                        <Icon name={locked() ? 'lock' : 'unlock'} />
                    </button>
                    <button
                        type="button"
                        class="selection-button"
                        title={t('menu.properties')}
                        aria-label={t('menu.properties')}
                        onClick={() => act.openProperties(first().id)}
                    >
                        <Icon name="settings" />
                    </button>
                    <span class="selection-divider" />
                    <button
                        type="button"
                        class="selection-button danger"
                        title={t('drawing.delete')}
                        aria-label={t('drawing.delete')}
                        disabled={locked()}
                        onClick={() => {
                            act.deleteSelected();
                            // Thanh (và nút đang có tiêu điểm) biến mất: tiêu điểm về biểu đồ.
                            props.host.focus();
                        }}
                    >
                        <Icon name="trash" />
                    </button>
                </div>
            )}
        </Show>
    );
}
