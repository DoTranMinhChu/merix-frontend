/**
 * Thanh bên phải của terminal: mép kéo, bảng (danh mục theo dõi, chi tiết mã, hoặc cây đối tượng,
 * trình duyệt chỉ báo và cảnh báo nạp chậm) và cột icon.
 * Viết bằng Solid theo cách broker_intelligence (`750b1eb`) dựng thanh bên: một trang mỗi lúc,
 * chọn từ cột icon; ngăn kéo theo mục "the sidebar as a drawer" của `styles.css`.
 *
 * Máy tính bảng và điện thoại (`isDrawerMode`): bảng là ngăn kéo phủ lên biểu đồ, mở đầu ở trạng
 * thái thu gọn. Mở/đóng ngăn kéo không được lưu (`setSidebar(patch, false)`); về màn rộng thì
 * thanh bên trở lại đúng trạng thái người dùng đã chọn ở đó.
 */
import { baseTimeframe } from '@merix/market';
import {
    createEffect,
    lazy,
    Match,
    on,
    onCleanup,
    Show,
    Switch,
    type Accessor,
    type JSX,
} from 'solid-js';
import type { Locale } from '@core/i18n';
import { terminalT, type TerminalKey } from '../i18n';
import type { IndicatorReading } from '../indicators/layer';
import { indicatorName } from '../indicators/resolve';
import type { DrawingStore } from '../state/drawing';
import { applySetWithUndo, removeWithUndo, type SettingsChannel } from '../state/indicators';
import type { NoticeStore } from '../state/notices';
import { createQuoteStore, type WatchlistStore } from '../state/watchlists';
import { removeComparisonWithUndo, type WorkspaceActions } from '../state/workspace';
import { isDrawerMode, type LayoutMode } from '../workspace/layout-mode';
import type { SidebarPage, SidebarState, TerminalWorkspace } from '../workspace/storage';
import type { EditorTarget } from './editor/EditorPanel';
import { Icon } from './icons';
import {
    LazyIndicatorBrowser as IndicatorBrowser,
    LazyPanel,
    LazySymbolInfo as SymbolInfo,
} from './LazyPanel';
import { Resizer } from './Resizer';
import { Watchlist } from './Watchlist';
import { WidgetBar } from './WidgetBar';

export interface SidebarProps {
    ws: TerminalWorkspace;
    actions: WorkspaceActions;
    locale: Locale;
    mode: Accessor<LayoutMode>;
    storage: Storage | null;
    drawing: DrawingStore;
    notices: Pick<NoticeStore, 'push'>;
    /** Hộp cài đặt chỉ báo của trang: bánh răng của cây đối tượng (task 9) mở qua đây (PF6). */
    settings?: SettingsChannel;
    /** Số đọc chỉ báo của ô đang chọn: cây đối tượng nêu lỗi lúc chạy. */
    readings?: readonly IndicatorReading[];
    /** Mở trình soạn công thức; không có thì trình duyệt chỉ báo không có nút soạn. */
    onEdit?(target: EditorTarget): void;
    /** Danh mục theo dõi của trang, dùng chung với bảng lọc mã. */
    lists: WatchlistStore;
    /** Trang cảnh báo. `onPicked` gọi khi nó mở một mã, `onFail` khi nó không tải được. */
    alerts?(on: { onPicked(): void; onFail(): void }): JSX.Element;
}

// Cây đối tượng luôn nạp chậm: chunk riêng, tải lần đầu mở trang (ngân sách tải của `/chart`).
const ObjectTree = lazy(() =>
    import('./drawing/ObjectTree').then((m) => ({ default: m.ObjectTree })),
);

const TITLES: Record<SidebarPage, TerminalKey> = {
    watchlist: 'widget.watchlist',
    details: 'widget.details',
    objects: 'widget.objects',
    indicators: 'widget.indicators',
    alerts: 'widget.alerts',
};

export function Sidebar(props: SidebarProps): JSX.Element {
    const tt = terminalT(props.locale);
    const { lists } = props;
    const quotes = createQuoteStore();
    const symbol = () => props.ws.slots[props.ws.activeSlot]!.symbol;
    // Giá cho các dòng của danh mục đang mở, và cho mã đang xem (trang chi tiết).
    // Thu gọn thì không tải; mở ra mới hỏi các mã chưa có giá.
    quotes.watch(
        () => {
            const list = lists.state.lists[lists.state.active];
            return [...(list?.symbols ?? []), symbol()];
        },
        () => !props.ws.sidebar.collapsed,
    );

    const sb = () => props.ws.sidebar;
    const drawer = () => isDrawerMode(props.mode());
    // Điện thoại: ngăn kéo là trang "Theo dõi" toàn màn hình, mở từ thanh thẻ (`phone.css`).
    const phone = () => props.mode() === 'phone';
    // Trạng thái thu gọn người dùng chọn ở màn rộng; ngăn kéo không chạm tới nó.
    let docked = props.ws.sidebar.collapsed;
    createEffect(
        on(drawer, (isDrawer, was) => {
            if (isDrawer) props.actions.setSidebar({ collapsed: true }, false);
            else if (was) props.actions.setSidebar({ collapsed: docked }, false);
        }),
    );

    const set = (patch: Partial<SidebarState>) => {
        if (!drawer() && patch.collapsed !== undefined) docked = patch.collapsed;
        props.actions.setSidebar(patch, !drawer());
    };
    const close = () => set({ collapsed: true });
    // Nút cột icon đã mở ngăn kéo, giữ tường minh: chạm trên iPad không đặt tiêu điểm lên nút, nên
    // `document.activeElement` lúc mở chỉ là `body`.
    let opener: HTMLElement | null = null;
    const onPage = (page: SidebarPage, button: HTMLElement) => {
        opener = button;
        set(
            !sb().collapsed && sb().page === page
                ? { collapsed: true }
                : { page, collapsed: false },
        );
    };

    // Ngăn kéo: chọn một mã thì đóng, để thấy biểu đồ vừa đổi.
    const actions: WorkspaceActions = {
        ...props.actions,
        setSymbol: (index, s) => {
            props.actions.setSymbol(index, s);
            if (drawer()) close();
        },
    };

    // Esc đóng ngăn kéo, trừ khi một ô bên trong (menu, ô tìm, ô tên) đã nhận nó (`defaultPrevented`).
    const onEscape = (event: KeyboardEvent) => {
        if (event.key === 'Escape' && !event.defaultPrevented && drawer() && !sb().collapsed)
            close();
    };
    document.addEventListener('keydown', onEscape);
    onCleanup(() => document.removeEventListener('keydown', onEscape));

    // Tiêu điểm như ngăn "Thêm": mở thì vào ngăn kéo; đóng (✕, Esc, chọn mã) thì về nút đã mở nó.
    // Điện thoại là thẻ "Theo dõi", vì chạm thường không đặt tiêu điểm lên nút.
    let panel: HTMLElement | undefined;
    createEffect(
        on(
            () => drawer() && !sb().collapsed,
            (open, was) => {
                if (open) panel?.focus();
                else if (
                    was &&
                    (!document.activeElement || document.activeElement === document.body)
                ) {
                    // Chỉ khi tiêu điểm đã rơi theo ngăn kéo: bấm sang thẻ khác thì để nó ở đó.
                    const back = phone()
                        ? document.querySelector<HTMLElement>(
                              '.mobile-tab-bar [data-tab="watchlist"]',
                          )
                        : opener;
                    back?.focus();
                }
            },
            { defer: true },
        ),
    );

    const title = () => tt(TITLES[sb().page]);

    // Chỉ báo của ô đang chọn cho cây đối tượng: gỡ có hoàn tác và bánh răng dùng chung với chú
    // giải (PF6).
    const listOf = (slot: number) => () => props.ws.slots[slot]!.indicators;
    const list = () => listOf(props.ws.activeSlot)();
    const indicators = {
        get list() {
            return list();
        },
        get readings() {
            return props.readings;
        },
        locale: props.locale,
        onToggle: (id: string) =>
            props.actions.updateIndicator(props.ws.activeSlot, id, {
                hidden: list().find((each) => each.id === id)?.hidden ? undefined : true,
            }),
        onSettings: (id: string, opener: HTMLElement) => {
            // Ngăn kéo máy tính bảng phủ lên đúng chỗ hộp cài đặt (mép phải ô): đóng nó trước,
            // như khi chọn mã. Hộp đóng thì tiêu điểm về biểu đồ (nút đã mở không còn).
            if (drawer()) close();
            props.settings?.set({ slot: props.ws.activeSlot, id, opener });
        },
        onRemove: (id: string) => {
            // Chốt ô lúc gỡ: đổi ô rồi mới bấm hoàn tác vẫn trả về đúng ô đó, đọc đúng danh sách đó.
            const slot = props.ws.activeSlot;
            const inst = list().find((each) => each.id === id);
            if (inst)
                removeWithUndo(
                    props.actions,
                    props.notices,
                    slot,
                    id,
                    indicatorName(inst, props.locale, tt),
                    listOf(slot),
                );
        },
    };
    // Mã so sánh của ô đang chọn: gỡ có hoàn tác như chú giải.
    const compare = {
        get symbol() {
            return symbol();
        },
        get list() {
            return props.ws.slots[props.ws.activeSlot]!.compare;
        },
        onToggle: (code: string) => props.actions.toggleComparisonHidden(props.ws.activeSlot, code),
        onRemove: (code: string) => {
            // Chốt ô lúc gỡ, như chỉ báo: hoàn tác trả về đúng ô đó.
            const slot = props.ws.activeSlot;
            removeComparisonWithUndo(
                props.actions,
                props.notices,
                slot,
                code,
                () => props.ws.slots[slot]!.compare,
            );
        },
    };

    return (
        <>
            <Show when={drawer() && !sb().collapsed}>
                <div class="sidebar-backdrop" onClick={close} />
            </Show>
            <Show when={!drawer() && !sb().collapsed}>
                <Resizer
                    size={sb().width}
                    label={tt('sidebar.resize')}
                    onResize={(width, persist) => props.actions.setSidebar({ width }, persist)}
                />
            </Show>
            <Show when={!sb().collapsed}>
                <aside
                    ref={(el) => (panel = el)}
                    class="sidebar"
                    classList={{ drawer: drawer() }}
                    style={{ '--sidebar-shown': `${sb().width}px` }}
                    role={drawer() ? 'dialog' : undefined}
                    tabIndex={drawer() ? -1 : undefined}
                    aria-label={title()}
                >
                    <Show when={drawer()}>
                        <div class="drawer-bar">
                            <span class="drawer-title">{title()}</span>
                            <button
                                type="button"
                                class="drawer-close"
                                title={tt(phone() ? 'phone.back' : 'drawer.close')}
                                aria-label={tt(phone() ? 'phone.back' : 'drawer.close')}
                                onClick={close}
                            >
                                <Icon name="close" />
                            </button>
                        </div>
                    </Show>
                    <div class="sidebar-page">
                        <Switch
                            fallback={
                                <Watchlist
                                    lists={lists}
                                    quotes={quotes}
                                    ws={props.ws}
                                    actions={actions}
                                    locale={props.locale}
                                    mode={props.mode}
                                    notices={props.notices}
                                />
                            }
                        >
                            <Match when={sb().page === 'details'}>
                                <LazyPanel
                                    onFail={() => set({ page: 'watchlist' })}
                                    notices={props.notices}
                                >
                                    <SymbolInfo
                                        symbol={symbol()}
                                        quote={quotes.quote(symbol())}
                                        locale={props.locale}
                                    />
                                </LazyPanel>
                            </Match>
                            <Match when={sb().page === 'objects'}>
                                <LazyPanel
                                    onFail={() => set({ page: 'watchlist' })}
                                    notices={props.notices}
                                >
                                    <ObjectTree
                                        store={props.drawing}
                                        t={tt}
                                        locale={props.locale}
                                        timeframe={baseTimeframe(
                                            props.ws.slots[props.ws.activeSlot]!.timeframe,
                                        )}
                                        indicators={indicators}
                                        compare={compare}
                                    />
                                </LazyPanel>
                            </Match>
                            <Match when={sb().page === 'indicators'}>
                                <LazyPanel
                                    onFail={() => set({ page: 'watchlist' })}
                                    notices={props.notices}
                                >
                                    <IndicatorBrowser
                                        variant="panel"
                                        indicators={props.ws.slots[props.ws.activeSlot]!.indicators}
                                        onAdd={(defId) =>
                                            props.actions.addIndicator(props.ws.activeSlot, defId)
                                        }
                                        onApplySet={(list, name) =>
                                            applySetWithUndo(
                                                props,
                                                props.notices,
                                                props.ws.activeSlot,
                                                list,
                                                name,
                                            )
                                        }
                                        onEdit={props.onEdit}
                                        // Esc: ngăn kéo thì đóng; thanh bên cố định thì ở yên.
                                        onClose={() => drawer() && close()}
                                        storage={props.storage}
                                        notices={props.notices}
                                        t={tt}
                                        locale={props.locale}
                                    />
                                </LazyPanel>
                            </Match>
                            <Match when={sb().page === 'alerts'}>
                                {props.alerts?.({
                                    onPicked: () => drawer() && close(),
                                    onFail: () => set({ page: 'watchlist' }),
                                })}
                            </Match>
                        </Switch>
                    </div>
                </aside>
            </Show>
            <WidgetBar
                page={sb().page}
                collapsed={sb().collapsed}
                locale={props.locale}
                onPage={onPage}
                onToggle={(button) => {
                    opener = button;
                    set({ collapsed: !sb().collapsed });
                }}
            />
        </>
    );
}
