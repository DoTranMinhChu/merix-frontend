// Không gian làm việc của terminal (khoá `merix.workspace`), dựa trên phần lưới, ô, đồng bộ,
// thanh bên, cỡ giao diện, mã gần đây và ưa thích của broker_intelligence `workspace/storage.ts`
// (`750b1eb`); đã sửa: bỏ khoá ô, tách danh mục theo dõi sang `watchlists.ts`; chỉ báo của mỗi ô là
// danh sách `IndicatorInstance` (bản 2), bản 1 lưu `quick` được chuyển khi đọc. Bản 3 thêm khung
// tuỳ chỉnh, kiểu biến đổi nến, thang giá và so sánh theo ô, cùng cài đặt biểu đồ và bảng dưới
// (phần trường lấy từ `ChartSlot`/`ChartTypeParams`/`addComparison` của BI, viết lại theo kho này).
// Bản 4 cùng hình dạng với bản 3: nó đánh dấu lần chuyển thanh bên từ "Theo dõi" (mặc định cũ) sang
// dự báo, để trang người dùng chọn sau đó được giữ.
// Đọc chịu mọi dữ liệu hỏng, từng trường hỏng về mặc định của chính nó. Hàm đọc không bao giờ ghi;
// chỉ người gọi ghi, và chỉ khi người dùng đổi gì đó.
// Tab khác ghi `merix.workspace` thì store (`state/workspace.ts`) đọc theo, trừ mã đang xem.
import { PRICE_SCALE_MODES, type PriceScaleMode } from '@merix/chart';
import { parseChartTimeframe, type ChartTimeframe } from '@merix/market';
import { DEFAULT_ASSET_CHART_STATE, RANGES, SERIES_TYPES } from '../assetChart';
import {
    HEX_COLOUR,
    readIndicators,
    readUnknown,
    withUnknown,
    type IndicatorInstance,
    type UnknownIndicator,
} from '../indicators/instance';
import { QUICK_INDICATORS, quickInstance, type QuickId } from '../indicators/quick';
import { saveDoc, type SaveOutcome } from './saveDoc';
import { SYMBOL_PATTERN } from './watchlists';
import type { LayoutMode } from './layout-mode';

export { SYMBOL_PATTERN };

export const WORKSPACE_KEY = 'merix.workspace';
/** Trang mã cũ lưu riêng cài đặt biểu đồ của nó ở đây. */
export const ASSET_CHART_KEY = 'merix.assetChart';
export const WORKSPACE_VERSION = 4;
/** Các bản đọc được; bản cũ ra `WORKSPACE_VERSION` trong bộ nhớ. */
const READABLE_VERSIONS = [1, 2, 3, WORKSPACE_VERSION] as const;
type ReadableVersion = (typeof READABLE_VERSIONS)[number];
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
/** Trang của biểu đồ trước, rồi tới trang nói về mã đang xem. */
export const SIDEBAR_PAGES = [
    'watchlist',
    'objects',
    'alerts',
    'forecast',
    'news',
    'peers',
] as const;
/** `sessions` chỉ là thẻ riêng trên điện thoại (nơi khác nằm dưới dự báo), nên không được lưu. */
export type SidebarPage = (typeof SIDEBAR_PAGES)[number] | 'sessions';
/** Bốn trang nói về mã, theo thứ tự thẻ trên điện thoại. */
export const SYMBOL_PAGES = ['forecast', 'sessions', 'news', 'peers'] as const;
export type SymbolPage = (typeof SYMBOL_PAGES)[number];
export const isSymbolPage = (page: string | undefined): page is SymbolPage =>
    (SYMBOL_PAGES as readonly (string | undefined)[]).includes(page);
// Hình vẽ luôn dùng chung theo mã, nên không có trục "hình vẽ": `priceBasis` là của từng mã, tài
// liệu theo tài khoản (dự án 2) cũng có khoá là mã, và nút "drawings" của BI chưa từng nối vào đâu.
export const SYNC_AXES = ['symbol', 'timeframe', 'crosshair', 'timeRange'] as const;
export type SyncAxis = (typeof SYNC_AXES)[number];
/** Con trỏ khi không có công cụ vẽ nào bật; lấy từ BI `workspace/storage.ts`. */
export const CURSOR_MODES = ['cross', 'dot', 'arrow', 'eraser'] as const;
export type CursorMode = (typeof CURSOR_MODES)[number];
export const MIN_SIDEBAR_WIDTH = 260;
export const MAX_SIDEBAR_WIDTH = 560;
const DEFAULT_SIDEBAR_WIDTH = 354;
const RECENT_LIMIT = 8;
export const FAVOURITE_LIMIT = 50;

export type SeriesType = (typeof SERIES_TYPES)[number];
export type RangeId = (typeof RANGES)[number];

export const MAX_COMPARE = 5;
export const MIN_PANEL_HEIGHT = 140;
export const MAX_PANEL_HEIGHT = 720;
export const DEFAULT_PANEL_HEIGHT = 240;
/** Thẻ của bảng dưới, theo thứ tự hiện. */
export const PANEL_TABS = ['editor', 'data', 'results', 'tester'] as const;
export type PanelTab = (typeof PANEL_TABS)[number];

export const CHART_DATA_TYPES = [
    'regular',
    'heikinAshi',
    'renko',
    'kagi',
    'pointAndFigure',
    'lineBreak',
] as const;
export type ChartDataType = (typeof CHART_DATA_TYPES)[number];
export interface ChartTypeSize {
    readonly kind: 'atr' | 'percent' | 'fixed';
    readonly value: number;
}
export interface ChartTypeParams {
    /** `atr` hoặc `fixed`. */
    readonly renkoBox: ChartTypeSize;
    readonly kagiReversal: ChartTypeSize;
    /** `atr` hoặc `fixed`. */
    readonly pnfBox: ChartTypeSize;
    /** Nguyên 1–10. */
    readonly pnfReversal: number;
    /** Nguyên 1–10. */
    readonly lineBreakLines: number;
}
export const DEFAULT_CHART_TYPE_PARAMS: ChartTypeParams = {
    renkoBox: { kind: 'atr', value: 14 },
    kagiReversal: { kind: 'percent', value: 1 },
    pnfBox: { kind: 'atr', value: 14 },
    pnfReversal: 3,
    lineBreakLines: 3,
};
export interface SlotScale {
    readonly mode: PriceScaleMode;
    readonly inverted: boolean;
    readonly side: 'left' | 'right';
}
export interface CompareEntry {
    readonly symbol: string;
    readonly hidden?: true;
}

export interface ChartSlot {
    readonly symbol: string;
    /** `1D`/`1W`/`1M` hoặc khung tuỳ chỉnh dạng chuẩn (`3D`, `2W`, `6M`). */
    readonly timeframe: ChartTimeframe;
    readonly seriesType: SeriesType;
    readonly range: RangeId;
    readonly indicators: readonly IndicatorInstance[];
    /** Chỉ để ghi lại: không hiện, không vào liên kết chia sẻ hay mẫu lưu từ ô. */
    readonly unknownIndicators?: readonly UnknownIndicator[];
    readonly chartType: ChartDataType;
    readonly chartTypeParams: ChartTypeParams;
    readonly realPrices: boolean;
    readonly scale: SlotScale;
    /** Tối đa `MAX_COMPARE`, không trùng. Mục trùng mã của ô vẫn giữ, chỉ không vẽ. */
    readonly compare: readonly CompareEntry[];
    /** Thang trước khi so sánh bật phần trăm, để trả lại khi gỡ mục cuối. */
    readonly scaleBeforeCompare: PriceScaleMode | null;
}

/** Chỉ lưu trường người dùng đổi; thiếu là mặc định của ô. Màu dạng `#rrggbb`. */
export interface ChartSettings {
    readonly upColor?: string;
    readonly downColor?: string;
    readonly wickUpColor?: string;
    readonly wickDownColor?: string;
    readonly borderVisible?: boolean;
    /** Thiếu là tự động. */
    readonly precision?: 0 | 1 | 2 | 3 | 4;
    readonly lastPriceLine?: boolean;
    readonly previousCloseLine?: boolean;
    /** Engine `setRangeLabels`. */
    readonly highLowLabels?: boolean;
    /** Engine `setIndicatorValueLabels`. */
    readonly indicatorValues?: boolean;
    /** Nguyên 0–50 nến. */
    readonly rightMargin?: number;
    readonly gridHorizontal?: boolean;
    readonly gridVertical?: boolean;
    readonly gridColor?: string;
    readonly crosshairColor?: string;
    /** Tên mã mờ giữa biểu đồ. */
    readonly watermark?: boolean;
    /** Dấu sự kiện doanh nghiệp; thiếu là bật. */
    readonly events?: boolean;
}

/** Giá trị của ô khi trường thiếu; số lẻ thiếu là "Tự động" nên không nằm đây. */
export type ChartSettingsDefaults = Required<Omit<ChartSettings, 'precision'>>;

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
    readonly version: typeof WORKSPACE_VERSION;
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
    /** Dùng chung cho mọi ô. */
    readonly chartSettings: ChartSettings;
    /** Bảng dưới; chiều cao `MIN_PANEL_HEIGHT`–`MAX_PANEL_HEIGHT`. */
    readonly panel: { readonly open: boolean; readonly height: number; readonly tab: PanelTab };
}

/** Dùng cho Task 7–8 (PF4). */
export type SyncState = TerminalWorkspace['sync'];

const DEFAULT_SYMBOLS = ['VNINDEX', 'FPT', 'HPG', 'VCB', 'MWG', 'VIC', 'TCB', 'VNM'];

export const DEFAULT_WORKSPACE: TerminalWorkspace = {
    version: WORKSPACE_VERSION,
    layout: 'single',
    activeSlot: 0,
    maximizedSlot: null,
    slots: DEFAULT_SYMBOLS.map((symbol) => ({
        symbol,
        timeframe: DEFAULT_ASSET_CHART_STATE.timeframe,
        seriesType: DEFAULT_ASSET_CHART_STATE.seriesType,
        range: DEFAULT_ASSET_CHART_STATE.range,
        indicators: DEFAULT_ASSET_CHART_STATE.quick.map((id) => quickInstance(id)),
        chartType: 'regular',
        // Mỗi ô một bản riêng: `reconcile` của store sửa tại chỗ, đối tượng dùng chung sẽ lan sang ô khác.
        chartTypeParams: structuredClone(DEFAULT_CHART_TYPE_PARAMS),
        realPrices: true,
        scale: { mode: 'linear', inverted: false, side: 'right' },
        compare: [],
        scaleBeforeCompare: null,
    })),
    sync: { symbol: false, timeframe: false, crosshair: false, timeRange: false },
    sidebar: { collapsed: false, width: DEFAULT_SIDEBAR_WIDTH, page: 'forecast' },
    uiScale: 1,
    recentSymbols: [],
    favouriteSymbols: [],
    tools: { cursor: 'cross', magnet: false, stay: false },
    chartSettings: {},
    panel: { open: false, height: DEFAULT_PANEL_HEIGHT, tab: 'data' },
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

const intIn = (v: unknown, min: number, max: number): v is number =>
    typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max;

/** Miền của `ChartTypeSize.value` theo `kind`. */
const SIZE_OK: Readonly<Record<ChartTypeSize['kind'], (v: number) => boolean>> = {
    atr: (v) => intIn(v, 1, 100),
    percent: (v) => v >= 0.01 && v <= 50,
    fixed: (v) => v > 0 && v <= 1e9,
};

function readSize(
    raw: unknown,
    kinds: readonly ChartTypeSize['kind'][],
    fallback: ChartTypeSize,
): ChartTypeSize {
    if (!isObject(raw)) return { ...fallback };
    const { kind, value } = raw;
    return kinds.includes(kind as ChartTypeSize['kind']) &&
        typeof value === 'number' &&
        SIZE_OK[kind as ChartTypeSize['kind']](value)
        ? { kind: kind as ChartTypeSize['kind'], value }
        : { ...fallback };
}

function readChartTypeParams(raw: unknown): ChartTypeParams {
    const p = isObject(raw) ? raw : {};
    const d = DEFAULT_CHART_TYPE_PARAMS;
    return {
        renkoBox: readSize(p.renkoBox, ['atr', 'fixed'], d.renkoBox),
        kagiReversal: readSize(p.kagiReversal, ['atr', 'percent', 'fixed'], d.kagiReversal),
        pnfBox: readSize(p.pnfBox, ['atr', 'fixed'], d.pnfBox),
        pnfReversal: intIn(p.pnfReversal, 1, 10) ? p.pnfReversal : d.pnfReversal,
        lineBreakLines: intIn(p.lineBreakLines, 1, 10) ? p.lineBreakLines : d.lineBreakLines,
    };
}

function readCompare(raw: unknown): CompareEntry[] {
    if (!Array.isArray(raw)) return [];
    const out: CompareEntry[] = [];
    for (const entry of raw) {
        const symbol = isObject(entry) ? cleanSymbol(entry.symbol) : null;
        if (symbol === null || out.some((each) => each.symbol === symbol)) continue;
        out.push(isObject(entry) && entry.hidden === true ? { symbol, hidden: true } : { symbol });
        if (out.length === MAX_COMPARE) break;
    }
    return out;
}

/** Cũng là bộ đọc ô của mẫu biểu đồ và liên kết chia sẻ. */
export function readSlot(raw: unknown, fallback: ChartSlot, version: ReadableVersion): ChartSlot {
    const s = isObject(raw) ? raw : {};
    const stored = version === 1 ? s.quick : s.indicators;
    const scale = isObject(s.scale) ? s.scale : {};
    const compare = readCompare(s.compare);
    const mode = oneOf(PRICE_SCALE_MODES, scale.mode, fallback.scale.mode);
    // Đang so sánh thì thang khoá ở phần trăm; thang khác đã lưu thành thang trả lại khi gỡ mã cuối.
    const before =
        compare.length > 0
            ? (oneOf(PRICE_SCALE_MODES, s.scaleBeforeCompare, null) ??
              (mode === 'percentage' ? null : mode))
            : null;
    return {
        symbol: cleanSymbol(s.symbol) ?? fallback.symbol,
        // Chỉ nhận dạng chuẩn: kho luôn ghi dạng chuẩn, chuỗi khác là hỏng.
        timeframe:
            typeof s.timeframe === 'string' && parseChartTimeframe(s.timeframe) === s.timeframe
                ? s.timeframe
                : fallback.timeframe,
        seriesType: oneOf(SERIES_TYPES, s.seriesType, fallback.seriesType),
        range: oneOf(RANGES, s.range, fallback.range),
        // Thiếu hay không phải mảng thì bộ mặc định; mảng rỗng là người dùng đã gỡ hết.
        indicators: !Array.isArray(stored)
            ? fallback.indicators
            : version === 1
              ? migrateQuick(stored)
              : readIndicators(stored),
        chartType: oneOf(CHART_DATA_TYPES, s.chartType, fallback.chartType),
        chartTypeParams: readChartTypeParams(s.chartTypeParams),
        realPrices: typeof s.realPrices === 'boolean' ? s.realPrices : fallback.realPrices,
        scale: {
            mode: compare.length > 0 ? 'percentage' : mode,
            inverted: scale.inverted === true,
            side: oneOf(['left', 'right'] as const, scale.side, fallback.scale.side),
        },
        compare,
        // Không còn mục so sánh nào thì không còn thang nào để trả lại.
        scaleBeforeCompare: before,
    };
}

const COLOUR_SETTINGS = [
    'upColor',
    'downColor',
    'wickUpColor',
    'wickDownColor',
    'gridColor',
    'crosshairColor',
] as const;
const FLAG_SETTINGS = [
    'borderVisible',
    'lastPriceLine',
    'previousCloseLine',
    'highLowLabels',
    'indicatorValues',
    'gridHorizontal',
    'gridVertical',
    'watermark',
    'events',
] as const;

/** Chỉ giữ trường đúng kiểu, đúng miền; khoá lạ (kể cả `__proto__`) không được chép. */
export function readChartSettings(raw: unknown): ChartSettings {
    const s = isObject(raw) ? raw : {};
    const out: Record<string, unknown> = {};
    for (const key of COLOUR_SETTINGS) {
        const v = s[key];
        if (typeof v === 'string' && HEX_COLOUR.test(v)) out[key] = v;
    }
    for (const key of FLAG_SETTINGS) if (typeof s[key] === 'boolean') out[key] = s[key];
    if (intIn(s.precision, 0, 4)) out.precision = s.precision;
    if (intIn(s.rightMargin, 0, 50)) out.rightMargin = s.rightMargin;
    return out as ChartSettings;
}

/**
 * Đọc từng trường; trường hỏng về mặc định của chính trường đó. JSON hỏng hay phiên bản lạ thì mặc
 * định cả bộ. Bản 1 tới 3 đọc được và ra bản 4 (trường mới về mặc định), nhưng không ghi lại: khoá
 * chỉ thành bản 4 ở lần ghi đầu do người dùng đổi gì đó.
 */
export function readWorkspace(raw: string | null): TerminalWorkspace {
    let saved: unknown;
    try {
        saved = JSON.parse(raw ?? 'null');
    } catch {
        return DEFAULT_WORKSPACE;
    }
    if (!isObject(saved) || !READABLE_VERSIONS.includes(saved.version as ReadableVersion))
        return DEFAULT_WORKSPACE;
    const version = saved.version as ReadableVersion;

    const d = DEFAULT_WORKSPACE;
    const layout = oneOf(LAYOUTS, saved.layout, d.layout);
    const shown = SLOTS_PER_LAYOUT[layout];
    const rawSlots = Array.isArray(saved.slots) ? (saved.slots as unknown[]) : [];
    const sync = isObject(saved.sync) ? saved.sync : {};
    const sidebar = isObject(saved.sidebar) ? saved.sidebar : {};
    const width = sidebar.width;
    const tools = isObject(saved.tools) ? saved.tools : {};
    const panel = isObject(saved.panel) ? saved.panel : {};
    const height = panel.height;

    return {
        version: WORKSPACE_VERSION,
        layout,
        activeSlot: inRange(saved.activeSlot, shown) ? saved.activeSlot : 0,
        maximizedSlot: inRange(saved.maximizedSlot, shown) ? saved.maximizedSlot : null,
        slots: d.slots.map((slot, i) => {
            const raw = rawSlots[i];
            // Ngoài `readSlot`: hàm đó cũng đọc liên kết của người lạ, thứ không được để lại mục rác.
            return {
                ...readSlot(raw, slot, version),
                ...(isObject(raw) && readUnknown(raw.indicators)),
            };
        }),
        sync: Object.fromEntries(SYNC_AXES.map((a) => [a, sync[a] === true])) as SyncState,
        sidebar: {
            collapsed: sidebar.collapsed === true,
            width:
                typeof width === 'number' && Number.isFinite(width)
                    ? Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, Math.round(width)))
                    : DEFAULT_SIDEBAR_WIDTH,
            // Trước bản 4, "Theo dõi" là mặc định và "Chi tiết mã" là một trang: nay là dự báo.
            page:
                version < 4 && (sidebar.page === 'watchlist' || sidebar.page === 'details')
                    ? 'forecast'
                    : oneOf(SIDEBAR_PAGES, sidebar.page, d.sidebar.page),
        },
        uiScale: oneOf(UI_SCALES, saved.uiScale, d.uiScale),
        recentSymbols: cleanSymbolList(saved.recentSymbols, RECENT_LIMIT),
        favouriteSymbols: cleanSymbolList(saved.favouriteSymbols, FAVOURITE_LIMIT),
        tools: {
            cursor: oneOf(CURSOR_MODES, tools.cursor, d.tools.cursor),
            magnet: tools.magnet === true,
            stay: tools.stay === true,
        },
        chartSettings: readChartSettings(saved.chartSettings),
        panel: {
            open: panel.open === true,
            // Thẻ lọc mã đã thành trang riêng `/scan`.
            tab: oneOf(PANEL_TABS, panel.tab === 'scan' ? 'tester' : panel.tab, d.panel.tab),
            // Ngoài miền là hỏng, về mặc định (khác `setPanel`, nơi kẹp giá trị người dùng kéo).
            height:
                typeof height === 'number' &&
                height >= MIN_PANEL_HEIGHT &&
                height <= MAX_PANEL_HEIGHT
                    ? Math.round(height)
                    : DEFAULT_PANEL_HEIGHT,
        },
    };
}

const parsed = (raw: string | null): Record<string, unknown> | null => {
    try {
        const value: unknown = JSON.parse(raw ?? 'null');
        return isObject(value) ? value : null;
    } catch {
        return null;
    }
};

/**
 * Cài đặt của trang mã cũ thành không gian làm việc của người chưa từng mở `/chart`: nó đúng là các
 * trường của ô đầu ở bản 1.
 */
export function fromAssetChart(raw: string | null): string | null {
    const slot = parsed(raw);
    return slot && JSON.stringify({ version: 1, slots: [slot] });
}

/**
 * Bản của máy khác sắp thay bản trên máy. Nó viết trước bản 4 thì "Theo dõi" người dùng đã chọn ở đây
 * không được bị đổi thêm lần nữa: ra bản 4 mang theo lựa chọn đó.
 */
export function keepChosenPage(incoming: string, device: string | null): string {
    const [theirs, mine] = [parsed(incoming), readWorkspace(device)];
    const older = typeof theirs?.version === 'number' && theirs.version < WORKSPACE_VERSION;
    const next = readWorkspace(incoming);
    if (!older || next === DEFAULT_WORKSPACE || mine.sidebar.page !== 'watchlist') return incoming;
    return JSON.stringify(stored({ ...next, sidebar: { ...next.sidebar, page: 'watchlist' } }));
}

const stored = (ws: TerminalWorkspace) => ({ ...ws, slots: ws.slots.map(withUnknown) });

export const writeWorkspace = (ws: TerminalWorkspace, storage: Storage | null): SaveOutcome =>
    saveDoc(storage, WORKSPACE_KEY, stored(ws), (old) =>
        READABLE_VERSIONS.includes(old.version as ReadableVersion),
    );

/**
 * Đổi mã/khung của một ô; bật đồng bộ trục nào thì mọi ô đổi theo trục đó. Khung không ở dạng chuẩn
 * bị bỏ qua: ghi vào thì lần đọc sau cũng bỏ nó.
 */
export function applySync(
    ws: TerminalWorkspace,
    slotIndex: number,
    request: { readonly symbol?: string; readonly timeframe?: ChartTimeframe },
): TerminalWorkspace {
    const tf = request.timeframe;
    const change = {
        symbol: request.symbol,
        timeframe: tf !== undefined && parseChartTimeframe(tf) === tf ? tf : undefined,
    };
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

/**
 * Thêm mã so sánh vào ô. Mục đầu tiên nhớ thang đang dùng rồi bật phần trăm. Mã sai mẫu, trùng, đã
 * đủ `MAX_COMPARE` hay ô không tồn tại thì trả nguyên `ws`. `at`: chỗ chèn (hoàn tác gỡ); thiếu là cuối.
 */
export function addComparison(
    ws: TerminalWorkspace,
    index: number,
    symbol: string,
    at = Infinity,
): TerminalWorkspace {
    const slot = ws.slots[index];
    const clean = cleanSymbol(symbol);
    if (
        slot === undefined ||
        clean === null ||
        slot.compare.length >= MAX_COMPARE ||
        slot.compare.some((each) => each.symbol === clean)
    )
        return ws;
    const compare = slot.compare.toSpliced(Math.max(0, at), 0, { symbol: clean });
    if (slot.compare.length > 0) return setSlot(ws, index, { compare });
    return setSlot(ws, index, {
        compare,
        scaleBeforeCompare: slot.scale.mode,
        scale: { ...slot.scale, mode: 'percentage' },
    });
}

/**
 * Gỡ mã so sánh. Gỡ mục cuối thì trả thang đã nhớ (không nhớ thì tuyến tính): trong lúc so sánh thang
 * khoá ở phần trăm (`scaleLocked`).
 */
export function removeComparison(
    ws: TerminalWorkspace,
    index: number,
    symbol: string,
): TerminalWorkspace {
    const slot = ws.slots[index];
    const clean = cleanSymbol(symbol);
    if (!slot?.compare.some((each) => each.symbol === clean)) return ws;
    const compare = slot.compare.filter((each) => each.symbol !== clean);
    if (compare.length > 0) return setSlot(ws, index, { compare });
    return setSlot(ws, index, {
        compare,
        scaleBeforeCompare: null,
        scale: { ...slot.scale, mode: slot.scaleBeforeCompare ?? 'linear' },
    });
}

/** Đang so sánh thì thang khoá ở phần trăm: công tắc tắt, phím không đổi gì. */
export const scaleLocked = (slot: ChartSlot): boolean => slot.compare.length > 0;

/**
 * Công tắc và phím bật tắt thang log hay phần trăm: bấm lại thang đang bật thì về tuyến tính. Đang so
 * sánh thì không đổi gì (`scaleLocked`).
 */
export function toggleScaleMode(
    slot: ChartSlot,
    mode: 'logarithmic' | 'percentage',
): Pick<ChartSlot, 'scale'> {
    if (scaleLocked(slot)) return { scale: slot.scale };
    return { scale: { ...slot.scale, mode: slot.scale.mode === mode ? 'linear' : mode } };
}

export function toggleComparisonHidden(
    ws: TerminalWorkspace,
    index: number,
    symbol: string,
): TerminalWorkspace {
    const slot = ws.slots[index];
    const clean = cleanSymbol(symbol);
    if (clean === null || !slot?.compare.some((each) => each.symbol === clean)) return ws;
    return setSlot(ws, index, {
        compare: slot.compare.map((each) =>
            each.symbol !== clean
                ? each
                : each.hidden
                  ? { symbol: clean }
                  : { symbol: clean, hidden: true as const },
        ),
    });
}

/**
 * `undefined` xoá trường (về mặc định của ô); giá trị sai kiểu hay sai miền bị bỏ qua, giữ giá trị
 * đang có. Không đổi gì thì trả nguyên `ws`, để store không ghi.
 */
export function setChartSettings(
    ws: TerminalWorkspace,
    patch: { [K in keyof ChartSettings]?: ChartSettings[K] | undefined },
): TerminalWorkspace {
    const next: Record<string, unknown> = { ...ws.chartSettings, ...readChartSettings(patch) };
    for (const [key, value] of Object.entries(patch)) if (value === undefined) delete next[key];
    const before = ws.chartSettings as Record<string, unknown>;
    const keys = Object.keys(next);
    const same =
        keys.length === Object.keys(before).length && keys.every((k) => next[k] === before[k]);
    return same ? ws : { ...ws, chartSettings: next as ChartSettings };
}

export function resetChartSettings(ws: TerminalWorkspace): TerminalWorkspace {
    return Object.keys(ws.chartSettings).length === 0 ? ws : { ...ws, chartSettings: {} };
}

/**
 * Chiều cao kẹp vào `MIN_PANEL_HEIGHT`–`MAX_PANEL_HEIGHT`; không hữu hạn thì giữ chiều cao cũ.
 * Không đổi gì thì trả nguyên `ws`.
 */
export function setPanel(
    ws: TerminalWorkspace,
    patch: Partial<TerminalWorkspace['panel']>,
): TerminalWorkspace {
    const h = patch.height;
    const open = patch.open ?? ws.panel.open;
    const height =
        h !== undefined && Number.isFinite(h)
            ? Math.min(MAX_PANEL_HEIGHT, Math.max(MIN_PANEL_HEIGHT, Math.round(h)))
            : ws.panel.height;
    const tab = patch.tab ?? ws.panel.tab;
    return open === ws.panel.open && height === ws.panel.height && tab === ws.panel.tab
        ? ws
        : { ...ws, panel: { open, height, tab } };
}

/** Các ô đang hiện: điện thoại một ô, phóng to một ô, còn lại theo bố cục. */
export function visibleSlots(ws: TerminalWorkspace, mode: LayoutMode): readonly number[] {
    if (mode === 'phone') return [ws.activeSlot];
    if (ws.maximizedSlot !== null) return [ws.maximizedSlot];
    return Array.from({ length: SLOTS_PER_LAYOUT[ws.layout] }, (_, i) => i);
}
