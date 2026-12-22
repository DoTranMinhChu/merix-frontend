// Không gian làm việc của terminal (khoá `merix.workspace`), dựa trên phần lưới, ô, đồng bộ,
// thanh bên, cỡ giao diện, mã gần đây và ưa thích của broker_intelligence `workspace/storage.ts`
// (`750b1eb`); đã sửa: bỏ khoá ô, tách danh mục theo dõi sang `watchlists.ts`; chỉ báo của mỗi ô là
// danh sách `IndicatorInstance` (bản 2), bản 1 lưu `quick` được chuyển khi đọc.
// Đọc chịu mọi dữ liệu hỏng, từng trường hỏng về mặc định của chính nó. Hàm ở đây không bao giờ
// ghi; chỉ người gọi ghi, và chỉ khi người dùng đổi gì đó.
// Hai tab cùng ghi `merix.workspace` thì tab ghi sau thắng (giống BI): bố cục là chuyện của từng
// cửa sổ, nên không đọc theo tab khác; đồng bộ theo tài khoản là việc của dự án 2.
import type { DailyTimeframe } from '@merix/market';
import { DAILY_TIMEFRAMES } from '@merix/market';
import { DEFAULT_ASSET_CHART_STATE, RANGES, SERIES_TYPES } from '../assetChart';
import { readIndicators, type IndicatorInstance } from '../indicators/instance';
import { QUICK_INDICATORS, quickInstance, type QuickId } from '../indicators/quick';
import { LAST_SYMBOL_KEY, SYMBOL_PATTERN } from './watchlists';
import type { LayoutMode } from './layout-mode';

export { LAST_SYMBOL_KEY, SYMBOL_PATTERN };

export const WORKSPACE_KEY = 'merix.workspace';
export const WORKSPACE_VERSION = 2;
export const DEFAULT_SYMBOL = 'VNINDEX';

export type LayoutId = 'single' | 'two' | 'three' | 'quad' | 'six' | 'eight';
export const LAYOUTS: readonly LayoutId[] = ['single', 'two', 'three', 'quad', 'six', 'eight'];
export const SLOTS_PER_LAYOUT: Readonly<Record<LayoutId, number>> = {
    single: 1,
    two: 2,
    three: 3,
    quad: 4,
    six: 6,
    eight: 8,
};
export const SLOT_COUNT = 8;

export const UI_SCALES = [0.9, 1, 1.15, 1.3] as const;
export type UiScale = (typeof UI_SCALES)[number];
export const SIDEBAR_PAGES = ['watchlist', 'details', 'objects', 'indicators'] as const;
export type SidebarPage = (typeof SIDEBAR_PAGES)[number];
// Hình vẽ luôn dùng chung theo mã, nên không có trục "hình vẽ": `priceBasis` là của từng mã, tài
// liệu theo tài khoản (dự án 2) cũng có khoá là mã, và nút "drawings" của BI chưa từng nối vào đâu.
export const SYNC_AXES = ['symbol', 'timeframe', 'crosshair', 'timeRange'] as const;
export type SyncAxis = (typeof SYNC_AXES)[number];
/** Con trỏ khi không có công cụ vẽ nào bật; lấy từ BI `workspace/storage.ts`. */
export const CURSOR_MODES = ['cross', 'dot', 'arrow', 'eraser'] as const;
export type CursorMode = (typeof CURSOR_MODES)[number];
export const MIN_SIDEBAR_WIDTH = 260;
export const MAX_SIDEBAR_WIDTH = 560;
const DEFAULT_SIDEBAR_WIDTH = 300;
const RECENT_LIMIT = 8;
export const FAVOURITE_LIMIT = 50;

export type SeriesType = (typeof SERIES_TYPES)[number];
export type RangeId = (typeof RANGES)[number];

export interface ChartSlot {
    readonly symbol: string;
    readonly timeframe: DailyTimeframe;
    readonly seriesType: SeriesType;
    readonly range: RangeId;
    readonly indicators: readonly IndicatorInstance[];
}

export interface SidebarState {
    readonly collapsed: boolean;
    readonly width: number;
    readonly page: SidebarPage;
}

export interface ToolState {
    readonly cursor: CursorMode;
    /** Hút neo mới vào giá mở, cao, thấp, đóng gần nhất. */
    readonly magnet: boolean;
    /** Giữ công cụ sau mỗi hình. */
    readonly stay: boolean;
}

export interface TerminalWorkspace {
    readonly version: 2;
    readonly layout: LayoutId;
    readonly activeSlot: number;
    readonly maximizedSlot: number | null;
    /** Luôn đủ 8 ô; bố cục chỉ hiện một phần đầu. */
    readonly slots: readonly ChartSlot[];
    readonly sync: Readonly<Record<SyncAxis, boolean>>;
    readonly sidebar: SidebarState;
    readonly uiScale: UiScale;
    /** Tối đa 8, mới nhất trước. */
    readonly recentSymbols: readonly string[];
    /** Tối đa 50. */
    readonly favouriteSymbols: readonly string[];
    readonly tools: ToolState;
}

/** Dùng cho Task 7–8 (PF4). */
export type SyncState = TerminalWorkspace['sync'];

const DEFAULT_SYMBOLS = ['VNINDEX', 'FPT', 'HPG', 'VCB', 'MWG', 'VIC', 'TCB', 'VNM'];

export const DEFAULT_WORKSPACE: TerminalWorkspace = {
    version: 2,
    layout: 'single',
    activeSlot: 0,
    maximizedSlot: null,
    slots: DEFAULT_SYMBOLS.map((symbol) => ({
        symbol,
        timeframe: DEFAULT_ASSET_CHART_STATE.timeframe,
        seriesType: DEFAULT_ASSET_CHART_STATE.seriesType,
        range: DEFAULT_ASSET_CHART_STATE.range,
        indicators: DEFAULT_ASSET_CHART_STATE.quick.map((id) => quickInstance(id)),
    })),
    sync: { symbol: false, timeframe: false, crosshair: false, timeRange: false },
    sidebar: { collapsed: false, width: DEFAULT_SIDEBAR_WIDTH, page: 'watchlist' },
    uiScale: 1,
    recentSymbols: [],
    favouriteSymbols: [],
    tools: { cursor: 'cross', magnet: false, stay: false },
};

const oneOf = <T>(allowed: readonly T[], value: unknown, fallback: T): T =>
    allowed.includes(value as T) ? (value as T) : fallback;

const isObject = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);

/** Mã hợp lệ (đã viết hoa), hoặc `null`. */
function cleanSymbol(v: unknown): string | null {
    if (typeof v !== 'string') return null;
    const s = v.trim().toUpperCase();
    return SYMBOL_PATTERN.test(s) ? s : null;
}

function cleanSymbolList(v: unknown, limit: number): string[] {
    if (!Array.isArray(v)) return [];
    const ok = v.map(cleanSymbol).filter((s): s is string => s !== null);
    return [...new Set(ok)].slice(0, limit);
}

const inRange = (v: unknown, count: number): v is number =>
    typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < count;

/** Bản 1 lưu `quick` (`QuickId[]`): mỗi id thành phiên bản cố định của nó, id lạ bị bỏ. */
function migrateQuick(quick: unknown[]): IndicatorInstance[] {
    const ids = QUICK_INDICATORS.map((each) => each.id);
    return [...new Set(quick.filter((id): id is QuickId => ids.includes(id as QuickId)))].map(
        (id) => quickInstance(id),
    );
}

function readSlot(raw: unknown, fallback: ChartSlot, version: 1 | 2): ChartSlot {
    const s = isObject(raw) ? raw : {};
    const stored = version === 1 ? s.quick : s.indicators;
    return {
        symbol: cleanSymbol(s.symbol) ?? fallback.symbol,
        timeframe: oneOf(DAILY_TIMEFRAMES, s.timeframe, fallback.timeframe),
        seriesType: oneOf(SERIES_TYPES, s.seriesType, fallback.seriesType),
        range: oneOf(RANGES, s.range, fallback.range),
        // Thiếu hay không phải mảng thì bộ mặc định; mảng rỗng là người dùng đã gỡ hết.
        indicators: !Array.isArray(stored)
            ? fallback.indicators
            : version === 1
              ? migrateQuick(stored)
              : readIndicators(stored),
    };
}

/**
 * Đọc từng trường; trường hỏng về mặc định của chính trường đó. JSON hỏng hay phiên bản lạ thì mặc
 * định cả bộ. Bản 1 đọc được và ra bản 2, nhưng không ghi lại: khoá chỉ thành bản 2 ở lần ghi đầu do
 * người dùng đổi gì đó.
 */
export function readWorkspace(raw: string | null): TerminalWorkspace {
    let saved: unknown;
    try {
        saved = JSON.parse(raw ?? 'null');
    } catch {
        return DEFAULT_WORKSPACE;
    }
    if (!isObject(saved) || (saved.version !== 1 && saved.version !== WORKSPACE_VERSION))
        return DEFAULT_WORKSPACE;
    const version = saved.version === 1 ? 1 : 2;

    const d = DEFAULT_WORKSPACE;
    const layout = oneOf(LAYOUTS, saved.layout, d.layout);
    const shown = SLOTS_PER_LAYOUT[layout];
    const rawSlots = Array.isArray(saved.slots) ? (saved.slots as unknown[]) : [];
    const sync = isObject(saved.sync) ? saved.sync : {};
    const sidebar = isObject(saved.sidebar) ? saved.sidebar : {};
    const width = sidebar.width;
    const tools = isObject(saved.tools) ? saved.tools : {};

    return {
        version: WORKSPACE_VERSION,
        layout,
        activeSlot: inRange(saved.activeSlot, shown) ? saved.activeSlot : 0,
        maximizedSlot: inRange(saved.maximizedSlot, shown) ? saved.maximizedSlot : null,
        slots: d.slots.map((slot, i) => readSlot(rawSlots[i], slot, version)),
        sync: Object.fromEntries(SYNC_AXES.map((a) => [a, sync[a] === true])) as SyncState,
        sidebar: {
            collapsed: sidebar.collapsed === true,
            width:
                typeof width === 'number' && Number.isFinite(width)
                    ? Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, Math.round(width)))
                    : DEFAULT_SIDEBAR_WIDTH,
            page: oneOf(SIDEBAR_PAGES, sidebar.page, d.sidebar.page),
        },
        uiScale: oneOf(UI_SCALES, saved.uiScale, d.uiScale),
        recentSymbols: cleanSymbolList(saved.recentSymbols, RECENT_LIMIT),
        favouriteSymbols: cleanSymbolList(saved.favouriteSymbols, FAVOURITE_LIMIT),
        tools: {
            cursor: oneOf(CURSOR_MODES, tools.cursor, d.tools.cursor),
            magnet: tools.magnet === true,
            stay: tools.stay === true,
        },
    };
}

/** Ghi; `false` khi không có kho hoặc kho ném lỗi (đầy, bị chặn). */
export function writeWorkspace(ws: TerminalWorkspace, storage: Storage | null): boolean {
    if (storage === null) return false;
    try {
        storage.setItem(WORKSPACE_KEY, JSON.stringify(ws));
        return true;
    } catch {
        return false;
    }
}

/** Đổi mã/khung của một ô; bật đồng bộ trục nào thì mọi ô đổi theo trục đó. */
export function applySync(
    ws: TerminalWorkspace,
    slotIndex: number,
    change: { readonly symbol?: string; readonly timeframe?: DailyTimeframe },
): TerminalWorkspace {
    if (ws.slots[slotIndex] === undefined) return ws;
    if (change.symbol === undefined && change.timeframe === undefined) return ws;
    return {
        ...ws,
        slots: ws.slots.map((slot, index) => {
            const mine = index === slotIndex;
            const symbol =
                change.symbol !== undefined && (mine || ws.sync.symbol)
                    ? change.symbol
                    : slot.symbol;
            const timeframe =
                change.timeframe !== undefined && (mine || ws.sync.timeframe)
                    ? change.timeframe
                    : slot.timeframe;
            return symbol === slot.symbol && timeframe === slot.timeframe
                ? slot
                : { ...slot, symbol, timeframe };
        }),
    };
}

/** Mã thêm vào đầu danh sách gần đây (không trùng, tối đa 8). Mã sai dạng bị bỏ qua. */
export function rememberSymbol(ws: TerminalWorkspace, symbol: string): TerminalWorkspace {
    if (!SYMBOL_PATTERN.test(symbol)) return ws;
    const rest = ws.recentSymbols.filter((s) => s !== symbol);
    return { ...ws, recentSymbols: [symbol, ...rest].slice(0, RECENT_LIMIT) };
}

export function toggleFavouriteSymbol(ws: TerminalWorkspace, symbol: string): TerminalWorkspace {
    if (!SYMBOL_PATTERN.test(symbol)) return ws;
    if (ws.favouriteSymbols.includes(symbol))
        return { ...ws, favouriteSymbols: ws.favouriteSymbols.filter((s) => s !== symbol) };
    if (ws.favouriteSymbols.length >= FAVOURITE_LIMIT) return ws;
    return { ...ws, favouriteSymbols: [...ws.favouriteSymbols, symbol] };
}

/** Mã trên URL vào ô đang chọn (qua `applySync`) và vào danh sách gần đây. */
export function openSymbol(ws: TerminalWorkspace, symbol: string): TerminalWorkspace {
    if (!SYMBOL_PATTERN.test(symbol)) return ws;
    return rememberSymbol(applySync(ws, ws.activeSlot, { symbol }), symbol);
}

/** Không đổi `slots`: đổi lại bố cục thì các ô ẩn vẫn còn nguyên. */
export function setLayout(ws: TerminalWorkspace, layout: LayoutId): TerminalWorkspace {
    const shown = SLOTS_PER_LAYOUT[layout];
    return {
        ...ws,
        layout,
        activeSlot: ws.activeSlot < shown ? ws.activeSlot : 0,
        maximizedSlot:
            ws.maximizedSlot !== null && ws.maximizedSlot < shown ? ws.maximizedSlot : null,
    };
}

/** Mã và khung đổi qua `applySync` (để đồng bộ), nên không nằm trong `patch`. */
export function setSlot(
    ws: TerminalWorkspace,
    index: number,
    patch: Partial<Omit<ChartSlot, 'symbol' | 'timeframe'>>,
): TerminalWorkspace {
    if (ws.slots[index] === undefined) return ws;
    return {
        ...ws,
        slots: ws.slots.map((slot, i) => (i === index ? { ...slot, ...patch } : slot)),
    };
}

/** Các ô đang hiện: điện thoại một ô, phóng to một ô, còn lại theo bố cục. */
export function visibleSlots(ws: TerminalWorkspace, mode: LayoutMode): readonly number[] {
    if (mode === 'phone') return [ws.activeSlot];
    if (ws.maximizedSlot !== null) return [ws.maximizedSlot];
    return Array.from({ length: SLOTS_PER_LAYOUT[ws.layout] }, (_, i) => i);
}
