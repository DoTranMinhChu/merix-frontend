/**
 * Menu chuột phải trên vùng vẽ của một ô. Dựa trên broker_intelligence
 * `components/DrawingContextMenu.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid, chỉ giữ các mục của
 * 1c (bỏ cảnh báo, cài đặt biểu đồ, gợi ý phím), thêm nhóm lại, bỏ nhóm và dán; mọi mục
 * sửa hình đi qua `actions` của store (kiểm `ready`). Vùng trống có mục bật tắt Khối lượng (1d) và
 * "Phát lại từ đây" (1e).
 * Trục giá và trục thời gian để 1e.
 *
 * Mỗi lúc một menu (sự kiện `merix:menu-open`, như `MenuButton`); mũi tên đi giữa các mục, Esc và
 * bấm ra ngoài đóng. Như `MenuButton`, chỉ Esc và chọn mục trả tiêu điểm về khung biểu đồ: lần bấm
 * ra ngoài tự chuyển tiêu điểm, kéo về ô cũ sẽ chọn lại ô cũ. Chọn mục thì chọn ô của menu trước, nên
 * mục luôn tác động lên đúng ô của nó. Kẹp trong khung nhìn.
 */
import { createEffect, createSignal, For, onCleanup, Show, type JSX } from 'solid-js';
import { Portal } from 'solid-js/web';
import type { ContextMenuEvent, DrawingPatch } from '@merix/chart';
import type { ChartCell } from '../../chartCell';
import type { TerminalKey, TerminalT } from '../../i18n';
import type { DrawingStore } from '../../state/drawing';

const OPEN_EVENT = 'merix:menu-open';
/** Khoảng chừa với mép khung nhìn. */
const MARGIN = 8;

interface Item {
    readonly key: TerminalKey;
    readonly run: () => void;
    readonly disabled?: boolean;
    /** Có thì mục là `menuitemcheckbox` với trạng thái này. */
    readonly checked?: boolean;
}

export interface ContextMenuProps {
    store: DrawingStore;
    /** Chỉ số ô của menu: chọn mục thì ô này thành ô đang chọn trước. */
    slot: number;
    cell: ChartCell;
    /** Khung biểu đồ của ô: toạ độ của sự kiện tính theo nó, đóng menu thì tiêu điểm về đó. */
    host: HTMLElement;
    t: TerminalT;
    /** Khối lượng đang hiện trên ô không; bật tắt thì hiện lại, thêm hoặc gỡ nó. */
    volume: { on: boolean; toggle(): void };
    /** Phát lại từ nến (chỉ số từ 0) dưới chỗ bấm phải; không có thì không có mục này. */
    startReplay?(index: number): void;
    /** Ô có nến để phát lại; không thì mục "Phát lại từ đây" tắt. */
    replayReady?: boolean;
    /**
     * Lần bấm phải lên vùng vẽ mà menu này mở cho. Ô nghe engine và dựng một menu mới cho mỗi lần
     * bấm (chunk menu nạp chậm, có thể tới sau lần bấm).
     */
    request: ContextMenuEvent;
    /** Menu đã đóng: ô gỡ nó. */
    onClose(): void;
}

export function ContextMenu(props: ContextMenuProps): JSX.Element {
    const act = props.store.actions;
    // Chụp lúc mở: menu sống ngắn, các mục đọc engine ngay khi engine vừa chọn hình.
    const [at, setAt] = createSignal<{ x: number; y: number; sections: Item[][] } | null>(null);
    let menu: HTMLDivElement | undefined;

    function drawingItems(id: string): Item[][] {
        const d = props.cell.chart.drawings();
        const drawing = d.get(id)!;
        const selected = [...d.selectedIds()];
        // Engine giữ lựa chọn có hình được bấm phải: nhiều hình rời nhau (hay nhiều nhóm) thì nhóm được.
        const groups = new Set(selected.map((x) => d.get(x)?.groupId ?? x));
        const each = (patch: DrawingPatch) => act.updateMany(selected, patch);
        return [
            [
                { key: 'menu.properties', run: () => act.openProperties(id) },
                { key: 'drawing.duplicate', run: () => act.duplicate(id) },
                { key: 'menu.copy', run: () => void act.copy() },
            ],
            [
                { key: 'menu.bringToFront', run: () => act.bringToFront(id) },
                { key: 'menu.sendToBack', run: () => act.sendToBack(id) },
            ],
            [
                ...(selected.length >= 2 && groups.size > 1
                    ? [{ key: 'menu.group', run: () => act.group(selected) } as const]
                    : []),
                ...(drawing.groupId !== undefined
                    ? [{ key: 'menu.ungroup', run: () => act.ungroup(id) } as const]
                    : []),
            ],
            [
                {
                    key: drawing.locked ? 'drawing.unlock' : 'drawing.lock',
                    run: () => each({ locked: !drawing.locked }),
                },
                {
                    key: drawing.visible ? 'drawing.hide' : 'drawing.show',
                    run: () => each({ visible: !drawing.visible }),
                },
            ],
            // Engine bỏ qua hình khoá khi xoá phần đang chọn (cả nhóm).
            [{ key: 'drawing.delete', run: () => act.deleteSelected(), disabled: drawing.locked }],
        ];
    }

    /** `clientX`: chỗ bấm phải trên màn hình, để phát lại từ nến dưới nó. */
    const emptyItems = (clientX: number): Item[][] => {
        // Ô bị khoá (tài liệu chưa `ready`): store từ chối, nên mục tắt hẳn.
        const locked = props.store.view.docState !== 'ready';
        const empty = props.cell.chart.drawings().here().length === 0;
        const replay = props.startReplay;
        return [
            [
                ...(props.store.view.clipboardSize > 0
                    ? [
                          {
                              key: 'menu.paste',
                              run: () => void act.paste(),
                              disabled: locked,
                          } as const,
                      ]
                    : []),
                { key: 'menu.resetView', run: () => props.cell.resetView() },
                ...(replay
                    ? [
                          {
                              key: 'replay.start',
                              run: () => replay(props.cell.indexAtX(clientX)),
                              disabled: !props.replayReady,
                          } as const,
                      ]
                    : []),
            ],
            [{ key: 'menu.volume', run: () => props.volume.toggle(), checked: props.volume.on }],
            [{ key: 'tool.clear', run: () => act.clearAll(), disabled: locked || empty }],
        ];
    };

    // Mở ngay khi dựng. Các menu khác (và menu trước của ô này) đóng trước.
    document.dispatchEvent(new CustomEvent(OPEN_EVENT));
    {
        const e = props.request;
        const id = e.drawingId;
        const r = props.host.getBoundingClientRect();
        setAt({
            x: r.left + e.x,
            y: r.top + e.y,
            // Hình có thể đã mất trong lúc chunk menu đang tới: menu của vùng trống.
            sections:
                id !== null && props.cell.chart.drawings().get(id)
                    ? drawingItems(id)
                    : emptyItems(r.left + e.x),
        });
    }

    const close = (): void => {
        setAt(null);
        props.onClose();
    };
    /** Esc hay chọn mục: tiêu điểm đang trong menu sắp bị gỡ, trả về khung biểu đồ của ô. */
    const closeToChart = (): void => {
        close();
        props.host.focus();
    };
    const items = () =>
        [...(menu?.querySelectorAll<HTMLButtonElement>('button') ?? [])].filter(
            (el) => !el.disabled,
        );

    createEffect(() => {
        const a = at();
        if (!a || !menu) return;
        const m = menu.getBoundingClientRect();
        menu.style.left = `${Math.max(MARGIN, Math.min(a.x, window.innerWidth - m.width - MARGIN))}px`;
        menu.style.top = `${Math.max(MARGIN, Math.min(a.y, window.innerHeight - m.height - MARGIN))}px`;
        items()[0]?.focus();
        const onEscape = (event: KeyboardEvent): void => {
            if (event.key !== 'Escape') return;
            // Esc chỉ đóng menu: hình vẫn được chọn, engine và ngăn kéo không nhận.
            event.preventDefault();
            event.stopImmediatePropagation();
            closeToChart();
        };
        const onOutside = (event: Event): void => {
            if (menu?.contains(event.target as Node) !== true) close();
        };
        const onScroll = (event: Event): void => {
            if (menu?.contains(event.target as Node) !== true) close();
        };
        document.addEventListener('keydown', onEscape, true);
        document.addEventListener('pointerdown', onOutside);
        document.addEventListener(OPEN_EVENT, close);
        document.addEventListener('scroll', onScroll, true);
        window.addEventListener('resize', close);
        onCleanup(() => {
            document.removeEventListener('keydown', onEscape, true);
            document.removeEventListener('pointerdown', onOutside);
            document.removeEventListener(OPEN_EVENT, close);
            document.removeEventListener('scroll', onScroll, true);
            window.removeEventListener('resize', close);
        });
    });

    const onKey = (event: KeyboardEvent): void => {
        // Như menu của APG: Tab rời menu (đóng nó) thay vì đi qua từng mục; tiêu điểm về khung biểu
        // đồ rồi Tab của trình duyệt đi tiếp từ đó.
        if (event.key === 'Tab') return closeToChart();
        const list = items();
        const i = list.indexOf(document.activeElement as HTMLButtonElement);
        const next =
            event.key === 'ArrowDown'
                ? (i + 1) % list.length
                : event.key === 'ArrowUp'
                  ? (i - 1 + list.length) % list.length
                  : event.key === 'Home'
                    ? 0
                    : event.key === 'End'
                      ? list.length - 1
                      : null;
        if (next === null || list.length === 0) return;
        event.preventDefault();
        list[next]!.focus();
    };

    return (
        <Show when={at()}>
            {(a) => (
                <Portal mount={(document.fullscreenElement as HTMLElement | null) ?? document.body}>
                    <div
                        ref={(el) => (menu = el)}
                        class="tool-flyout menu"
                        role="menu"
                        aria-label={props.t('menu.label')}
                        style={{ position: 'fixed', left: `${a().x}px`, top: `${a().y}px` }}
                        onKeyDown={onKey}
                        onContextMenu={(e) => e.preventDefault()}
                    >
                        <For each={a().sections.filter((s) => s.length > 0)}>
                            {(section, i) => (
                                <>
                                    <Show when={i() > 0}>
                                        <div class="menu-separator" role="separator" />
                                    </Show>
                                    <For each={section}>
                                        {(item) => (
                                            <button
                                                type="button"
                                                role={
                                                    item.checked === undefined
                                                        ? 'menuitem'
                                                        : 'menuitemcheckbox'
                                                }
                                                aria-checked={item.checked}
                                                // Mũi tên đi giữa các mục, không nằm trong thứ tự Tab.
                                                tabIndex={-1}
                                                class="flyout-item"
                                                disabled={item.disabled}
                                                onClick={() => {
                                                    act.activateOn(props.slot);
                                                    item.run();
                                                    closeToChart();
                                                }}
                                            >
                                                <Show when={item.checked !== undefined}>
                                                    <span class="menu-check" aria-hidden="true">
                                                        {item.checked ? '✓' : ''}
                                                    </span>
                                                </Show>
                                                {props.t(item.key)}
                                            </button>
                                        )}
                                    </For>
                                </>
                            )}
                        </For>
                    </div>
                </Portal>
            )}
        </Show>
    );
}
