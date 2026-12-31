/**
 * Gốc của terminal trên `/asset/[symbol]` (hay trong một trang khác, xem `mount.ts`): đọc không gian
 * làm việc đã lưu, đưa mã được giao vào ô đang chọn, rồi dựng thanh công cụ vẽ bên trái, lưới ô và thanh bên phải. Store vẽ và phím tắt vẽ là của
 * cả trang. Kho trình duyệt hỏng hay bị chặn thì chạy trong bộ nhớ.
 *
 * Điện thoại: thanh trên rút gọn, một engine (ô đang chọn), thanh thẻ "Theo dõi / Biểu đồ / Chỉ báo /
 * Thêm". Trang "Theo dõi" chính là thanh bên ở dạng ngăn kéo, phủ toàn màn hình (`phone.css`): thẻ
 * đang mở suy ra từ trạng thái thanh bên và các ngăn, không lưu riêng. Thẻ "Chỉ báo" mở trình duyệt
 * chỉ báo trong một ngăn kéo cùng kiểu "Thêm"; vẽ qua nút bút trên ô: bảng công cụ cũng vậy. Mỗi lúc
 * một ngăn, Back đóng nó.
 *
 * Trình duyệt chỉ báo (luôn nạp chậm) mở thành hộp thoại cho ô đang chọn, từ nút "Chỉ báo" của thanh
 * trên hay Alt+I; trên điện thoại Alt+I mở ngăn của thẻ "Chỉ báo".
 *
 * Bàn phím: một trình nghe ở `document`, bảng phím ở `shortcuts/registry`, phím người dùng đổi ở
 * `merix.shortcuts`. Gõ chữ trên biểu đồ mở ô tìm mã, gõ số mở ô nhập khung.
 *
 * Cửa sổ dữ liệu (Alt+D), trình soạn công thức, lọc mã và kiểm thử ở bảng dưới lưới, cảnh báo ở thanh
 * bên; trên điện thoại mỗi thứ là một ngăn mở từ "Thêm". Chụp, chép ảnh và xuất CSV làm trên ô đang chọn; mã của chúng nạp khi dùng.
 *
 * Chỉ báo do người dùng viết: host chạy chúng chỉ nạp khi có ô dùng, sau khi nến đã hiện.
 */
import {
    createEffect,
    createMemo,
    createSignal,
    lazy,
    on,
    onCleanup,
    Show,
    type JSX,
} from 'solid-js';
import { unwrap } from 'solid-js/store';
import { localePath, type Locale } from '@core/i18n';
import { SYNC_EVENT } from '../../account/announce';
import { keepNews, leftBehind, reloadPage, takeEarlyEvents } from '../../account/boot';
import type { SyncEvent } from '../../account/sync';
import { createFreshnessWatch } from '../data/freshness';
import { clearDailyHistory, fetchAdjustments, getMarket } from '../data/merixBars';
import { createDrawingDocs } from '../drawings/docs';
import { terminalT, type TerminalKey } from '../i18n';
import {
    MAX_INDICATORS,
    newInstance,
    type IndicatorInstance,
    type WantedIndicator,
} from '../indicators/instance';
import { indicatorName } from '../indicators/resolve';
import type { Workbench } from '../formula/protocol';
import { isUserDefId, userInfo, type DefId } from '../indicators/user';
import { bindKeyboard, type ChartActions } from '../shortcuts/keyboard';
import {
    keysFor,
    loadShortcutOverrides,
    saveShortcutOverrides,
    type ShortcutOverrides,
} from '../shortcuts/overrides';
import type { ShortcutId } from '../shortcuts/registry';
import { createDrawingStore } from '../state/drawing';
import { applySetWithUndo, createSettingsChannel, fromLink } from '../state/indicators';
import { createNotices, type NoticeAction, type NoticeStore } from '../state/notices';
import { createUserIndicators } from '../state/userIndicators';
import { createWatchlistStore, type WatchlistStore } from '../state/watchlists';
import { createWorkspaceStore, noticeNewer } from '../state/workspace';
import {
    currentLayoutMode,
    isDrawerMode,
    watchLayoutMode,
    type LayoutMode,
} from '../workspace/layout-mode';
import { ChartLink } from '../workspace/link';
import type { ViewRange } from '../workspace/share';
import {
    ASSET_CHART_KEY,
    DEFAULT_PANEL_HEIGHT,
    fromAssetChart,
    isSymbolPage,
    openSymbol,
    readWorkspace,
    setLayout,
    SYNC_AXES,
    type ChartSettingsDefaults,
    type ChartSlot,
    type SymbolPage,
    WORKSPACE_KEY,
    type PanelTab,
    type TerminalWorkspace,
} from '../workspace/storage';
import { browserStorage } from '../workspace/watchlists';
import type { ActiveReading, CellView, CellViews } from './ChartCell';
import type { ChartCell } from '../chartCell';
import { ChartGrid } from './ChartGrid';
import { DrawingRail } from './drawing/DrawingRail';
import type { EditorChart, EditorRequest, EditorTarget } from './editor/EditorPanel';
import { LazyIndicatorBrowser as IndicatorBrowser, LazyPanel } from './LazyPanel';
import { MobileTabBar, type PhoneTab } from './MobileTabBar';
import { focusBack } from './dialogFocus';
import { holdKeys } from './holdKeys';
import { closeOnBack, MoreDrawer } from './MoreDrawer';
import { NoticeRegion } from './NoticeRegion';
import { Sidebar } from './Sidebar';
import { createSymbolAbout, type SymbolAbout, type SymbolSeed } from './symbol/overview';
import type { AlertDraft, OpenTool, ToolAsks, ToolKind, ToolTarget } from './tools/types';
import {
    ActionButton,
    barAction,
    FullscreenButton,
    LayoutMenu,
    MORE_ACTIONS,
    SeriesTypeMenu,
    TemplatesControl,
    TopBar,
    UiScaleMenu,
    type BarTools,
    type PopoverApi,
} from './TopBar';

let shareCode: typeof import('../workspace/share') | undefined;
/** `undefined` khi không tải được. `mount.ts` gọi trước khi gắn, nếu địa chỉ có `#view=`. */
export const loadShare = async () =>
    (shareCode ??= await import('../workspace/share').catch((error: unknown) => {
        console.error(error);
        return undefined;
    }));
const LinkPrompt = lazy(() => import('./LinkPrompt').then((m) => ({ default: m.LinkPrompt })));
// Hộp phím tắt (tải lần đầu bấm `?`), bảng lệnh (Ctrl/Cmd+K, cả danh sách lệnh nằm trong chunk)
// và hộp "Cài đặt biểu đồ": mỗi thứ một chunk riêng, tải lần đầu mở.
const ShortcutHelp = lazy(() =>
    import('./ShortcutHelp').then((m) => ({ default: m.ShortcutHelp })),
);
const CommandPalette = lazy(() =>
    import('./CommandPalette').then((m) => ({ default: m.CommandPaletteHost })),
);
const ChartSettings = lazy(() =>
    import('./settings/ChartSettings').then((m) => ({ default: m.ChartSettingsHost })),
);
// Bảng dưới, cửa sổ dữ liệu và trình soạn công thức cũng nạp chậm.
const BottomPanel = lazy(() =>
    import('./panel/BottomPanel').then((m) => ({ default: m.BottomPanel })),
);
const TabbedPanel = lazy(() =>
    import('./panel/BottomPanel').then((m) => ({ default: m.TabbedPanel })),
);
const EditorPanel = lazy(() =>
    import('./editor/EditorPanel').then((m) => ({ default: m.EditorPanel })),
);
const DataWindow = lazy(() =>
    import('./panel/DataWindow').then((m) => ({ default: m.DataWindow })),
);
const Tools = lazy(() => import('./tools/Tools').then((m) => ({ default: m.Tools })));
// Bảng công cụ của điện thoại luôn nạp chậm: chunk riêng, tải lần đầu bấm nút bút.
const DrawingPalette = lazy(() =>
    import('./drawing/DrawingPalette').then((m) => ({ default: m.DrawingPalette })),
);

/** Chờ chunk câu báo đồng bộ nhiều nhất chừng này trước khi hiện câu chung. */
const SYNC_NOTICE_MS = 5000;
/** Hai thẻ của ngăn soạn công thức trên điện thoại. */
const FORMULA_TABS = ['editor', 'results'] as const satisfies readonly PanelTab[];
const isFormulaTab = (tab: PanelTab): tab is (typeof FORMULA_TABS)[number] =>
    tab === 'editor' || tab === 'results';
const isTool = (id: string | undefined): id is ToolKind => id === 'tester' || id === 'alerts';

/** Không gian làm việc khi nằm trong trang khác: một ô, các bảng đóng, còn lại như người dùng đã chọn. */
const embedded = (ws: TerminalWorkspace): TerminalWorkspace => ({
    ...setLayout(ws, 'single'),
    sidebar: { ...ws.sidebar, collapsed: true },
    panel: { ...ws.panel, open: false },
});

/** Thứ đang chiếm chỗ biểu đồ; `null` là một trang khác của terminal. */
export type PageView = 'chart' | SymbolPage | null;

/** Những gì trang chứa terminal cần để giữ dãy số, tiêu đề và hàng thẻ khớp với ô đang chọn. */
export interface PageContext {
    about: SymbolAbout;
    mode(): LayoutMode;
    view(): PageView;
    open(view: NonNullable<PageView>): void;
    /** Ngăn bên phải đã có nội dung, hay sẽ không có trang nào của mã. */
    panelReady(): boolean;
    lists: WatchlistStore;
    notices: Pick<NoticeStore, 'push'>;
    /** Nơi chạy công thức của người dùng, nạp lần đầu được hỏi. */
    loadHost(): Promise<Workbench>;
    /** Chỉ báo của ô đang chọn, trừ những cái trang này cho hiện tạm. */
    indicators(): readonly IndicatorInstance[];
    locale: Locale;
}

export interface TerminalProps {
    symbol: string;
    locale: Locale;
    /** Người dùng đổi mã của ô đang chọn. */
    onSymbol?(symbol: string): void;
    /** Chỉ báo hiện tạm ở ô đang chọn, không bao giờ được lưu. */
    transientIndicators?: readonly WantedIndicator[];
    /** `false`: nằm trong trang khác. Một ô, không ghi không gian làm việc, không đụng địa chỉ. */
    persist?: boolean;
    seed?: SymbolSeed;
    /** Mở lọc mã, có khi kèm một công thức. Không có thì sang trang Lọc mã. */
    onScan?(target?: ToolTarget): void;
    /** Chạy trong phạm vi của terminal, một lần. */
    page?(context: PageContext): void;
}

export function Terminal(props: TerminalProps): JSX.Element {
    const persist = props.persist ?? true;
    let storage = browserStorage();
    let raw: string | null = null;
    try {
        raw =
            storage?.getItem(WORKSPACE_KEY) ??
            fromAssetChart(storage?.getItem(ASSET_CHART_KEY) ?? null);
    } catch {
        storage = null;
    }
    // `openSymbol` thử mẫu mã trên chuỗi thô: phải viết hoa trước.
    const symbol = props.symbol.trim().toUpperCase();
    const saved = readWorkspace(raw);
    const { ws, actions } = createWorkspaceStore({
        initial: openSymbol(persist ? saved : embedded(saved), symbol),
        storage: persist ? storage : null,
        locale: props.locale,
        address: persist,
        replaying: (index) => cells.get(index)?.isReplaying() === true,
        ...(persist && {
            onSaveError: (reason) =>
                reason === 'newer' ? noticeNewer(notices) : notices.push('notice.layoutNotSaved'),
        }),
        ...(!persist && {
            onUnsaved: () =>
                notices.push('notice.unsaved', undefined, {
                    labelKey: 'notice.openSymbol',
                    run: () => location.assign(localePath(props.locale, '/asset/' + active())),
                }),
        }),
    });
    const link = new ChartLink();
    const notices = createNotices();
    // Đồng bộ tài khoản: phần chọn câu báo ở chunk riêng, chỉ tải khi có sự kiện (đã đăng nhập).
    // Xếp hàng: trong lúc chunk đang tải, Vite trả các `import()` sau trước lần đầu, mà `synced` phải tới
    // sau câu báo nó đóng. Chunk treo thì như hỏng: mỗi việc hoặc có câu của nó, hoặc vào câu chung.
    let notLoaded = 0;
    let shown = Promise.resolve();
    const onSync = (detail: SyncEvent) => {
        const tooLong = new Promise<never>((_, reject) =>
            setTimeout(reject, SYNC_NOTICE_MS, new Error('sync notices not loaded in time')),
        );
        const chunk = Promise.race([import('../state/accountSync'), tooLong]);
        shown = Promise.all([chunk, shown]).then(
            ([m]) => m.showSyncEvent(detail, notices, props.locale),
            (error: unknown) => {
                console.error(error);
                if (detail.type === 'synced' || detail.type === 'offline') return;
                // Tải lại xong thì câu báo thật hiện lại.
                keepNews(detail);
                notices.dismiss(notLoaded);
                const reload = { labelKey: 'notice.reload', run: reloadPage } as const;
                notLoaded = notices.show(tt('notice.syncNotLoaded'), reload, !leftBehind());
            },
        );
    };
    const listenSync = (e: Event) => onSync((e as CustomEvent<SyncEvent>).detail);
    // Cũng là mốc "trang đã đọc kho": cùng một lượt chạy với lần đọc bố cục ở đầu hàm.
    takeEarlyEvents().forEach(onSync);
    window.addEventListener(SYNC_EVENT, listenSync);
    onCleanup(() => window.removeEventListener(SYNC_EVENT, listenSync));
    // Khoảng thời gian của từng ô đang gắn, và khoảng của liên kết đang chờ ô đang chọn.
    const cellViews = new Map<number, CellView>();
    let sharedRange: ViewRange | null = null;
    const views: CellViews = {
        take: (index) => {
            if (sharedRange === null || index !== ws.activeSlot) return undefined;
            const range = sharedRange;
            sharedRange = null;
            return range;
        },
        register: (index, view) => {
            cellViews.set(index, view);
            return () => {
                if (cellViews.get(index) === view) cellViews.delete(index);
            };
        },
    };
    let gone = false;
    onCleanup(() => (gone = true));
    // Safari chỉ cho chép ngay trong cú bấm: phần mã hoá phải có sẵn trước lần bấm đầu.
    const early = setTimeout(() => void loadShare(), 3000);
    onCleanup(() => clearTimeout(early));
    const snapshot = () => JSON.parse(JSON.stringify(unwrap(ws))) as TerminalWorkspace;
    // Liên kết chia sẻ `#view=`: áp rồi xoá hash. `saved` là thứ nút hoàn tác trả về.
    const openShared = async (saved: () => TerminalWorkspace) => {
        const { hash } = location;
        if (!hash.startsWith('#view=')) return;
        let share = shareCode;
        if (!share) {
            share = await loadShare();
            // Trong lúc chờ, trang đã đóng, đã sang mã khác hay đã nhận liên kết khác.
            if (gone || location.hash !== hash) return;
            // Hash còn đó: tải lại trang là thử lại.
            if (!share) return void notices.push('share.notLoaded');
            // Biểu đồ đã dùng được trong lúc chờ: hoàn tác về đúng lúc này.
            saved = snapshot;
        }
        history.replaceState(history.state, '', location.pathname + location.search);
        const decoded = share.decodeView(hash, unwrap(ws));
        if (decoded === null) return void notices.push('share.invalid');
        const before = saved();
        const off = SYNC_AXES.filter((axis) => unwrap(ws).sync[axis] && !decoded.ws.sync[axis]);
        sharedRange = decoded.range;
        actions.replaceWorkspace(decoded.ws);
        // Ô đang chọn đã gắn sẵn thì không gọi `take` nữa: đặt thẳng.
        const mounted = cellViews.get(ws.activeSlot);
        if (sharedRange !== null && mounted) {
            mounted.show(sharedRange);
            sharedRange = null;
        }
        // Chỉ trả lại phần liên kết đã thay; thanh bên, ưa thích, cài đặt đổi sau đó được giữ.
        const undo = () => {
            const now = unwrap(ws);
            const { layout, activeSlot, maximizedSlot, slots } = before;
            const sync = { ...now.sync };
            for (const axis of off) sync[axis] = true;
            actions.replaceWorkspace({ ...now, layout, activeSlot, maximizedSlot, slots, sync });
        };
        notices.push('share.opened', undefined, { labelKey: 'toast.undo', run: undo });
    };
    // Liên kết phải chép tay (clipboard bị từ chối), và nút đã mở để trả tiêu điểm.
    const [linkPrompt, setLinkPrompt] = createSignal<{ url: string; opener: HTMLElement }>();
    const closePrompt = () => {
        linkPrompt()?.opener.focus();
        setLinkPrompt(undefined);
    };
    const share = async (opener: HTMLElement) => {
        const range = cellViews.get(ws.activeSlot)?.read() ?? null;
        const encoder = await loadShare();
        if (!encoder) return void notices.push('toolbar.linkFailed');
        const { link, trimmed, dropped } = encoder.encodeView(unwrap(ws), range);
        const url = location.origin + localePath(props.locale, '/asset/' + active()) + link;
        try {
            await navigator.clipboard.writeText(url);
            // Câu về nháp cũng nói "đã chép": chỉ thêm câu kia khi nó còn nói điều khác.
            if (dropped > 0) notices.push('share.draftsLeftOut', { count: dropped });
            if (trimmed || dropped === 0)
                notices.push(
                    trimmed === 'charts'
                        ? 'toolbar.linkTrimmedCharts'
                        : trimmed === 'styles'
                          ? 'toolbar.linkTrimmed'
                          : 'toolbar.linkCopied',
                );
        } catch {
            setLinkPrompt({ url, opener });
        }
    };
    // Một bộ tài liệu hình vẽ cho cả trang: mọi ô cùng mã dùng chung một tài liệu.
    const docs = createDrawingDocs({ storage, fetchAdjustments, notify: notices.push });
    onCleanup(() => docs.dispose());
    const drawing = createDrawingStore({ workspace: { ws, actions }, storage, notices });
    // Hộp chỉ báo của ô đang chọn, và chỗ đã mở nó: đóng thì tiêu điểm về đó (chạm trên iPad
    // không đặt tiêu điểm lên nút, nên thanh trên đưa nút sang tường minh).
    const [browser, setBrowser] = createSignal(false);
    let browserOpener: HTMLElement | null = null;
    const openBrowser = (opener: HTMLElement | null) => {
        browserOpener = opener;
        setBrowser(true);
    };
    const closeBrowser = () => {
        setBrowser(false);
        browserOpener?.focus();
    };
    // Hộp cài đặt chỉ báo đang mở (ô, phiên bản, nút đã mở): chú giải và cây đối tượng cùng đặt (PF6).
    // Hộp này và bảng thuộc tính hình vẽ cùng chỗ trong ô (cùng tấm đáy trên điện thoại): mở cái
    // này thì đóng cái kia, không bao giờ chồng lên nhau.
    const settings = createSettingsChannel(() => drawing.actions.openProperties(null));
    createEffect(
        on(
            () => drawing.view.propertiesId,
            (id) => {
                if (id !== null) settings.set(null);
            },
            { defer: true },
        ),
    );
    const [mode, setMode] = createSignal(currentLayoutMode());
    // --- Điện thoại: thẻ đang mở, ngăn "Thêm" và giá cho phần chi tiết mã trong ngăn.
    const [more, setMore] = createSignal(false);
    // Ngăn bảng công cụ vẽ (nút bút) và ngăn trình duyệt chỉ báo (thẻ "Chỉ báo").
    const [palette, setPalette] = createSignal(false);
    const [indicatorsOpen, setIndicatorsOpen] = createSignal(false);
    // Tẩy của điện thoại: bật từ bảng công cụ, chỉ sống trong trang (không như kiểu con trỏ đã lưu
    // của máy tính, mà điện thoại không có chỗ tắt). Cầm công cụ vẽ thì thôi tẩy.
    const [erasing, setErasing] = createSignal(false);
    createEffect(() => {
        if (drawing.view.tool !== null) setErasing(false);
    });
    onCleanup(
        watchLayoutMode((next) => {
            setMode(next);
            // Rời bố cục điện thoại thì các ngăn đóng theo, không tự mở lại khi quay về.
            if (next !== 'phone') {
                setMore(false);
                setPalette(false);
                setIndicatorsOpen(false);
                setErasing(false);
                setDataDrawer(false);
                setFormulaDrawer(undefined);
                setToolDrawer(undefined);
            }
        }),
    );
    const tt = terminalT(props.locale);
    const active = () => ws.slots[ws.activeSlot]!.symbol;
    // Mã từ trang chứa (danh sách của nó) và mã người dùng đổi trên biểu đồ.
    createEffect(
        on(
            () => props.symbol.trim().toUpperCase(),
            (next) => next !== active() && actions.setSymbol(ws.activeSlot, next),
            { defer: true },
        ),
    );
    createEffect(on(active, (now) => props.onSymbol?.(now), { defer: true }));
    createEffect(
        on(
            () => props.transientIndicators,
            (wanted) => {
                if (!wanted) return;
                const { full } = actions.setTransient(
                    wanted.map((each) => ({ ...newInstance(each.defId), ...each })),
                );
                if (full) notices.push('indicators.limit', { max: MAX_INDICATORS });
            },
        ),
    );

    // --- Số liệu của mã đang xem: dãy số của trang và các ngăn của mã.
    const symbolPage = (): SymbolPage | undefined =>
        !ws.sidebar.collapsed && isSymbolPage(ws.sidebar.page) ? ws.sidebar.page : undefined;
    /** Trang mã có dãy số; trang chỉ nhúng biểu đồ thì không. */
    const hasFacts = persist && props.page !== undefined;
    const about = createSymbolAbout(
        active,
        {
            overview: () => hasFacts || symbolPage() !== undefined,
            // Màn hẹp: khả năng tăng 1 tuần nằm ngay ở dãy số.
            forecast: () => symbolPage() !== undefined || (hasFacts && isDrawerMode(mode())),
        },
        props.seed,
    );
    const [panelArrived, setPanelArrived] = createSignal(false);

    const tab = (): PhoneTab | null =>
        more() || dataDrawer() || formulaDrawer() || toolDrawer()
            ? 'more'
            : indicatorsOpen()
              ? 'indicators'
              : ws.sidebar.collapsed
                ? 'chart'
                : symbolPage()
                  ? null
                  : 'watchlist';
    // Tấm cài đặt chỉ báo và tấm thuộc tính hình vẽ cũng tính là ngăn: nằm ngang, thanh thẻ vẫn chạm
    // được khi tấm mở, và ngăn mới không được nằm dưới tấm cũ (một Back sẽ đóng cả hai).
    const closeSheets = () => {
        settings.set(null);
        drawing.actions.openProperties(null);
    };
    /** Mỗi lúc một ngăn. Đặt thẳng trạng thái cuối: ngăn đang mở mà được mở lại thì không dựng lại. */
    const openDrawer = (next?: 'more' | 'indicators' | 'data' | 'formula' | ToolKind) => {
        closeSheets();
        setMore(next === 'more');
        setPalette(false);
        setIndicatorsOpen(next === 'indicators');
        setDataDrawer(next === 'data');
        setFormulaDrawer(next === 'formula' ? 'editor' : undefined);
        setToolDrawer(isTool(next) ? next : undefined);
    };
    const onTab = (next: PhoneTab) => {
        openDrawer(next === 'more' || next === 'indicators' ? next : undefined);
        // Như ngăn kéo máy tính bảng: mở đóng trang "Theo dõi" không được lưu.
        actions.setSidebar(
            next === 'watchlist' ? { page: 'watchlist', collapsed: false } : { collapsed: true },
            false,
        );
    };
    // Lần nạp dữ liệu ngày mới (`refreshedAt` đổi): bỏ lịch sử đã tải, nạp lại từng ô đang gắn
    // (giữ khung đang xem). Ô đang phát lại tự hoãn lần nạp tới khi thoát.
    // Ô đã gắn engine theo chỉ số: tự làm mới và phím tắt của trang.
    const cells = new Map<number, ChartCell>();
    const freshness = createFreshnessWatch({
        fetchStatus: async () => {
            about.checkForecast();
            const status = await getMarket<{
                refreshedAt: string | null;
                latestTradingDate: string | null;
            }>(new URLSearchParams({ kind: 'status' }));
            about.setMarketDate(status.latestTradingDate);
            return status;
        },
        onNewData: () => {
            clearDailyHistory();
            about.reload();
            for (const c of cells.values()) void c.reload();
        },
    });
    onCleanup(() => freshness.dispose());

    // --- Cửa sổ dữ liệu, ảnh chụp và CSV của ô đang chọn.
    const [dataDrawer, setDataDrawer] = createSignal(false);
    const [reading, setReading] = createSignal<ActiveReading>();
    // Con trỏ rê phát nhiều lần mỗi khung hình: cửa sổ dữ liệu vẽ lại tối đa một lần.
    let latest: ActiveReading | undefined;
    let pending = 0;
    const onReadout = (next: ActiveReading) => {
        latest = next;
        pending ||= requestAnimationFrame(() => {
            pending = 0;
            setReading(latest);
        });
    };
    onCleanup(() => cancelAnimationFrame(pending));
    const activeHost = () => root()?.querySelector<HTMLElement>('.chart-cell.active .chart-host');
    let panelOpener: HTMLElement | null = null;
    const closePanel = () => {
        // Tiêu điểm đang ở ngoài bảng (đóng bằng phím từ biểu đồ) thì để yên.
        const inside = root()?.querySelector('.bottom-panel')?.contains(document.activeElement);
        actions.setPanel({ open: false });
        if (!inside) return;
        focusBack(panelOpener, activeHost());
    };
    /**
     * Chạy việc trên ô đang chọn bằng mã nạp chậm, báo thông báo nó trả về (hay `failed`). Ô và
     * slot chụp ngay lúc gọi: đổi ô trong lúc nạp không đổi mã trên ảnh, tên tệp.
     */
    const onActive = <M,>(
        load: () => Promise<M>,
        run: (
            module: M,
            cell: ChartCell,
            slot: ChartSlot,
        ) => TerminalKey | null | Promise<TerminalKey | null>,
        failed: TerminalKey,
    ) => {
        const cell = cells.get(ws.activeSlot);
        if (!cell) return;
        const slot = { ...unwrap(ws.slots[ws.activeSlot]!) };
        load()
            .then((module) => run(module, cell, slot))
            .then((key) => key && notices.push(key))
            .catch((error: unknown) => {
                console.error(error);
                notices.push(failed);
            });
    };
    const takeImage = (copy: boolean) =>
        onActive(
            () => import('../data/snapshot'),
            (snap, cell, slot) => snap.takeImage(cell, slot, props.locale, tt, copy),
            'toolbar.imageFailed',
        );
    const chartActions: ChartActions = {
        copyImage: () => takeImage(true),
        screenshot: () => takeImage(false),
        exportCsv: () =>
            onActive(
                () => import('../data/export'),
                (file, cell, slot) =>
                    file.exportVisible(cell, slot, props.locale, tt) ? null : 'toolbar.csvEmpty',
                'toolbar.csvFailed',
            ),
        dataWindow: () => {
            if (mode() === 'phone') openDrawer(dataDrawer() ? undefined : 'data');
            else if (ws.panel.open && ws.panel.tab === 'data') closePanel();
            else openPanel('data');
        },
    };
    const openPanel = (tab: PanelTab) => {
        if (!ws.panel.open) panelOpener = document.activeElement as HTMLElement | null;
        // Chưa ai kéo bảng: trình soạn và kiểm thử cần cao hơn bảng dữ liệu.
        const grow = (tab === 'editor' || isTool(tab)) && ws.panel.height === DEFAULT_PANEL_HEIGHT;
        const panel = root()?.querySelector('.bottom-panel');
        // Nút vừa bấm nằm trong thẻ sắp bị giấu ("Kiểm thử" của trình soạn): tiêu điểm sang thẻ mới.
        const leaving = ws.panel.tab !== tab && panel?.contains(document.activeElement);
        actions.setPanel({ open: true, tab, ...(grow && { height: 360 }) });
        if (leaving) panel!.querySelector<HTMLElement>('[role=tab][aria-selected=true]')?.focus();
    };

    // --- Chỉ báo do người dùng viết: host nạp chậm và trình soạn.
    const userIndicators = createUserIndicators(storage);
    onCleanup(() => userIndicators.dispose());
    const needsHost = createMemo(
        () =>
            reading()?.settled === true &&
            ws.slots.some((slot) => slot.indicators.some((each) => isUserDefId(each.defId))),
    );
    // Tải hỏng thì chú giải đã nói và có nút thử lại.
    createEffect(() => needsHost() && void userIndicators.load().catch(() => {}));
    /** Ngăn soạn công thức của điện thoại: thẻ đang mở, không có là đóng. */
    const [formulaDrawer, setFormulaDrawer] = createSignal<PanelTab>();
    const [editorRequest, setEditorRequest] = createSignal<EditorRequest | null>(null);
    let editorAsks = 0;
    /** Không có `target` thì mở đúng thứ đang soạn dở. */
    const openEditor = (target?: EditorTarget) => {
        if (target) setEditorRequest({ ...target, n: ++editorAsks });
        if (mode() === 'phone') openDrawer('formula');
        else openPanel('editor');
    };

    // --- Kiểm thử ở bảng dưới, cảnh báo ở thanh bên; điện thoại thì mỗi thứ một ngăn.
    const lists = createWatchlistStore(storage, props.locale);
    const [toolDrawer, setToolDrawer] = createSignal<ToolKind>();
    const [asks, setAsks] = createSignal<ToolAsks>({});
    let alertAsks = 0;
    const openTool: OpenTool = (kind: ToolKind, ask?: ToolTarget | AlertDraft) => {
        if (ask)
            setAsks((now) => ({
                ...now,
                [kind]: kind === 'alerts' ? { ...ask, n: ++alertAsks } : ask,
            }));
        if (mode() === 'phone') {
            toolFromEditor = formulaDrawer() !== undefined;
            openDrawer(kind);
        } else if (kind !== 'alerts') openPanel(kind);
        else actions.setSidebar({ page: kind, collapsed: false }, !isDrawerMode(mode()));
    };
    /**
     * Sang trang Lọc mã. Công thức đang soạn không cần mang theo: nó ở kho của thẻ, trang kia đọc lại.
     * `replace`: mục lịch sử đang đứng là của một ngăn hay một liên kết, quay lại không được rơi vào nó.
     */
    const openScan = (target?: ToolTarget, replace = history.state?.merixSheet !== undefined) => {
        if (props.onScan) return props.onScan(target);
        const what = target?.defId.startsWith('lib:') ? target.defId.slice(4) : 'formula';
        const url = localePath(props.locale, '/scan') + (target ? `#scan=${what}` : '');
        if (replace) location.replace(url);
        else location.assign(url);
    };
    /** Điện thoại: đóng ngăn thì về chỗ đã mở nó, trình soạn hay thẻ "Thêm". */
    let toolFromEditor = false;
    const closeTool = () => {
        // Đóng trước khi mở trình soạn: Back đã bỏ mục lịch sử, và mục mới chỉ thêm khi không còn ngăn mở.
        setToolDrawer(undefined);
        if (toolFromEditor) openDrawer('formula');
        else moreTab()?.focus();
    };
    const ToolView = (view: {
        show: PanelTab | ToolKind | undefined;
        onPicked?(): void;
        onFail(): void;
    }): JSX.Element => {
        const [opened, setOpened] = createSignal(false);
        createEffect(() => {
            if (isTool(view.show)) setOpened(true);
        });
        return (
            <Show when={opened()}>
                <LazyPanel
                    onFail={() => {
                        setOpened(false);
                        view.onFail();
                    }}
                    notices={notices}
                >
                    <Tools
                        locale={props.locale}
                        ws={ws}
                        actions={actions}
                        cells={cells}
                        reading={reading()}
                        notices={notices}
                        loadHost={userIndicators.load}
                        show={view.show}
                        asks={asks()}
                        onGone={(kind) => setAsks((now) => ({ ...now, [kind]: undefined }))}
                        onPicked={view.onPicked}
                        onFail={view.onFail}
                    />
                </LazyPanel>
            </Show>
        );
    };
    const addFromEditor = (defId: DefId) => {
        if (ws.slots[ws.activeSlot]!.indicators.some((each) => each.defId === defId))
            return 'present';
        return actions.addIndicator(ws.activeSlot, defId).ok ? 'added' : 'limit';
    };
    /**
     * Trình soạn, dùng chung cho thẻ soạn và thẻ kết quả: gắn khi mở một trong hai lần đầu, rồi chỉ
     * ẩn đi ở thẻ khác để không mất chữ đang gõ.
     */
    const FormulaView = (view: { tab: PanelTab; onFail(): void }): JSX.Element => {
        const [opened, setOpened] = createSignal(false);
        createEffect(() => {
            if (isFormulaTab(view.tab)) setOpened(true);
        });
        // Bảng mở lại thì không làm lại yêu cầu cũ (chép lại một bản đã sửa dở).
        onCleanup(() => setEditorRequest(null));
        const shown = createMemo<'editor' | 'results'>(
            (before) => (isFormulaTab(view.tab) ? view.tab : before),
            'editor',
        );
        // Chỉ theo số đọc của ô: mã đổi trước, nến của nó tới sau, không được ghép lẫn hai thứ.
        const chart = createMemo(
            on(reading, (now, _, before: EditorChart | null = null): EditorChart | null => {
                const cell = cells.get(ws.activeSlot);
                if (now?.unit == null || !cell) return null;
                const drawn = cell.chart;
                const ref = cell.barsRef();
                const { symbol, timeframe } = ws.slots[ws.activeSlot]!;
                const count = drawn.barCount();
                // Rê chuột cũng tới đây: không chép cả mảng nến khi không có gì đổi.
                return before?.symbol === symbol &&
                    before.timeframe === timeframe &&
                    before.bars.length === count &&
                    before.bars.at(-1)?.close === drawn.barAt(count - 1)?.close &&
                    JSON.stringify(before.ref) === JSON.stringify(ref)
                    ? before
                    : { symbol, timeframe, bars: drawn.bars(), ref };
            }),
        );
        return (
            <Show when={opened()}>
                <div class="panel-formula" hidden={!isFormulaTab(view.tab)}>
                    <LazyPanel
                        onFail={() => {
                            setOpened(false);
                            view.onFail();
                        }}
                        notices={notices}
                    >
                        <EditorPanel
                            locale={props.locale}
                            storage={storage}
                            view={shown()}
                            loadHost={userIndicators.load}
                            chart={chart()}
                            request={editorRequest()}
                            addToChart={addFromEditor}
                            reloadBars={async () => cells.get(ws.activeSlot)?.reload()}
                            onTool={openTool}
                            onScan={openScan}
                        />
                    </LazyPanel>
                </div>
            </Show>
        );
    };
    /** `pointer`: bảng máy tính chỉ đọc nến đang trỏ; ngăn điện thoại đọc cả nến cuối. */
    const dataWindow = (pointer: boolean) => {
        const slot = () => ws.slots[ws.activeSlot]!;
        const readout = () => {
            const now = reading();
            if (!now) return null;
            return pointer && !now.hover ? { ...now.readout, bar: null } : now.readout;
        };
        return (
            <DataWindow
                readout={readout()}
                symbol={slot().symbol}
                timeframe={slot().timeframe}
                unit={reading()?.unit ?? null}
                locale={props.locale}
                chartType={slot().chartType}
                indicators={slot().indicators}
            />
        );
    };

    // --- Hộp "Cài đặt biểu đồ" (menu chuột phải, bảng lệnh, ngăn "Thêm").
    /** Mặc định của ô lúc xin mở; có giá trị là hộp đang mở. */
    const [settingsDefaults, setSettingsDefaults] = createSignal<ChartSettingsDefaults>();
    let settingsOpener: HTMLElement | null = null;
    const openChartSettings = () => {
        // Ô chưa đăng ký: bỏ lời xin, không để nó bật hộp về sau.
        const cell = cells.get(ws.activeSlot);
        if (!cell) return;
        settingsOpener = document.activeElement as HTMLElement | null;
        if (mode() === 'phone') {
            // Mở từ ngăn "Thêm" (nút sắp bị gỡ): đóng thì về thẻ "Thêm", như các mục khác của ngăn.
            if (more()) settingsOpener = moreTab();
            closeSheets();
            setMore(false);
        }
        setSettingsDefaults(cell.settingDefaults());
    };
    // Điện thoại: Back đóng hộp như đóng ngăn, không rời trang.
    closeOnBack(
        () => mode() === 'phone' && settingsDefaults() !== undefined,
        () => setSettingsDefaults(undefined),
    );
    /** Chỗ mở đã gỡ (bảng lệnh, ngăn "Thêm") thì về biểu đồ của ô đang chọn. */
    const restoreFromSettings = () => focusBack(settingsOpener, activeHost());

    // --- Bàn phím (`shortcuts/keyboard`).
    let popovers: PopoverApi | undefined;
    const [help, setHelp] = createSignal(false);
    /** Số lần xin mở "Tới ngày" (Alt+G); ô đang chọn mở hộp mỗi lần số tăng. */
    const [goToDateAsks, setGoToDateAsks] = createSignal(0);
    /** Số lần xin phát lại (thanh trên, Alt+Shift+R); ô đang chọn mở lớp chọn nến. */
    const [replayAsks, setReplayAsks] = createSignal(0);
    const openReplay = () => setReplayAsks((n) => n + 1);
    const [overrides, setOverrides] = createSignal<ShortcutOverrides>(
        loadShortcutOverrides(storage),
    );
    const changeOverrides = (next: ShortcutOverrides) => {
        setOverrides(next);
        if (!saveShortcutOverrides(next, storage)) notices.push('watchlist.notSaved');
    };
    const [commandsOpen, setCommandsOpen] = createSignal(false);
    // Bảng lệnh của điện thoại mở từ ngăn "Thêm": đóng cách nào (Back, ✕, Esc) cũng về thẻ ấy.
    const closeCommands = () => {
        setCommandsOpen(false);
        if (mode() === 'phone') moreTab()?.focus();
    };
    closeOnBack(() => mode() === 'phone' && commandsOpen(), closeCommands);
    // Chunk bảng lệnh còn đang tải: giữ phím đã gõ cho ô nhập.
    const heldCommands = holdKeys(
        commandsOpen,
        () => root()?.querySelector('.command-palette input'),
        closeCommands,
        notices,
    );
    /** Hộp "Tới ngày" của một ô đang mở (kể cả khi chunk còn đang tải). */
    const [goingTo, setGoingTo] = createSignal(false);
    const shortcuts = bindKeyboard({
        commandsOpen,
        dialogOpen: () => goingTo() || settingsDefaults() !== undefined,
        openCommands: () => setCommandsOpen(true),
        ws,
        actions,
        drawing,
        cells,
        mode,
        onTab,
        openBrowser,
        openGoToDate: () => setGoToDateAsks((n) => n + 1),
        openReplay,
        notices,
        browserOpen: browser,
        help,
        setHelp,
        overrides,
        popovers: () => popovers,
        chartActions,
    });
    const available = new Set(Object.keys(shortcuts) as ShortcutId[]);

    // Các mục cố định của menu "Thêm".
    const tools: BarTools = {
        get paletteKey() {
            return keysFor('commandPalette', overrides())!;
        },
        commandPalette: () => setCommandsOpen(true),
        screenshot: chartActions.screenshot,
        copyImage: chartActions.copyImage,
        exportCsv: chartActions.exportCsv,
        dataWindow: chartActions.dataWindow,
        formulaEditor: () => openEditor(),
        scan: () => openScan(),
        tester: () => openTool('tester'),
        alerts: () => openTool('alerts'),
        chartSettings: openChartSettings,
        shortcuts: () => setHelp(true),
    };
    // Điện thoại: việc trong ngăn "Thêm" đóng ngăn trước.
    const fromDrawer = (run: () => void) => () => {
        setMore(false);
        run();
    };
    const moreTab = () =>
        root()?.querySelector<HTMLElement>('.mobile-tab-bar [data-tab="more"]') ?? null;

    // Thanh trên cần chính phần tử `.terminal` (toàn màn hình): dựng nó sau khi phần tử có.
    const [root, setRoot] = createSignal<HTMLElement>();
    const phoneDrawing = {
        paletteOpen: palette,
        openPalette: () => {
            closeSheets();
            setMore(false);
            setIndicatorsOpen(false);
            setPalette(true);
        },
        erasing,
        stopErasing: () => setErasing(false),
    };
    const closePalette = () => {
        setPalette(false);
        root()?.querySelector<HTMLElement>('.draw-fab')?.focus();
    };
    // Bật tẩy thì đặt công cụ xuống và đóng ngăn, để còn chạm vào hình trên biểu đồ.
    const toggleEraser = () => {
        const on = !erasing();
        setErasing(on);
        if (!on) return;
        drawing.actions.pickTool(null);
        closePalette();
    };
    const closeIndicators = () => {
        setIndicatorsOpen(false);
        root()?.querySelector<HTMLElement>('.mobile-tab-bar [data-tab="indicators"]')?.focus();
    };
    /** Tên của chỉ báo người dùng tới sau khi tải: đọc qua getter nên thông báo đang hiện đổi theo. */
    const announceAdded = (added: IndicatorInstance, action?: NoticeAction) =>
        notices.push(
            'indicators.addedOne',
            {
                get name() {
                    const { defId } = added;
                    return isUserDefId(defId) && !userInfo(defId).name
                        ? tt('indicators.addedNameless')
                        : indicatorName(added, props.locale, tt);
                },
            },
            action,
        );
    // Ngăn đóng ngay khi chọn: dấu "✓ Đã thêm" không kịp thấy, nên báo bằng thông báo.
    const addFromDrawer = (defId: DefId) => {
        const outcome = actions.addIndicator(ws.activeSlot, defId);
        if (outcome.ok) announceAdded(outcome.added);
        return outcome;
    };
    const applySet = (list: readonly IndicatorInstance[], name: string) =>
        applySetWithUndo({ ws, actions }, notices, ws.activeSlot, list, name);
    /** `#add=<versionId>` của trang chỉ báo và thư viện: ghim đúng phiên bản ấy vào ô đang chọn. */
    const addVersion = (versionId: number) => {
        const slot = ws.activeSlot;
        const outcome = actions.addIndicator(slot, `lib:${versionId}`);
        if (!outcome.ok) return void notices.push('indicators.limit', { max: MAX_INDICATORS });
        const { added } = outcome;
        const undo = () => void actions.removeIndicator(slot, added.id);
        announceAdded(added, { labelKey: 'toast.undo', run: undo });
        // Không đếm được thì thôi.
        import('../../library/client').then(
            (library) => library.recordUse(versionId),
            () => {},
        );
    };
    let trial: number | undefined;
    /** `#indicator=sma:20,sma:50` của thư viện: xem tạm các chỉ báo dựng sẵn mà ô đang chọn chưa có. */
    const tryBuiltins = (text: string) => {
        const wanted = fromLink(text);
        if (wanted === null) return void notices.push('indicators.linkInvalid');
        const { added, full } = actions.setTransient(wanted);
        // Nút của câu trước giờ sẽ giữ nhầm thứ khác.
        if (trial !== undefined) notices.dismiss(trial);
        if (full) notices.push('indicators.limit', { max: MAX_INDICATORS });
        if (added.length === 0) return;
        const name = added.map((each) => indicatorName(each, props.locale, tt)).join(', ');
        trial = notices.push(
            'indicators.trying',
            { name },
            { labelKey: 'indicators.keep', run: actions.keepTransient },
        );
    };
    /** Liên kết ở phần `#`: áp rồi xoá hash. `saved` là thứ nút hoàn tác của `#view=` trả về. */
    const openLink = (saved: () => TerminalWorkspace) => {
        const [, kind, id] = /^#(add|fork|scan|indicator)=(.*)$/.exec(location.hash) ?? [];
        if (!kind) return void openShared(saved);
        history.replaceState(history.state, '', location.pathname + location.search);
        if (kind === 'indicator') return tryBuiltins(id!);
        // Cùng luật với kho: số lạ thì lần đọc sau sẽ bỏ chỉ báo.
        const defId = `lib:${id}`;
        if (!isUserDefId(defId))
            notices.push(kind === 'add' ? 'indicators.linkInvalid' : 'share.invalid');
        else if (kind === 'add') addVersion(Number(id));
        else if (kind === 'fork') openEditor({ kind, versionId: Number(id) });
        else openScan({ defId, params: {}, name: '' }, true);
    };
    // Lúc mở trang, trước khi ô nào được gắn: hoàn tác về bố cục đã lưu, không phải bản đã mang mã
    // trên URL của liên kết.
    if (persist) openLink(() => readWorkspace(raw));
    // Dán liên kết vào tab đang mở chỉ đổi hash, không tải lại trang.
    const onHash = () => openLink(snapshot);
    if (persist) window.addEventListener('hashchange', onHash);
    onCleanup(() => window.removeEventListener('hashchange', onHash));

    props.page?.({
        about,
        mode,
        view: () => {
            const now = tab();
            if (now === 'chart') return now;
            return now === null ? (symbolPage() ?? null) : null;
        },
        open: (next) => {
            openDrawer();
            actions.setSidebar(
                next === 'chart' ? { collapsed: true } : { page: next, collapsed: false },
                false,
            );
        },
        panelReady: () => panelArrived() || symbolPage() === undefined,
        lists,
        notices,
        loadHost: userIndicators.load,
        indicators: () => actions.ownIndicators(ws.activeSlot),
        locale: props.locale,
    });

    return (
        <div
            ref={setRoot}
            class="terminal"
            data-layout={mode()}
            style={{ '--ui-scale': String(ws.uiScale) }}
        >
            <Show when={root()}>
                {(el) => (
                    <TopBar
                        ws={ws}
                        actions={actions}
                        locale={props.locale}
                        root={el()}
                        phone={mode() === 'phone'}
                        drawing={drawing}
                        onIndicators={openBrowser}
                        templates={{ storage, notices }}
                        onShare={share}
                        onReplay={openReplay}
                        // `unit` chỉ có khi ô đang chọn `ready`.
                        replayReady={reading()?.unit != null}
                        onPopoverApi={(api) => (popovers = api)}
                        tools={tools}
                    />
                )}
            </Show>
            <Show when={linkPrompt()}>
                {(prompt) => (
                    <LazyPanel onFail={closePrompt} notices={notices}>
                        <LinkPrompt url={prompt().url} t={tt} onClose={closePrompt} />
                    </LazyPanel>
                )}
            </Show>
            <Show when={browser()}>
                <LazyPanel onFail={closeBrowser} notices={notices}>
                    <IndicatorBrowser
                        variant="dialog"
                        indicators={ws.slots[ws.activeSlot]!.indicators}
                        onAdd={(defId) => actions.addIndicator(ws.activeSlot, defId)}
                        onEdit={openEditor}
                        onApplySet={applySet}
                        onClose={closeBrowser}
                        storage={storage}
                        notices={notices}
                        t={tt}
                        locale={props.locale}
                    />
                </LazyPanel>
            </Show>
            <Show when={commandsOpen()}>
                <LazyPanel onFail={() => setCommandsOpen(false)} notices={notices}>
                    <CommandPalette
                        deps={{
                            locale: props.locale,
                            ws,
                            actions,
                            drawing,
                            notices,
                            storage,
                            shortcuts,
                            overrides: overrides(),
                            mode: mode(),
                            onTab,
                            addIndicator: addFromDrawer,
                            screenshot: chartActions.screenshot,
                            share,
                            compare: () => popovers?.openCompare(),
                            chartSettings: openChartSettings,
                            formulaEditor: tools.formulaEditor,
                            openTool,
                            openScan: tools.scan,
                        }}
                        held={heldCommands}
                        onClose={closeCommands}
                    />
                </LazyPanel>
            </Show>
            <Show when={settingsDefaults()}>
                {(defaults) => (
                    <LazyPanel onFail={() => setSettingsDefaults(undefined)} notices={notices}>
                        <ChartSettings
                            locale={props.locale}
                            ws={ws}
                            actions={actions}
                            notices={notices}
                            defaults={defaults()}
                            onClose={() => setSettingsDefaults(undefined)}
                            restoreFocus={restoreFromSettings}
                        />
                    </LazyPanel>
                )}
            </Show>
            <Show when={help()}>
                <LazyPanel onFail={() => setHelp(false)} notices={notices}>
                    <ShortcutHelp
                        locale={props.locale}
                        available={available}
                        overrides={overrides()}
                        onRebind={(id, chord) => {
                            // Đưa về cuối: tổ hợp đặt sau thắng.
                            const { [id]: _, ...rest } = overrides();
                            changeOverrides({ ...rest, [id]: chord });
                        }}
                        onReset={(id) => {
                            const { [id]: _, ...rest } = overrides();
                            changeOverrides(rest);
                        }}
                        onClose={() => setHelp(false)}
                    />
                </LazyPanel>
            </Show>
            <div class="terminal-body">
                {/* Điện thoại vẽ qua bảng công cụ riêng, không có thanh bên trái. */}
                <Show when={mode() !== 'phone'}>
                    <DrawingRail store={drawing} t={tt} />
                </Show>
                <div class="terminal-main">
                    <ChartGrid
                        ws={ws}
                        actions={actions}
                        link={link}
                        mode={mode}
                        locale={props.locale}
                        docs={docs}
                        drawing={drawing}
                        notices={notices}
                        phone={mode() === 'phone' ? phoneDrawing : undefined}
                        settings={settings}
                        views={views}
                        cells={cells}
                        onReadout={onReadout}
                        goToDateAsks={goToDateAsks}
                        onGoingTo={setGoingTo}
                        replayAsks={replayAsks}
                        onCompare={(from) => popovers?.openCompare(from)}
                        onChartSettings={openChartSettings}
                        onEdit={openEditor}
                        onTool={openTool}
                    />
                    <Show when={mode() !== 'phone' && ws.panel.open}>
                        <LazyPanel onFail={closePanel} notices={notices}>
                            <BottomPanel
                                locale={props.locale}
                                height={ws.panel.height}
                                onHeight={(height, persist) =>
                                    actions.setPanel({ height }, persist)
                                }
                                tab={ws.panel.tab}
                                onTab={openPanel}
                                onClose={closePanel}
                            >
                                <Show when={ws.panel.tab === 'data'}>
                                    {/* Khung riêng: `lazy()` tải lại sau mỗi lần gỡ, và treo cả bảng
                                        thì tiêu điểm ở hàng thẻ rơi mất. */}
                                    <LazyPanel onFail={closePanel} notices={notices}>
                                        {dataWindow(true)}
                                    </LazyPanel>
                                </Show>
                                <FormulaView
                                    tab={ws.panel.tab}
                                    onFail={() => actions.setPanel({ tab: 'data' })}
                                />
                                <ToolView
                                    show={ws.panel.tab}
                                    onFail={() => actions.setPanel({ tab: 'data' })}
                                />
                            </BottomPanel>
                        </LazyPanel>
                    </Show>
                </div>
                <Sidebar
                    ws={ws}
                    actions={actions}
                    locale={props.locale}
                    mode={mode}
                    storage={storage}
                    drawing={drawing}
                    notices={notices}
                    settings={settings}
                    readings={reading()?.readout.indicators}
                    onEdit={openEditor}
                    lists={lists}
                    about={about}
                    onSymbolPage={() => setPanelArrived(true)}
                    alerts={(on) => <ToolView show="alerts" {...on} />}
                />
            </div>
            <Show when={mode() === 'phone'}>
                <MoreDrawer
                    open={more()}
                    t={tt}
                    onClose={() => {
                        setMore(false);
                        moreTab()?.focus();
                    }}
                >
                    <SeriesTypeMenu
                        ws={ws}
                        actions={actions}
                        locale={props.locale}
                        notices={notices}
                        labelled
                    />
                    <LayoutMenu
                        ws={ws}
                        actions={actions}
                        locale={props.locale}
                        notices={notices}
                        labelled
                    />
                    <UiScaleMenu ws={ws} actions={actions} locale={props.locale} labelled />
                    <FullscreenButton root={root()!} locale={props.locale} labelled />
                    <ActionButton
                        labelled
                        {...barAction('compare', tt)}
                        popup
                        onRun={fromDrawer(() => popovers?.openCompare())}
                    />
                    <ActionButton
                        labelled
                        {...barAction('replay', tt)}
                        disabled={reading()?.unit == null}
                        onRun={fromDrawer(openReplay)}
                    />
                    <TemplatesControl
                        ws={ws}
                        actions={actions}
                        locale={props.locale}
                        storage={storage}
                        notices={notices}
                        labelled
                    />
                    {/* Như menu "Thêm" của máy tính, trừ bảng phím tắt (điện thoại không có phím). */}
                    {MORE_ACTIONS.filter((id) => id !== 'shortcuts').map((id) => (
                        <ActionButton
                            labelled
                            {...barAction(id, tt)}
                            onRun={
                                // Các mục này tự đóng ngăn. Nút của ngăn sắp bị gỡ: hộp chép liên kết
                                // tay trả tiêu điểm về thẻ "Thêm".
                                isTool(id) ||
                                id === 'scan' ||
                                id === 'dataWindow' ||
                                id === 'formulaEditor' ||
                                id === 'chartSettings'
                                    ? tools[id]
                                    : fromDrawer(
                                          id === 'shareLink'
                                              ? () => void share(moreTab()!)
                                              : tools[id],
                                      )
                            }
                        />
                    ))}
                </MoreDrawer>
                <MoreDrawer
                    open={dataDrawer()}
                    t={tt}
                    label={tt('panel.dataWindow')}
                    onClose={() => {
                        setDataDrawer(false);
                        moreTab()?.focus();
                    }}
                >
                    <LazyPanel onFail={() => setDataDrawer(false)} notices={notices}>
                        {dataWindow(false)}
                    </LazyPanel>
                </MoreDrawer>
                <MoreDrawer
                    open={formulaDrawer() !== undefined}
                    t={tt}
                    label={tt('toolbar.formulaEditor')}
                    onClose={() => {
                        setFormulaDrawer(undefined);
                        moreTab()?.focus();
                    }}
                >
                    <LazyPanel onFail={() => setFormulaDrawer(undefined)} notices={notices}>
                        <TabbedPanel
                            locale={props.locale}
                            tabs={FORMULA_TABS}
                            tab={formulaDrawer()!}
                            onTab={setFormulaDrawer}
                        >
                            <FormulaView
                                tab={formulaDrawer()!}
                                onFail={() => setFormulaDrawer(undefined)}
                            />
                        </TabbedPanel>
                    </LazyPanel>
                </MoreDrawer>
                <MoreDrawer
                    open={toolDrawer() !== undefined}
                    t={tt}
                    label={barAction(toolDrawer() ?? 'tester', tt).label}
                    onClose={closeTool}
                >
                    <ToolView
                        show={toolDrawer()}
                        onPicked={() => {
                            // Để thấy biểu đồ của mã vừa chọn.
                            toolFromEditor = false;
                            closeTool();
                        }}
                        onFail={closeTool}
                    />
                </MoreDrawer>
                <MoreDrawer
                    open={palette()}
                    t={tt}
                    label={tt('toolbar.drawing')}
                    onClose={closePalette}
                >
                    <LazyPanel onFail={closePalette} notices={notices}>
                        <DrawingPalette
                            store={drawing}
                            t={tt}
                            onPicked={closePalette}
                            erasing={erasing()}
                            onEraser={toggleEraser}
                        />
                    </LazyPanel>
                </MoreDrawer>
                <MoreDrawer
                    open={indicatorsOpen()}
                    t={tt}
                    label={tt('phone.tab.indicators')}
                    onClose={closeIndicators}
                >
                    <LazyPanel onFail={closeIndicators} notices={notices}>
                        <IndicatorBrowser
                            variant="panel"
                            closeOnAdd
                            indicators={ws.slots[ws.activeSlot]!.indicators}
                            onAdd={addFromDrawer}
                            onEdit={openEditor}
                            onApplySet={applySet}
                            onClose={closeIndicators}
                            storage={storage}
                            notices={notices}
                            t={tt}
                            locale={props.locale}
                        />
                    </LazyPanel>
                </MoreDrawer>
                <MobileTabBar active={tab()} pageTabs={hasFacts} onTab={onTab} t={tt} />
            </Show>
            <NoticeRegion notices={notices} t={tt} />
        </div>
    );
}
