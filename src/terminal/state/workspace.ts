/**
 * Store không gian làm việc của terminal (`solid-js/store`). Mỗi action tính trạng thái mới bằng
 * hàm thuần của `workspace/storage.ts`, đưa vào store bằng `reconcile`, rồi ghi `merix.workspace`.
 * Mã của ô đang chọn đổi thì URL, `merix.lastSymbol` và tiêu đề trang đổi theo.
 */
import { onCleanup } from 'solid-js';
import { createStore, reconcile, unwrap } from 'solid-js/store';
import type { DailyTimeframe } from '@merix/market';
import { PUBLIC_APP_NAME } from 'astro:env/client';
import { localePath, useTranslations, type Locale } from '@core/i18n';
import type { QuickId } from '../indicators/quick';
import {
    applySync,
    LAST_SYMBOL_KEY,
    rememberSymbol,
    setLayout,
    setSlot,
    SLOTS_PER_LAYOUT,
    SYMBOL_PATTERN,
    toggleFavouriteSymbol,
    writeWorkspace,
    type ChartSlot,
    type LayoutId,
    type SidebarState,
    type SyncAxis,
    type TerminalWorkspace,
    type ToolState,
    type UiScale,
} from '../workspace/storage';

export interface WorkspaceActions {
    setLayout(layout: LayoutId): void;
    focusSlot(index: number): void;
    /** `applySync` + `rememberSymbol`; ô đang chọn thì đổi URL và `merix.lastSymbol`. */
    setSymbol(index: number, symbol: string): void;
    /** `applySync`. */
    setTimeframe(index: number, timeframe: DailyTimeframe): void;
    setSlot(index: number, patch: Partial<Pick<ChartSlot, 'seriesType' | 'range' | 'quick'>>): void;
    toggleQuick(index: number, id: QuickId): void;
    setSync(axis: SyncAxis, on: boolean): void;
    toggleMaximize(index: number): void;
    setUiScale(scale: UiScale): void;
    /** `persist=false`: chế độ ngăn kéo (task 10), mở/đóng không được lưu. */
    setSidebar(patch: Partial<SidebarState>, persist?: boolean): void;
    toggleFavourite(symbol: string): void;
    setTools(patch: Partial<ToolState>): void;
}

const activeSymbol = (ws: TerminalWorkspace) => ws.slots[ws.activeSlot]?.symbol;

export function createWorkspaceStore(opts: {
    initial: TerminalWorkspace;
    storage: Storage | null;
    locale: Locale;
}): { ws: TerminalWorkspace; actions: WorkspaceActions } {
    const { storage, locale } = opts;
    const t = useTranslations(locale);
    // Bản sao: `reconcile` sửa tại chỗ, không được chạm vào `DEFAULT_WORKSPACE` dùng chung.
    const [ws, setWs] = createStore<TerminalWorkspace>(structuredClone(opts.initial));
    // Thanh bên đã lưu: lần mở/đóng ngăn kéo không lọt vào các lần ghi sau.
    let savedSidebar = opts.initial.sidebar;

    const chartUrl = (symbol: string) => localePath(locale, '/chart/' + symbol);
    // Store giữ URL. Terminal không đẩy mục lịch sử nào cho mã, nên mỗi `popstate` trong trang (đóng
    // ngăn "Thêm" sau khi mã đổi trong ngăn) phải quay về đúng mã đang xem, không về mã cũ.
    const onPop = () => {
        const symbol = activeSymbol(unwrap(ws));
        if (symbol !== undefined) history.replaceState(history.state, '', chartUrl(symbol));
    };
    window.addEventListener('popstate', onPop);
    onCleanup(() => window.removeEventListener('popstate', onPop));

    const commit = (next: TerminalWorkspace, persist = true) => {
        const before = unwrap(ws);
        if (next === before) return;
        const symbolBefore = activeSymbol(before);
        setWs(reconcile(next));
        if (persist) writeWorkspace({ ...next, sidebar: savedSidebar }, storage);
        const symbol = activeSymbol(next);
        if (symbol === undefined || symbol === symbolBefore) return;
        const url = chartUrl(symbol);
        // Giữ trạng thái của mục hiện tại: mục `merixSheet` của ngăn "Thêm" vẫn nhận ra được.
        history.replaceState(history.state, '', url);
        // Thẻ "Biểu đồ" của thanh trên trỏ theo, kẻo bấm nó lại mở mã cũ.
        document.querySelector('a[data-nav="chart"]')?.setAttribute('href', url);
        document.title = `${t('chart.pageTitle', symbol)} · ${PUBLIC_APP_NAME}`;
        try {
            storage?.setItem(LAST_SYMBOL_KEY, symbol);
        } catch {
            /* Kho đầy hay bị chặn: liên kết "Biểu đồ" về mặc định, không sao. */
        }
    };
    const cur = () => unwrap(ws);
    const shown = (index: number) => index >= 0 && index < SLOTS_PER_LAYOUT[cur().layout];

    const actions: WorkspaceActions = {
        setLayout: (layout) => commit(setLayout(cur(), layout)),
        focusSlot: (index) => {
            if (shown(index) && index !== cur().activeSlot) commit({ ...cur(), activeSlot: index });
        },
        setSymbol: (index, symbol) => {
            if (!SYMBOL_PATTERN.test(symbol)) return;
            commit(rememberSymbol(applySync(cur(), index, { symbol }), symbol));
        },
        setTimeframe: (index, timeframe) => commit(applySync(cur(), index, { timeframe })),
        setSlot: (index, patch) => commit(setSlot(cur(), index, patch)),
        toggleQuick: (index, id) => {
            const quick = cur().slots[index]?.quick;
            if (!quick) return;
            commit(
                setSlot(cur(), index, {
                    quick: quick.includes(id) ? quick.filter((q) => q !== id) : [...quick, id],
                }),
            );
        },
        setSync: (axis, on) => commit({ ...cur(), sync: { ...cur().sync, [axis]: on } }),
        toggleMaximize: (index) => {
            if (!shown(index)) return;
            const ws = cur();
            commit({
                ...ws,
                activeSlot: index,
                maximizedSlot: ws.maximizedSlot === index ? null : index,
            });
        },
        setUiScale: (uiScale) => commit({ ...cur(), uiScale }),
        setSidebar: (patch, persist = true) => {
            // Bản lưu dựng từ bản đã lưu, không từ màn hình: lần mở/đóng ngăn kéo không được lưu kèm.
            if (persist) savedSidebar = { ...savedSidebar, ...patch };
            commit({ ...cur(), sidebar: { ...cur().sidebar, ...patch } }, persist);
        },
        toggleFavourite: (symbol) => commit(toggleFavouriteSymbol(cur(), symbol)),
        setTools: (patch) => commit({ ...cur(), tools: { ...cur().tools, ...patch } }),
    };
    return { ws, actions };
}
