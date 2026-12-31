import type { AxisStyle } from './renderer/axes.js';
import type { AxisLabelStyle } from './renderer/axis-labels.js';
import type { CandleStyle } from './renderer/candlestick.js';
import type { CrosshairStyle } from './renderer/crosshair.js';
import type { GridStyle } from './renderer/grid.js';
import { DEFAULT_LINE_STYLE, type LineStyle } from './renderer/line.js';
import type { VolumeStyle } from './renderer/volume.js';
import { CHART_FONT } from './renderer/font.js';

export type ChartTheme = 'dark' | 'light';

export interface ChartStyleSet {
    readonly axis: AxisStyle;
    readonly crosshair: CrosshairStyle;
    readonly line: LineStyle;
    readonly candle: CandleStyle;
    readonly volume: VolumeStyle;
    readonly grid: GridStyle;
    readonly axisLabel: AxisLabelStyle;
    /** Dùng cho cả đường và ô trên trục. */
    readonly previousClose: string;
    /** Nền của ảnh xuất ra. */
    readonly background: string;
}

const SHARED_FONT = CHART_FONT;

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
    // Tắt vì viền cùng màu thân chỉ tốn thêm một nét mỗi nến; vẫn đặt màu cho khi người dùng bật.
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
    // Hộp cài đặt chỉ báo đọc cùng hằng này.
    lineWidth: DEFAULT_LINE_STYLE.lineWidth,
    areaTopColor: 'rgba(61, 139, 253, 0.28)',
};

const NO_TICKS = { tickLength: 0, labelPadding: 8 } as const;

export const DARK_THEME: ChartStyleSet = {
    axis: { textColor: TEXT_MUTED, lineColor: AXIS, font: SHARED_FONT, ...NO_TICKS },
    crosshair: { color: CROSSHAIR, lineWidth: 1, dash: [6, 6], mode: 'cross' },
    line: LINE,
    candle: CANDLE,
    volume: VOLUME,
    grid: { color: GRID, lineWidth: 1 },
    axisLabel: {
        // Phải tách khỏi lưới và trục.
        background: LABEL_BG,
        textColor: TEXT,
        font: SHARED_FONT,
        paddingX: 8,
        paddingY: 2,
    },
    // Màu vàng tham chiếu.
    previousClose: REFERENCE,
    background: '#0a0d13',
};

/** Nhạt hơn màu chữ của trang, vẫn đủ 4,5:1 với chữ trắng trên nhãn giá. */
const LIGHT_UP = '#0a8049';
const LIGHT_DOWN = '#cc2434';

export const LIGHT_THEME: ChartStyleSet = {
    axis: { textColor: '#566b75', lineColor: '#d3dde0', font: SHARED_FONT, ...NO_TICKS },
    crosshair: { ...DARK_THEME.crosshair, color: '#7a8f99' },
    line: { ...LINE, color: '#1c4fc4', areaTopColor: 'rgba(28, 79, 196, 0.16)' },
    candle: {
        ...CANDLE,
        upColor: LIGHT_UP,
        downColor: LIGHT_DOWN,
        wickUpColor: LIGHT_UP,
        wickDownColor: LIGHT_DOWN,
        borderUpColor: LIGHT_UP,
        borderDownColor: LIGHT_DOWN,
    },
    volume: { upColor: 'rgba(10, 128, 73, 0.4)', downColor: 'rgba(204, 36, 52, 0.4)' },
    grid: { color: '#ebf0f2', lineWidth: 1 },
    axisLabel: {
        ...DARK_THEME.axisLabel,
        background: '#182e37',
        textColor: '#ffffff',
        // Cho nhãn nằm trên màu nhạt.
        altTextColor: '#182e37',
    },
    previousClose: '#7d5a00',
    background: '#ffffff',
};

export function themeStyles(theme: ChartTheme): ChartStyleSet {
    return theme === 'light' ? LIGHT_THEME : DARK_THEME;
}
