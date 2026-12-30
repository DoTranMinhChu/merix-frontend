/**
 * Thanh bên phải của terminal: mép kéo, bảng (danh mục theo dõi, hoặc một trang nạp chậm: cây đối
 * tượng, trình duyệt chỉ báo, cảnh báo, các trang của mã đang xem) và cột icon.
 * Viết bằng Solid theo cách broker_intelligence (`750b1eb`) dựng thanh bên: một trang mỗi lúc,
 * chọn từ cột icon; ngăn kéo theo mục "the sidebar as a drawer" của `styles.css`.
 *
 * Máy tính bảng và điện thoại (`isDrawerMode`): bảng là ngăn kéo phủ lên biểu đồ, mở đầu ở trạng
 * thái thu gọn. Mở/đóng ngăn kéo không được lưu (`setSidebar(patch, false)`); về màn rộng thì
 * thanh bên trở lại đúng trạng thái người dùng đã chọn ở đó.
 *
 * Điện thoại: trang của mã mở từ hàng thẻ phía trên biểu đồ (`symbol/page.ts`), nên không có thanh
 * tiêu đề và không giành tiêu điểm.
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
import { LazyIndicatorBrowser as IndicatorBrowser, LazyPanel, OnArrive } from './LazyPanel';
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
    /** Hộp cài đặt chỉ báo của trang: bánh răng của cây đối tượng (task 9) mở qua đây (PF6). */
    settings?: SettingsChannel;
    /** Số đọc chỉ báo của ô đang chọn: cây đối tượng nêu lỗi lúc chạy. */
    readings?: readonly IndicatorReading[];
    /** Mở trình soạn công thức; không có thì trình duyệt chỉ báo không có nút soạn. */
    onEdit?(target: EditorTarget): void;
    /** Danh mục theo dõi của trang, dùng chung với bảng lọc mã. */
    lists: WatchlistStore;
    /** Số liệu của mã đang xem. */
    about: SymbolAbout;
    /** Ngăn của mã đã dựng xong lần đầu (chunk của nó đã tới). */
    onSymbolPage?(): void;
    /** Trang cảnh báo. `onPicked` gọi khi nó mở một mã, `onFail` khi nó không tải được. */
    alerts?(on: { onPicked(): void; onFail(): void }): JSX.Element;
}

// Cây đối tượng luôn nạp chậm: chunk riêng, tải lần đầu mở trang (ngân sách tải của `/asset`).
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
    indicators: 'widget.indicators',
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
    // Giá cho các dòng của danh mục đang mở. Không mở thì không tải.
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
    // Điện thoại: ngăn kéo là trang "Theo dõi" toàn màn hình, mở từ thanh thẻ (`phone.css`).
    const phone = () => props.mode() === 'phone';
    /** Ngăn kéo phủ lên biểu đồ, có nền tối; của điện thoại thì thanh thẻ bên dưới vẫn dùng được. */
    const modal = () => drawer() && !phone();
    /** Trang của mã trên điện thoại: hàng thẻ của trang điều khiển nó. */
    const tabbed = () => phone() && symbolPage() !== undefined;
    // Trạng thái thu gọn ở màn rộng, chọn ở đây hay ở trang khác; ngăn kéo không chạm tới nó.
    let docked = props.ws.sidebar.collapsed;
    createEffect(
        on(drawer, (isDrawer, was) => {
            if (isDrawer) props.actions.setSidebar({ collapsed: true }, false);
            else if (was) props.actions.setSidebar({ collapsed: docked }, false);
        }),
    );
    createEffect(
        on(
            () => sb().collapsed,
            (collapsed) => {
                if (!drawer()) docked = collapsed;
            },
        ),
    );
    // Trang "Phiên" chỉ có trên điện thoại; nơi khác nó nằm dưới dự báo.
    createEffect(() => {
        if (!phone() && sb().page === 'sessions')
            props.actions.setSidebar({ page: 'forecast' }, false);
    });

    const set = (patch: Partial<SidebarState>) => props.actions.setSidebar(patch, !drawer());
    const close = () => set({ collapsed: true });
    // Một lần tải hỏng không phải lựa chọn của người dùng: không lưu. Điện thoại thì về biểu đồ, vì danh
    // mục theo dõi ở đó che cả màn hình.
    const fallBack = () =>
        props.actions.setSidebar(phone() ? { collapsed: true } : { page: 'watchlist' }, false);
    // Nút cột icon đã mở ngăn kéo, giữ tường minh: chạm trên iPad không đặt tiêu điểm lên nút, nên
    // `document.activeElement` lúc mở chỉ là `body`.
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
                                            // Ngăn kéo máy tính bảng che biểu đồ nên đóng lại; thẻ
                                            // của điện thoại thì ở yên để đi tiếp trong danh sách.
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
                            <Match when={page() === 'indicators'}>
                                <LazyPanel onFail={fallBack} notices={props.notices}>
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
                onToggle={(button) => {
                    opener = button;
                    set({ collapsed: !sb().collapsed });
                }}
            />
        </>
    );
}
