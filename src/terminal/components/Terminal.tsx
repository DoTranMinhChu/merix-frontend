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
 */
import { createEffect, createSignal, lazy, on, onCleanup, Show, type JSX } from 'solid-js';
import { unwrap } from 'solid-js/store';
import { localePath, type Locale } from '@core/i18n';
import { fetchAdjustments } from '../data/merixBars';
import { createDrawingDocs } from '../drawings/docs';
import { terminalT } from '../i18n';
import type { IndicatorInstance } from '../indicators/instance';
import type { BuiltinId } from '../indicators/registry';
import { indicatorName } from '../indicators/resolve';
import {
    loadShortcutOverrides,
    resolveShortcut,
    saveShortcutOverrides,
    type ShortcutOverrides,
} from '../shortcuts/overrides';
import { inField, shortcutFor, type ShortcutId } from '../shortcuts/registry';
import { createDrawingStore, type DrawingCommand } from '../state/drawing';
import { applySetWithUndo, createSettingsChannel } from '../state/indicators';
import { createNotices } from '../state/notices';
import { createQuoteStore } from '../state/watchlists';
import { createWorkspaceStore } from '../state/workspace';
import { currentLayoutMode, isDrawerMode, watchLayoutMode } from '../workspace/layout-mode';
import { ChartLink } from '../workspace/link';
import { decodeView, encodeView, type ViewRange } from '../workspace/share';
import {
    LAST_SYMBOL_KEY,
    openSymbol,
    readWorkspace,
    SYNC_AXES,
    WORKSPACE_KEY,
    type TerminalWorkspace,
} from '../workspace/storage';
import { browserStorage } from '../workspace/watchlists';
import type { CellView, CellViews } from './ChartCell';
import type { ChartCell } from '../chartCell';
import { ChartGrid } from './ChartGrid';
import { DrawingRail } from './drawing/DrawingRail';
import {
    LazyIndicatorBrowser as IndicatorBrowser,
    LazyPanel,
    LazyShortcutHelp as ShortcutHelp,
} from './LazyPanel';
import { MobileTabBar, type PhoneTab } from './MobileTabBar';
import { MoreDrawer } from './MoreDrawer';
import { NoticeRegion } from './NoticeRegion';
import { Sidebar } from './Sidebar';
import { SymbolInfo } from './SymbolInfo';
import {
    FullscreenButton,
    LayoutMenu,
    SeriesTypeMenu,
    TopBar,
    UiScaleMenu,
    type PopoverApi,
} from './TopBar';

const LinkPrompt = lazy(() => import('./LinkPrompt').then((m) => ({ default: m.LinkPrompt })));
// Bảng công cụ của điện thoại luôn nạp chậm: chunk riêng, tải lần đầu bấm nút bút.
const DrawingPalette = lazy(() =>
    import('./drawing/DrawingPalette').then((m) => ({ default: m.DrawingPalette })),
);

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
            }
        }),
    );
    const tt = terminalT(props.locale);
    const active = () => ws.slots[ws.activeSlot]!.symbol;

    const tab = (): PhoneTab =>
        more()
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

    // --- Bàn phím.
    const cells = new Map<number, ChartCell>();
    const chart = () => cells.get(ws.activeSlot)?.chart;
    let popovers: PopoverApi | undefined;
    const [help, setHelp] = createSignal(false);
    const [overrides, setOverrides] = createSignal<ShortcutOverrides>(
        loadShortcutOverrides(storage),
    );
    const changeOverrides = (next: ShortcutOverrides) => {
        setOverrides(next);
        if (!saveShortcutOverrides(next, storage)) notices.push('watchlist.notSaved');
    };

    const draw = (command: DrawingCommand) => () => drawing.actions.run(command);
    const setScaleMode = (next: 'logarithmic' | 'percentage') => () => {
        const { scale } = ws.slots[ws.activeSlot]!;
        const mode = scale.mode === next ? 'linear' : next;
        actions.setSlot(ws.activeSlot, { scale: { ...scale, mode } });
    };
    const setTimeframe = (tf: '1D' | '1W' | '1M') => () => actions.setTimeframe(ws.activeSlot, tf);
    const toggleSidebar = () => {
        const { collapsed } = ws.sidebar;
        if (mode() === 'phone') onTab(collapsed ? 'watchlist' : 'chart');
        // Ngăn kéo mở đóng không được lưu, như ở thanh bên.
        else actions.setSidebar({ collapsed: !collapsed }, !isDrawerMode(mode()));
    };
    // Việc chưa có ở đây thì phím giữ nghĩa của trình duyệt; trả `false` cũng vậy.
    // TODO(task 3 merge): goToDate, goToRealtime, goToStart
    const run: Partial<Record<ShortcutId, () => unknown>> = {
        help: () => setHelp(true),
        symbolSearch: () => popovers?.openSearch(''),
        indicatorSearch: () => {
            // Điện thoại chỉ có một trình duyệt chỉ báo: ngăn của thẻ "Chỉ báo", không chồng hộp.
            if (mode() === 'phone') onTab('indicators');
            else openBrowser(document.activeElement as HTMLElement | null);
        },
        sidebar: toggleSidebar,
        undo: draw('undo'),
        redo: draw('redo'),
        copy: draw('copy'),
        paste: draw('paste'),
        bringToFront: draw('bringToFront'),
        sendToBack: draw('sendToBack'),
        magnet: draw('toggleMagnet'),
        stay: draw('toggleStay'),
        'tool.trendline': draw({ tool: 'trendline' }),
        'tool.horizontal': draw({ tool: 'horizontal' }),
        'tool.vertical': draw({ tool: 'vertical' }),
        'tool.fib': draw({ tool: 'fib' }),
        'tool.rectangle': draw({ tool: 'rectangle' }),
        'tool.text': draw({ tool: 'text' }),
        timeframe1: setTimeframe('1D'),
        timeframe2: setTimeframe('1W'),
        timeframe3: setTimeframe('1M'),
        panLeft: () => chart()?.timeScale().shiftBy(-10),
        panRight: () => chart()?.timeScale().shiftBy(10),
        zoomIn: () => chart()?.zoomBy(1.25),
        zoomOut: () => chart()?.zoomBy(0.8),
        resetViewport: () => chart()?.resetViewport(),
        logScale: setScaleMode('logarithmic'),
        percentScale: setScaleMode('percentage'),
    };

    // Gõ để tìm: chỉ khi tiêu điểm ở trang trống hay ô biểu đồ, không ở hộp hay menu trong ô.
    const typeToSearch = (e: KeyboardEvent) => {
        if (e.ctrlKey || e.metaKey || e.altKey || inField(e.target)) return;
        const target = e.target as Element;
        if (
            target !== document.body &&
            (!target.closest?.('.chart-cell') || target.closest('[role="dialog"], [role="menu"]'))
        )
            return;
        if (/^[a-z]$/i.test(e.key)) popovers?.openSearch(e.key);
        else if (/^[1-9]$/.test(e.key)) popovers?.openInterval(e.key);
        else return;
        // Chữ đã nằm trong ô vừa mở: không gõ lần hai.
        e.preventDefault();
    };

    const onKey = (e: KeyboardEvent) => {
        if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
        const found = shortcutFor(e, (s, event) => resolveShortcut(s, overrides(), event));
        // Hộp modal (chỉ báo, phím tắt): phím không tới biểu đồ khuất sau nền tối.
        if (browser()) {
            if (found?.id === 'indicatorSearch') e.preventDefault();
            return;
        }
        if (help()) {
            if (found?.id !== 'help') return;
            e.preventDefault();
            setHelp(false);
            return;
        }
        // Hộp cài đặt chỉ báo không chặn, nhưng phím ở nút trong hộp (Ctrl+Z, Alt+T…) là của hộp,
        // không sửa hình vẽ khuất sau nó.
        const inSettings = (e.target as Element | null)?.closest?.('.indicator-settings');
        if (inSettings && found?.id !== 'indicatorSearch') return;
        if (!found) return typeToSearch(e);
        const action = run[found.id];
        if (action && action() !== false) e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    onCleanup(() => document.removeEventListener('keydown', onKey));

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
                        onPopoverApi={(api) => (popovers = api)}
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
            <Show when={help()}>
                <LazyPanel onFail={() => setHelp(false)} notices={notices}>
                    <ShortcutHelp
                        locale={props.locale}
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
                />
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
                        root()
                            ?.querySelector<HTMLElement>('.mobile-tab-bar [data-tab="more"]')
                            ?.focus();
                    }}
                >
                    <SymbolInfo
                        symbol={active()}
                        quote={quotes.quote(active())}
                        locale={props.locale}
                    />
                    <SeriesTypeMenu ws={ws} actions={actions} locale={props.locale} labelled />
                    <LayoutMenu ws={ws} actions={actions} locale={props.locale} labelled />
                    <UiScaleMenu ws={ws} actions={actions} locale={props.locale} labelled />
                    <FullscreenButton root={root()!} locale={props.locale} labelled />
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
