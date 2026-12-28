/**
 * Bàn phím của terminal: bảng việc theo phím tắt, gõ để tìm, và một trình nghe `keydown` ở
 * `document`. Gọi trong component (`onCleanup` gỡ trình nghe).
 */
import { onCleanup, type Accessor } from 'solid-js';
import type { ChartCell } from '../chartCell';
import { OPEN_EVENT } from '../components/MenuButton';
import type { PopoverApi } from '../components/TopBar';
import type { DrawingCommand, DrawingStore } from '../state/drawing';
import type { NoticeStore } from '../state/notices';
import type { WorkspaceActions } from '../state/workspace';
import { isDrawerMode, type LayoutMode } from '../workspace/layout-mode';
import { scaleLocked, toggleScaleMode, type TerminalWorkspace } from '../workspace/storage';
import { resolveShortcut, type ShortcutOverrides } from './overrides';
import { inField, shortcutFor, type ShortcutId } from './registry';

export interface KeyboardDeps {
    ws: TerminalWorkspace;
    actions: WorkspaceActions;
    drawing: DrawingStore;
    /** Ô đã gắn engine theo chỉ số. */
    cells: ReadonlyMap<number, ChartCell>;
    mode: Accessor<LayoutMode>;
    /** Thẻ của điện thoại. */
    onTab(tab: 'indicators' | 'watchlist' | 'chart'): void;
    openBrowser(opener: HTMLElement | null): void;
    /** Mở hộp "Tới ngày" của ô đang chọn. */
    openGoToDate(): void;
    /** Mở lớp chọn nến phát lại của ô đang chọn. */
    openReplay(): void;
    notices: Pick<NoticeStore, 'push'>;
    browserOpen: Accessor<boolean>;
    help: Accessor<boolean>;
    setHelp(open: boolean): void;
    overrides: Accessor<ShortcutOverrides>;
    popovers(): PopoverApi | undefined;
    chartActions: Pick<ChartActions, 'copyImage' | 'exportCsv' | 'dataWindow'>;
    /** Bảng lệnh (Ctrl/Cmd+K). */
    commandsOpen: Accessor<boolean>;
    openCommands(): void;
    /**
     * Hộp modal khác (tới ngày, cài đặt biểu đồ) đang mở, kể cả khi chunk còn tải: phím không tới
     * biểu đồ khuất sau nền tối.
     */
    dialogOpen: Accessor<boolean>;
}

/** Việc trên biểu đồ của `Terminal`, cho phím tắt, thanh trên và bảng lệnh. */
export interface ChartActions {
    copyImage(): void;
    screenshot(): void;
    exportCsv(): void;
    dataWindow(): void;
}

/**
 * Trả về việc của các phím tắt đã nối, cho bảng lệnh; hộp phím tắt chỉ liệt kê các id này.
 */
export function bindKeyboard(deps: KeyboardDeps): Partial<Record<ShortcutId, () => void>> {
    const { ws, actions, mode } = deps;
    const cell = () => deps.cells.get(ws.activeSlot);
    const chart = () => cell()?.chart;
    const draw = (command: DrawingCommand) => () => deps.drawing.actions.run(command);
    const setScaleMode = (next: 'logarithmic' | 'percentage') => () => {
        const slot = ws.slots[ws.activeSlot]!;
        if (scaleLocked(slot)) deps.notices.push('scale.lockedByCompare');
        else actions.setSlot(ws.activeSlot, toggleScaleMode(slot, next));
    };
    /** Home/End chỉ của biểu đồ khi tiêu điểm ở trang trống hay ô (không ở menu, hộp, danh sách). */
    const onChart = (target: EventTarget | null) => {
        const el = target as Element;
        return (
            el === document.body ||
            (!!el.closest?.('.chart-cell') && !el.closest('[role="dialog"], [role="menu"]'))
        );
    };
    const setTimeframe = (tf: '1D' | '1W' | '1M') => () => actions.setTimeframe(ws.activeSlot, tf);
    const toggleSidebar = () => {
        const { collapsed } = ws.sidebar;
        if (mode() === 'phone') deps.onTab(collapsed ? 'watchlist' : 'chart');
        // Ngăn kéo mở đóng không được lưu, như ở thanh bên.
        else actions.setSidebar({ collapsed: !collapsed }, !isDrawerMode(mode()));
    };
    // Việc chưa có ở đây thì phím giữ nghĩa của trình duyệt; trả `false` cũng vậy.
    const run: Partial<Record<ShortcutId, (e: KeyboardEvent) => unknown>> = {
        goToDate: () => deps.openGoToDate(),
        replay: () => deps.openReplay(),
        goToRealtime: (e) => onChart(e.target) && void cell()?.toLatest(),
        goToStart: (e) => onChart(e.target) && void cell()?.toStart(),
        help: () => deps.setHelp(true),
        // Không chồng lên hộp modal khác (tới ngày…); `onKey` đã chặn Ctrl/Cmd+K của trình duyệt.
        commandPalette: () => {
            if (document.querySelector('[aria-modal="true"]')) return;
            // Đóng menu đang mở trước khi dựng hộp: Esc đầu tiên là của hộp, tiêu điểm về nút menu.
            document.dispatchEvent(new CustomEvent(OPEN_EVENT));
            deps.openCommands();
        },
        symbolSearch: () => deps.popovers()?.openSearch(''),
        indicatorSearch: () => {
            // Điện thoại chỉ có một trình duyệt chỉ báo: ngăn của thẻ "Chỉ báo", không chồng hộp.
            if (mode() === 'phone') deps.onTab('indicators');
            else deps.openBrowser(document.activeElement as HTMLElement | null);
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
        // Qua ô: đặt lại trong lúc nạp không bị đọc nhầm là lần kéo.
        resetViewport: () => cell()?.resetView(),
        logScale: setScaleMode('logarithmic'),
        percentScale: setScaleMode('percentage'),
        copyImage: deps.chartActions.copyImage,
        exportCsv: deps.chartActions.exportCsv,
        dataWindow: deps.chartActions.dataWindow,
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
        if (/^[a-z]$/i.test(e.key)) deps.popovers()?.openSearch(e.key);
        else if (/^[1-9]$/.test(e.key)) deps.popovers()?.openInterval(e.key);
        else return;
        // Chữ đã nằm trong ô vừa mở: không gõ lần hai.
        e.preventDefault();
    };

    const onKey = (e: KeyboardEvent) => {
        if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
        const found = shortcutFor(e, (s, event) => resolveShortcut(s, deps.overrides(), event));
        // Ctrl/Cmd+K là của trang ở mọi nơi, kể cả khi hộp bên dưới không mở bảng lệnh.
        if (found?.id === 'commandPalette') e.preventDefault();
        // Hộp modal (bảng lệnh, chỉ báo, phím tắt): phím không tới biểu đồ khuất sau nền tối.
        if (deps.commandsOpen() || deps.dialogOpen()) return;
        if (deps.browserOpen()) {
            if (found?.id === 'indicatorSearch') e.preventDefault();
            return;
        }
        if (deps.help()) {
            if (found?.id !== 'help') return;
            e.preventDefault();
            deps.setHelp(false);
            return;
        }
        // Hộp cài đặt chỉ báo không chặn, nhưng phím ở nút trong hộp (Ctrl+Z, Alt+T…) là của hộp,
        // không sửa hình vẽ khuất sau nó.
        const inSettings = (e.target as Element | null)?.closest?.('.indicator-settings');
        if (inSettings && found?.id !== 'indicatorSearch') return;
        if (!found) return typeToSearch(e);
        const action = run[found.id];
        if (action && action(e) !== false) e.preventDefault();
    };
    document.addEventListener('keydown', onKey);
    onCleanup(() => document.removeEventListener('keydown', onKey));
    // Gọi từ bảng lệnh: như bấm phím ở trang trống (Home, End nhận).
    const here = () => ({ target: document.body }) as unknown as KeyboardEvent;
    return Object.fromEntries(
        Object.entries(run).map(([id, action]) => [id, () => void action(here())]),
    );
}
