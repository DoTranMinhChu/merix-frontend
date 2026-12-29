/**
 * Gốc của terminal `/chart/[symbol]`: đọc không gian làm việc đã lưu, đưa mã trên URL vào ô đang
 * chọn, rồi dựng thanh công cụ vẽ bên trái, lưới ô và thanh bên phải. Store vẽ và phím tắt vẽ là của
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
 * Cửa sổ dữ liệu (Alt+D) ở bảng dưới lưới, trên điện thoại là một ngăn mở từ "Thêm". Chụp, chép ảnh
 * và xuất CSV làm trên ô đang chọn; mã của chúng nạp khi dùng.
 */
import { createEffect, createSignal, lazy, on, onCleanup, Show, type JSX } from 'solid-js';
import { unwrap } from 'solid-js/store';
import { localePath, type Locale } from '@core/i18n';
import { SYNC_EVENT } from '../../account/announce';
import { keepNews, leftBehind, reloadPage, takeEarlyEvents } from '../../account/boot';
import type { SyncEvent } from '../../account/sync';
import { createFreshnessWatch } from '../data/freshness';
import { clearDailyHistory, fetchAdjustments, getMarket } from '../data/merixBars';
import { createDrawingDocs } from '../drawings/docs';
import { terminalT, type TerminalKey } from '../i18n';
import type { IndicatorInstance } from '../indicators/instance';
import type { BuiltinId } from '../indicators/registry';
import { indicatorName } from '../indicators/resolve';
import { bindKeyboard, type ChartActions } from '../shortcuts/keyboard';
import {
    keysFor,
    loadShortcutOverrides,
    saveShortcutOverrides,
    type ShortcutOverrides,
} from '../shortcuts/overrides';
import type { ShortcutId } from '../shortcuts/registry';
import { createDrawingStore } from '../state/drawing';
import { applySetWithUndo, createSettingsChannel } from '../state/indicators';
import { createNotices } from '../state/notices';
import { createQuoteStore } from '../state/watchlists';
import { createWorkspaceStore } from '../state/workspace';
import { currentLayoutMode, watchLayoutMode } from '../workspace/layout-mode';
import { ChartLink } from '../workspace/link';
import { decodeView, encodeView, type ViewRange } from '../workspace/share';
import {
    LAST_SYMBOL_KEY,
    openSymbol,
    readWorkspace,
    SYNC_AXES,
    type ChartSettingsDefaults,
    type ChartSlot,
    WORKSPACE_KEY,
    type TerminalWorkspace,
} from '../workspace/storage';
import { browserStorage } from '../workspace/watchlists';
import type { ActiveReading, CellView, CellViews } from './ChartCell';
import type { ChartCell } from '../chartCell';
import { ChartGrid } from './ChartGrid';
import { DrawingRail } from './drawing/DrawingRail';
import {
    LazyIndicatorBrowser as IndicatorBrowser,
    LazyPanel,
    LazySymbolInfo as SymbolInfo,
} from './LazyPanel';
import { MobileTabBar, type PhoneTab } from './MobileTabBar';
import { focusBack } from './dialogFocus';
import { holdKeys } from './holdKeys';
import { closeOnBack, MoreDrawer } from './MoreDrawer';
import { NoticeRegion } from './NoticeRegion';
import { Sidebar } from './Sidebar';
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
// Bảng dưới và cửa sổ dữ liệu cũng nạp chậm.
const BottomPanel = lazy(() =>
    import('./panel/BottomPanel').then((m) => ({ default: m.BottomPanel })),
);
const DataWindow = lazy(() =>
    import('./panel/DataWindow').then((m) => ({ default: m.DataWindow })),
);
// Bảng công cụ của điện thoại luôn nạp chậm: chunk riêng, tải lần đầu bấm nút bút.
const DrawingPalette = lazy(() =>
    import('./drawing/DrawingPalette').then((m) => ({ default: m.DrawingPalette })),
);

/** Chờ chunk câu báo đồng bộ nhiều nhất chừng này trước khi hiện câu chung. */
const SYNC_NOTICE_MS = 5000;

export function Terminal(props: { symbol: string; locale: Locale }): JSX.Element {
    let storage = browserStorage();
    let raw: string | null = null;
    try {
        raw = storage?.getItem(WORKSPACE_KEY) ?? null;
    } catch {
        storage = null;
    }
    // `openSymbol` thử mẫu mã trên chuỗi thô: phải viết hoa trước.
    const symbol = props.symbol.trim().toUpperCase();
    const { ws, actions } = createWorkspaceStore({
        initial: openSymbol(readWorkspace(raw), symbol),
        storage,
        locale: props.locale,
    });
    try {
        // Mở thẳng một URL cũng là "mã mở gần nhất" cho mục "Biểu đồ" trên thanh điều hướng.
        storage?.setItem(LAST_SYMBOL_KEY, ws.slots[ws.activeSlot]!.symbol);
    } catch {
        /* Không lưu được thì liên kết về mặc định. */
    }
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
    // Liên kết chia sẻ `#view=`: áp rồi xoá hash. `saved` là thứ nút hoàn tác trả về.
    const openShared = (saved: () => TerminalWorkspace) => {
        if (!location.hash.startsWith('#view=')) return;
        const decoded = decodeView(location.hash, unwrap(ws));
        history.replaceState(history.state, '', location.pathname + location.search);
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
    // Lúc mở trang, trước khi ô nào được gắn: hoàn tác về bố cục đã lưu, không phải bản đã mang mã
    // trên URL của liên kết.
    openShared(() => readWorkspace(raw));
    // Dán liên kết vào tab đang mở chỉ đổi hash, không tải lại trang.
    const onHash = () =>
        openShared(() => JSON.parse(JSON.stringify(unwrap(ws))) as TerminalWorkspace);
    window.addEventListener('hashchange', onHash);
    onCleanup(() => window.removeEventListener('hashchange', onHash));
    // Liên kết phải chép tay (clipboard bị từ chối), và nút đã mở để trả tiêu điểm.
    const [linkPrompt, setLinkPrompt] = createSignal<{ url: string; opener: HTMLElement }>();
    const closePrompt = () => {
        linkPrompt()?.opener.focus();
        setLinkPrompt(undefined);
    };
    const share = async (opener: HTMLElement) => {
        const range = cellViews.get(ws.activeSlot)?.read() ?? null;
        const { link, trimmed } = encodeView(unwrap(ws), range);
        const url = location.origin + localePath(props.locale, '/chart/' + active()) + link;
        try {
            await navigator.clipboard.writeText(url);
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
            }
        }),
    );
    const tt = terminalT(props.locale);
    const active = () => ws.slots[ws.activeSlot]!.symbol;

    const tab = (): PhoneTab =>
        more() || dataDrawer()
            ? 'more'
            : indicatorsOpen()
              ? 'indicators'
              : ws.sidebar.collapsed
                ? 'chart'
                : 'watchlist';
    // Tấm cài đặt chỉ báo và tấm thuộc tính hình vẽ cũng tính là ngăn: nằm ngang, thanh thẻ vẫn chạm
    // được khi tấm mở, và ngăn mới không được nằm dưới tấm cũ (một Back sẽ đóng cả hai).
    const closeSheets = () => {
        settings.set(null);
        drawing.actions.openProperties(null);
    };
    const onTab = (next: PhoneTab) => {
        closeSheets();
        setMore(next === 'more');
        setDataDrawer(false);
        setIndicatorsOpen(next === 'indicators');
        setPalette(false);
        // Như ngăn kéo máy tính bảng: mở đóng trang "Theo dõi" không được lưu.
        actions.setSidebar(
            next === 'watchlist' ? { page: 'watchlist', collapsed: false } : { collapsed: true },
            false,
        );
    };
    const quotes = createQuoteStore();
    quotes.watch(() => [active()], more);
    // Lần nạp dữ liệu ngày mới (`refreshedAt` đổi): bỏ lịch sử đã tải, nạp lại từng ô đang gắn
    // (giữ khung đang xem). Ô đang phát lại tự hoãn lần nạp tới khi thoát.
    // Ô đã gắn engine theo chỉ số: tự làm mới và phím tắt của trang.
    const cells = new Map<number, ChartCell>();
    const freshness = createFreshnessWatch({
        fetchStatus: () =>
            getMarket<{ refreshedAt: string | null }>(new URLSearchParams({ kind: 'status' })),
        onNewData: () => {
            clearDailyHistory();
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
            if (mode() === 'phone') {
                closeSheets();
                setMore(false);
                setPalette(false);
                setIndicatorsOpen(false);
                setDataDrawer(!dataDrawer());
            } else if (ws.panel.open) closePanel();
            else {
                panelOpener = document.activeElement as HTMLElement | null;
                actions.setPanel({ open: true });
            }
        },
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
    // Ngăn đóng ngay khi chọn: dấu "✓ Đã thêm" không kịp thấy, nên báo bằng thông báo.
    const addFromDrawer = (defId: BuiltinId) => {
        const outcome = actions.addIndicator(ws.activeSlot, defId);
        if (outcome.ok)
            notices.push('indicators.addedOne', {
                name: indicatorName(outcome.added, props.locale, tt),
            });
        return outcome;
    };
    const applySet = (list: readonly IndicatorInstance[], name: string) =>
        applySetWithUndo({ ws, actions }, notices, ws.activeSlot, list, name);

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
                    />
                    <Show when={mode() !== 'phone' && ws.panel.open}>
                        <LazyPanel onFail={closePanel} notices={notices}>
                            <BottomPanel
                                locale={props.locale}
                                height={ws.panel.height}
                                onHeight={(height, persist) =>
                                    actions.setPanel({ height }, persist)
                                }
                                onClose={closePanel}
                            >
                                {dataWindow(true)}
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
                    {/* Hỏng thì chỉ thiếu phần thông tin mã, các mục khác vẫn dùng được. */}
                    <LazyPanel onFail={() => {}} notices={notices}>
                        <SymbolInfo
                            symbol={active()}
                            quote={quotes.quote(active())}
                            locale={props.locale}
                        />
                    </LazyPanel>
                    <SeriesTypeMenu ws={ws} actions={actions} locale={props.locale} labelled />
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
                                // Cửa sổ dữ liệu và cài đặt tự đóng ngăn này. Nút của ngăn sắp bị
                                // gỡ: hộp chép liên kết tay trả tiêu điểm về thẻ "Thêm".
                                id === 'dataWindow' || id === 'chartSettings'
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
                            onApplySet={applySet}
                            onClose={closeIndicators}
                            storage={storage}
                            notices={notices}
                            t={tt}
                            locale={props.locale}
                        />
                    </LazyPanel>
                </MoreDrawer>
                <MobileTabBar active={tab()} onTab={onTab} t={tt} />
            </Show>
            <NoticeRegion notices={notices} t={tt} />
        </div>
    );
}
