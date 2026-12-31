/**
 * Màn hẹp (`isDrawerMode`): bảng là ngăn kéo phủ lên biểu đồ, bắt đầu ở trạng thái thu gọn. Mở/đóng
 * ngăn kéo không được lưu (`setSidebar(patch, false)`), nên về màn rộng thì thanh bên trở lại trạng
 * thái đã chọn ở đó.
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
import { removeWithUndo, type SettingsChannel } from '../state/indicators';
import type { NoticeStore } from '../state/notices';
import { createQuoteStore, type WatchlistStore } from '../state/watchlists';
import { removeComparisonWithUndo, type WorkspaceActions } from '../state/workspace';
import { isDrawerMode, type LayoutMode } from '../workspace/layout-mode';
import {
    isSymbolPage,
    type SidebarPage,
    type SidebarState,
    type SymbolPage,
    type TerminalWorkspace,
} from '../workspace/storage';
import { trapTab } from './dialogFocus';
import type { EditorTarget } from './editor/EditorPanel';
import { Icon } from './icons';
import { LazyPanel, OnArrive } from './LazyPanel';
import { Resizer } from './Resizer';
import type { SymbolAbout } from './symbol/overview';
import { WidgetBar } from './WidgetBar';

export interface SidebarProps {
    ws: TerminalWorkspace;
    actions: WorkspaceActions;
    locale: Locale;
    mode: Accessor<LayoutMode>;
    storage: Storage | null;
    drawing: DrawingStore;
    notices: Pick<NoticeStore, 'push'>;
    settings?: SettingsChannel;
    /** Của ô đang chọn: cây đối tượng nêu lỗi lúc chạy. */
    readings?: readonly IndicatorReading[];
    /** Không có thì trình duyệt chỉ báo không có nút soạn. */
    onEdit?(target: EditorTarget): void;
    lists: WatchlistStore;
    about: SymbolAbout;
    /** Ngăn của mã đã dựng xong lần đầu (chunk của nó đã tới). */
    onSymbolPage?(): void;
    /** `onPicked` gọi khi trang cảnh báo mở một mã, `onFail` khi nó không tải được. */
    alerts?(on: { onPicked(): void; onFail(): void }): JSX.Element;
}

// Nạp chậm: tải lần đầu mở trang.
const ObjectTree = lazy(() =>
    import('./drawing/ObjectTree').then((m) => ({ default: m.ObjectTree })),
);

const Watchlist = lazy(() => import('./Watchlist').then((m) => ({ default: m.Watchlist })));

const SymbolPanels = lazy(() =>
    import('./symbol/SymbolPanels').then((m) => ({ default: m.SymbolPanels })),
);

const STOPS =
    'a[href], button:not([disabled], [tabindex="-1"]), input:not([disabled], [hidden]), select, textarea, [tabindex="0"]';

const TITLES: Record<SidebarPage, TerminalKey> = {
    watchlist: 'widget.watchlist',
    objects: 'widget.objects',
    alerts: 'widget.alerts',
    forecast: 'widget.forecast',
    sessions: 'widget.forecast',
    news: 'widget.news',
    peers: 'widget.peers',
};

export function Sidebar(props: SidebarProps): JSX.Element {
    const tt = terminalT(props.locale);
    const { lists } = props;
    const quotes = createQuoteStore();
    const symbol = () => props.ws.slots[props.ws.activeSlot]!.symbol;
    // Danh mục không mở thì không tải giá.
    quotes.watch(
        () => lists.state.lists[lists.state.active]?.symbols ?? [],
        () => !props.ws.sidebar.collapsed && page() === 'watchlist',
    );

    const sb = () => props.ws.sidebar;
    const page = (): SidebarPage => {
        const { page } = props.ws.sidebar;
        return props.about.lacks(page) ? 'forecast' : page;
    };
    const symbolPage = (): SymbolPage | undefined => {
        const now = page();
        return isSymbolPage(now) ? now : undefined;
    };
    const drawer = () => isDrawerMode(props.mode());
    // Ngăn kéo là trang "Theo dõi" toàn màn hình, mở từ thanh thẻ (`phone.css`).
    const phone = () => props.mode() === 'phone';
    /** Có nền tối; ở điện thoại thì thanh thẻ bên dưới vẫn dùng được. */
    const modal = () => drawer() && !phone();
    const tabbed = () => phone() && symbolPage() !== undefined;
    createEffect(
        on(drawer, (isDrawer, was) => {
            if (isDrawer) props.actions.setSidebar({ collapsed: true }, false);
            else if (was) props.actions.dockSidebar();
        }),
    );
    // Trang "Phiên" chỉ có trên điện thoại; nơi khác nó nằm dưới dự báo.
    createEffect(() => {
        if (!phone() && sb().page === 'sessions')
            props.actions.setSidebar({ page: 'forecast' }, false);
    });

    const set = (patch: Partial<SidebarState>) => props.actions.setSidebar(patch, !drawer());
    const close = () => set({ collapsed: true });
    // Một lần tải hỏng không phải lựa chọn của người dùng: không lưu. Điện thoại thì về biểu đồ, vì
    // danh mục theo dõi ở đó che cả màn hình.
    const fallBack = () =>
        props.actions.setSidebar(phone() ? { collapsed: true } : { page: 'watchlist' }, false);
    // Giữ tường minh: chạm trên iPad không đặt tiêu điểm lên nút, nên `document.activeElement` lúc
    // mở chỉ là `body`.
    let opener: HTMLElement | null = null;
    const onPage = (next: SidebarPage, button: HTMLElement) => {
        opener = button;
        set(
            !sb().collapsed && page() === next
                ? { collapsed: true }
                : { page: next, collapsed: false },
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

    // Trừ khi một ô bên trong (menu, ô tìm, ô tên) đã nhận Esc (`defaultPrevented`).
    const onEscape = (event: KeyboardEvent) => {
        if (event.key === 'Escape' && !event.defaultPrevented && drawer() && !sb().collapsed)
            close();
    };
    document.addEventListener('keydown', onEscape);
    onCleanup(() => document.removeEventListener('keydown', onEscape));

    // Mở thì tiêu điểm vào ngăn kéo; đóng thì về nút đã mở nó. Điện thoại là thẻ "Theo dõi", vì
    // chạm thường không đặt tiêu điểm lên nút.
    let panel: HTMLElement | undefined;
    createEffect(
        on(
            () => drawer() && !sb().collapsed && !tabbed(),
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

    const title = () => tt(TITLES[page()]);

    // Gỡ có hoàn tác và bánh răng dùng chung với chú giải.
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
            // Ngăn kéo phủ lên đúng chỗ hộp cài đặt: đóng nó trước. Hộp đóng thì tiêu điểm về biểu
            // đồ (nút đã mở không còn).
            if (drawer()) close();
            props.settings?.set({ slot: props.ws.activeSlot, id, opener });
        },
        onRemove: (id: string) => {
            // Chốt ô lúc gỡ: đổi ô rồi mới bấm hoàn tác vẫn trả về đúng ô đó.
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
    // Gỡ có hoàn tác như chú giải.
    const compare = {
        get symbol() {
            return symbol();
        },
        get list() {
            return props.ws.slots[props.ws.activeSlot]!.compare;
        },
        onToggle: (code: string) => props.actions.toggleComparisonHidden(props.ws.activeSlot, code),
        onRemove: (code: string) => {
            // Chốt ô lúc gỡ, như chỉ báo.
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
                    role={tabbed() ? 'tabpanel' : drawer() ? 'dialog' : undefined}
                    tabIndex={drawer() ? -1 : undefined}
                    aria-modal={modal() ? 'true' : undefined}
                    aria-label={title()}
                    onKeyDown={(event) => {
                        // Phím từ một menu mở trong ngăn cũng nổi lên tới đây: nó đã tự lo.
                        if (event.key === 'Tab' && modal() && !event.defaultPrevented)
                            trapTab(event, panel!, STOPS);
                    }}
                >
                    <Show when={drawer() && !tabbed()}>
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
                                <LazyPanel
                                    onFail={() =>
                                        props.actions.setSidebar({ collapsed: true }, false)
                                    }
                                    notices={props.notices}
                                >
                                    <Watchlist
                                        lists={lists}
                                        quotes={quotes}
                                        ws={props.ws}
                                        actions={actions}
                                        locale={props.locale}
                                        mode={props.mode}
                                        notices={props.notices}
                                    />
                                </LazyPanel>
                            }
                        >
                            <Match when={symbolPage()}>
                                {(shown) => (
                                    <LazyPanel onFail={fallBack} notices={props.notices}>
                                        <SymbolPanels
                                            page={shown()}
                                            about={props.about}
                                            locale={props.locale}
                                            phone={phone()}
                                            // Ngăn kéo che biểu đồ nên đóng lại; thẻ của điện thoại
                                            // thì ở yên để đi tiếp trong danh sách.
                                            onSymbol={(s) =>
                                                (phone() ? props.actions : actions).setSymbol(
                                                    props.ws.activeSlot,
                                                    s,
                                                )
                                            }
                                        />
                                        <OnArrive run={() => props.onSymbolPage?.()} />
                                    </LazyPanel>
                                )}
                            </Match>
                            <Match when={page() === 'objects'}>
                                <LazyPanel onFail={fallBack} notices={props.notices}>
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
                            <Match when={page() === 'alerts'}>
                                {props.alerts?.({
                                    onPicked: () => drawer() && close(),
                                    onFail: fallBack,
                                })}
                            </Match>
                        </Switch>
                    </div>
                </aside>
            </Show>
            <WidgetBar
                page={page()}
                lacks={props.about.lacks}
                collapsed={sb().collapsed}
                locale={props.locale}
                onPage={onPage}
            />
        </>
    );
}
