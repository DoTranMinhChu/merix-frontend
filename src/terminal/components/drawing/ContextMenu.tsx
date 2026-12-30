/**
 * Menu chuột phải trên vùng vẽ và trục thời gian của một ô (trục giá: `settings/PriceScaleMenu`,
 * ô chọn theo vùng bấm). Dựa trên broker_intelligence
 * `components/DrawingContextMenu.tsx` (`750b1eb`); đã sửa: viết lại bằng Solid, chỉ giữ các mục của
 * 1c (bỏ gợi ý phím), thêm nhóm lại, bỏ nhóm và dán; mọi mục sửa hình đi qua `actions` của store
 * (kiểm `ready`). Vùng trống có mục bật tắt Khối lượng (1d), "Phát lại từ đây", "So sánh" và "Cài đặt
 * biểu đồ" (1e). Cảnh báo (6a): ở giá dưới chỗ bấm, hay trên hình. Trục thời gian mở menu ba mục.
 *
 * Phím, vị trí và cách đóng ở `MenuShell`: chỉ Esc, Tab và chọn mục trả tiêu điểm về khung biểu đồ;
 * lần bấm ra ngoài tự chuyển tiêu điểm, kéo về ô cũ sẽ chọn lại ô cũ. Chọn mục thì chọn ô của menu
 * trước, nên mục luôn tác động lên đúng ô của nó.
 */
import { For, Show, type JSX } from 'solid-js';
import type { ContextMenuEvent, Drawing, DrawingPatch } from '@merix/chart';
import { alertGeometry } from '@merix/analysis';
import type { Locale } from '@core/i18n';
import type { ChartCell } from '../../chartCell';
import { drawingLabel } from '../../drawings/label';
import type { TerminalKey, TerminalT } from '../../i18n';
import { formatNumber } from '../../i18n/numbers';
import type { DrawingStore } from '../../state/drawing';
import { MenuShell } from '../MenuShell';
import { isDaily } from '../tools/target';
import type { AlertDraft } from '../tools/types';

interface Item {
    readonly key: TerminalKey;
    readonly params?: Readonly<Record<string, string>>;
    readonly run: () => void;
    readonly disabled?: boolean;
    /** Có thì mục là `menuitemcheckbox` với trạng thái này. */
    readonly checked?: boolean;
}

/** Việc của trang cho các mục ngoài hình vẽ. */
export interface ChartMenus {
    goToDate(): void;
    compare?(): void;
    openSettings?(): void;
    /** Mở biểu mẫu cảnh báo với thứ dưới chỗ bấm. */
    alert?(draft: AlertDraft): void;
}

export interface ContextMenuProps {
    menus: ChartMenus;
    store: DrawingStore;
    /** Chỉ số ô của menu: chọn mục thì ô này thành ô đang chọn trước. */
    slot: number;
    cell: ChartCell;
    /** Khung biểu đồ của ô: toạ độ của sự kiện tính theo nó, đóng menu thì tiêu điểm về đó. */
    host: HTMLElement;
    t: TerminalT;
    locale: Locale;
    /** Khối lượng đang hiện trên ô không; bật tắt thì hiện lại, thêm hoặc gỡ nó. */
    volume: { on: boolean; toggle(): void };
    /** Phát lại từ nến (chỉ số từ 0) dưới chỗ bấm phải; không có thì không có mục này. */
    startReplay?(index: number): void;
    /** Ô có nến để phát lại; không thì mục "Phát lại từ đây" tắt. */
    replayReady?: boolean;
    /**
     * Lần bấm phải lên vùng vẽ hay trục thời gian mà menu này mở cho. Ô nghe engine và dựng một menu mới cho mỗi lần
     * bấm (chunk menu nạp chậm, có thể tới sau lần bấm).
     */
    request: ContextMenuEvent;
    /** Menu đã đóng: ô gỡ nó. */
    onClose(): void;
}

export function ContextMenu(props: ContextMenuProps): JSX.Element {
    const act = props.store.actions;
    const { alert } = props.menus;
    /** Ô chưa có nến thì không có mã hay giá nào để đặt cảnh báo. */
    const ref = alert && props.cell.barsRef();
    /** Chỉ hình có mức giá theo thời gian; hình khác không có mục này. */
    function drawingAlert(drawing: Drawing): Item[] {
        if (!alert || !ref) return [];
        const log = props.cell.chart.priceScale().effectiveMode() === 'logarithmic';
        const geometry = alertGeometry(drawing, log);
        if (!geometry) return [];
        const draft: AlertDraft = {
            kind: 'DRAWING',
            symbol: ref.symbol,
            priceBasis: ref.priceBasis,
            geometry,
            name: drawingLabel(drawing, props.locale),
            daily: isDaily(ref),
        };
        return [{ key: 'menu.alertDrawing', run: () => alert(draft) }];
    }
    /** Giá dưới chỗ bấm, khi bấm trong khung giá. */
    function priceAlert(y: number): Item[] {
        if (!alert || !ref) return [];
        const pane = props.cell.chart.paneRect('main');
        if (!pane || y < pane.y || y > pane.y + pane.height) return [];
        const price = props.cell.chart.priceScale().yToPrice(y - pane.y);
        // Mức đặt đúng là số đã hiện.
        const level = Math.round(price * 100) / 100;
        if (!(level > 0)) return [];
        const { symbol, priceBasis } = ref;
        return [
            {
                key: 'menu.alertAt',
                params: { price: formatNumber(level, props.locale, { precision: 2 }) },
                run: () => alert({ kind: 'PRICE', symbol, priceBasis, level }),
            },
        ];
    }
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
            drawingAlert(drawing),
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

    /**
     * `clientX`: chỗ bấm phải trên màn hình, để phát lại từ nến dưới nó. `y`: trong khung biểu đồ, để
     * đặt cảnh báo ở giá dưới nó.
     */
    const emptyItems = (clientX: number, y: number): Item[][] => {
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
            priceAlert(y),
            [{ key: 'menu.volume', run: () => props.volume.toggle(), checked: props.volume.on }],
            [
                ...(props.menus.compare
                    ? [{ key: 'menu.compare', run: () => props.menus.compare!() } as const]
                    : []),
                ...(props.menus.openSettings
                    ? [
                          {
                              key: 'menu.chartSettings',
                              run: () => props.menus.openSettings!(),
                          } as const,
                      ]
                    : []),
            ],
            [{ key: 'tool.clear', run: () => act.clearAll(), disabled: locked || empty }],
        ];
    };

    const timeItems = (): Item[][] => [
        [
            { key: 'timeMenu.reset', run: () => props.cell.chart.resetTimeScale() },
            { key: 'nav.goToDate', run: () => props.menus.goToDate() },
            { key: 'chart.goToRealtime', run: () => props.cell.toLatest() },
        ],
    ];

    // Chụp lúc dựng: menu sống ngắn, các mục đọc engine ngay khi engine vừa chọn hình.
    const e = props.request;
    const r = props.host.getBoundingClientRect();
    // Hình có thể đã mất trong lúc chunk menu đang tới: menu của vùng trống.
    const sections = (
        e.region === 'timeAxis'
            ? timeItems()
            : e.drawingId !== null && props.cell.chart.drawings().get(e.drawingId)
              ? drawingItems(e.drawingId)
              : emptyItems(r.left + e.x, e.y)
    ).filter((s) => s.length > 0);

    /** `refocus`: tiêu điểm đang trong menu sắp bị gỡ, trả về khung biểu đồ của ô. */
    const close = (refocus: boolean): void => {
        const host = props.host;
        props.onClose();
        if (refocus) host.focus();
    };

    return (
        <MenuShell
            at={{ x: r.left + e.x, y: r.top + e.y }}
            label={props.t('menu.label')}
            onClose={close}
        >
            <For each={sections}>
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
                                        item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'
                                    }
                                    aria-checked={item.checked}
                                    // Mũi tên đi giữa các mục, không nằm trong thứ tự Tab.
                                    tabIndex={-1}
                                    class="flyout-item"
                                    disabled={item.disabled}
                                    onClick={() => {
                                        act.activateOn(props.slot);
                                        // Đóng trước: hộp mà mục mở ra lấy khung
                                        // biểu đồ làm chỗ trả tiêu điểm, và không bị
                                        // giành tiêu điểm.
                                        close(true);
                                        item.run();
                                    }}
                                >
                                    <Show when={item.checked !== undefined}>
                                        <span class="menu-check" aria-hidden="true">
                                            {item.checked ? '✓' : ''}
                                        </span>
                                    </Show>
                                    {props.t(item.key, item.params)}
                                </button>
                            )}
                        </For>
                    </>
                )}
            </For>
        </MenuShell>
    );
}
