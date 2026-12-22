import type { AxisStyle } from './renderer/axes.js';
import type { AxisLabelStyle } from './renderer/axis-labels.js';
import type { CandleStyle } from './renderer/candlestick.js';
import type { CrosshairStyle } from './renderer/crosshair.js';
import type { GridStyle } from './renderer/grid.js';
import { DEFAULT_LINE_STYLE, type LineStyle } from './renderer/line.js';
import type { VolumeStyle } from './renderer/volume.js';
import { CHART_FONT } from './renderer/font.js';

// MERIX chỉ có giao diện tối, nên bỏ "light" và LIGHT_THEME của BI.
export type ChartTheme = 'dark';

/** Every style the renderers need, resolved for one theme. */
export interface ChartStyleSet {
    readonly axis: AxisStyle;
    readonly crosshair: CrosshairStyle;
    readonly line: LineStyle;
    readonly candle: CandleStyle;
    readonly volume: VolumeStyle;
    readonly grid: GridStyle;
    /** The boxes that follow the crosshair along both axes. */
    readonly axisLabel: AxisLabelStyle;
    /** The previous-close reference line and its axis box. */
    readonly previousClose: string;
    /** What sits behind every layer — painted into an exported image. */
    readonly background: string;
}

const SHARED_FONT = CHART_FONT;

/** Màu theo token MERIX (global constraints của kế hoạch 1a), khớp phần còn lại của trang. */
const UP = '#16c784';
const DOWN = '#f0435b';
const TEXT = '#e6e9ef';
const TEXT_MUTED = '#8e97ab';
const GRID = '#181e2a';
const AXIS = '#232a38';
const LABEL_BG = '#3a4357';
const CROSSHAIR = '#5f6a7e';
const REFERENCE = '#f2b705';
const ACCENT = '#3d8bfd';

const CANDLE: CandleStyle = {
    upColor: UP,
    downColor: DOWN,
    wickUpColor: UP,
    wickDownColor: DOWN,
    // A border in the body's own colour draws exactly what the fill already
    // does, at the cost of a second stroke per bar — so it is off, with the
    // colours set for whoever turns it on in the chart settings.
    borderVisible: false,
    borderUpColor: UP,
    borderDownColor: DOWN,
};

const VOLUME: VolumeStyle = {
    upColor: 'rgba(22, 199, 132, 0.5)',
    downColor: 'rgba(240, 67, 91, 0.5)',
};

const LINE: LineStyle = {
    color: ACCENT,
    // Hộp thoại cài đặt chỉ báo đọc cùng hằng này để đánh dấu độ dày mặc định.
    lineWidth: DEFAULT_LINE_STYLE.lineWidth,
    areaTopColor: 'rgba(61, 139, 253, 0.28)',
};

/** TradingView draws no tick marks on either axis: the grid already says where. */
const NO_TICKS = { tickLength: 0, labelPadding: 8 } as const;

export const DARK_THEME: ChartStyleSet = {
    axis: { textColor: TEXT_MUTED, lineColor: AXIS, font: SHARED_FONT, ...NO_TICKS },
    crosshair: { color: CROSSHAIR, lineWidth: 1, dash: [6, 6], mode: 'cross' },
    line: LINE,
    candle: CANDLE,
    volume: VOLUME,
    grid: { color: GRID, lineWidth: 1 },
    axisLabel: {
        // Nền nhãn con trỏ phải tách khỏi lưới và trục để đọc được.
        background: LABEL_BG,
        textColor: TEXT,
        font: SHARED_FONT,
        paddingX: 8,
        paddingY: 2,
    },
    // Đường giá tham chiếu (đóng cửa phiên trước) dùng màu vàng tham chiếu quen thuộc ở VN.
    previousClose: REFERENCE,
    background: '#0a0d13',
};

// Giữ tham số để chỗ gọi của BI không đổi; chỉ còn một theme.
export function themeStyles(_theme: ChartTheme): ChartStyleSet {
    return DARK_THEME;
}
