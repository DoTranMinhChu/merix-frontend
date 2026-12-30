// Public API barrel — the only entry point consumers may import from.
// Everything not re-exported here is internal and may change without a major
// version. Deep imports into src/ are not supported.

export { createChart, INDICATOR_HEIGHT_RATIO, VOLUME_HEIGHT_RATIO } from './core/chart.js';

export type {
    ChartOptions,
    ILineSeries,
    IPriceLayer,
    OwnScale,
    PriceLayerOptions,
    ChartEvent,
    LineSeriesOptions,
    ContextMenuEvent,
    IPriceLine,
    PriceLineOptions,
    HistoryState,
    IChart,
    ICandlestickSeries,
    IVolumeSeries,
    VolumePaneOptions,
    VolumeLayerOptions,
    IVolumeLayer,
    NavigationResult,
    ChartDisplay,
    AxisLabelBox,
    LineAxisLabel,
    VolumeProfileOptions,
    ProfileMarket,
} from './core/chart.js';

export type { VolumeProfile, ProfileRow, ProfileColors } from './renderer/volume-profile.js';
export { profileColors } from './renderer/volume-profile.js';

export type { PriceTick } from './renderer/axes.js';

export type { ChartDataSource, HistoryBase, HistoryRequest } from './data/data-source.js';

export { PRICE_SCALE_MODES, type PriceScale, type PriceScaleMode } from './scales/price-scale.js';

export { PRICE_AXIS_PLACEMENTS, type PriceAxisPlacement } from './layout/pane-layout.js';

export { TIME_RANGE_PRESETS, type TimeRangePreset } from './scales/presets.js';

export { MIN_VISIBLE_BARS } from './scales/time-scale.js';

export { priceDecimals } from './scales/price-format.js';

export { CROSSHAIR_MODES, type CrosshairMode } from './renderer/crosshair.js';

export {
    MARKER_SHAPES,
    type MarkerLocation,
    type MarkerShape,
    type MarkerSize,
} from './renderer/markers.js';

export type { SeriesMarker, DropTarget } from './core/chart.js';

export { themeStyles, type ChartTheme, type ChartStyleSet } from './theme.js';

export { numberFormat } from './renderer/intl.js';

export type {
    Bar,
    ChartSeriesType,
    DataPoint,
    EpochMs,
    LogicalRange,
    PriceRange,
    Rect,
} from './types.js';

export type { IDrawings, MagnetStrength } from './core/chart.js';
export type {
    Drawing,
    DrawingAnchor,
    DrawingKind,
    DrawingStyle,
    FibLevel,
    // Exported under its own name: LineStyle already means the chart line
    // series' style, and two meanings for one name is a bug waiting to happen.
    LineStyle as DrawingLineStyle,
    PatternBar,
    TextAlong,
} from './drawings/types.js';
export {
    KIND_STYLES,
    LINE_OPTION_KINDS,
    PROFILE_ROWS,
    PROFILE_VALUE_AREA,
    TEXT_ALONG,
    TEXT_KINDS,
} from './drawings/types.js';
export type { Placement } from './drawings/tools.js';
export type { Measurement } from './drawings/measure.js';
export type { DrawingPatch } from './drawings/store.js';
export { DRAWING_KINDS, isStrokeKind, isVariableAnchorKind } from './drawings/store.js';
export { hasLevels, levelsFor } from './drawings/levels.js';
export { SchemaError, readDrawings } from './serialization/schema.js';

export type { CandleStyle } from './renderer/candlestick.js';
export type { LinePoint, LineStyle } from './renderer/line.js';
export { DEFAULT_LINE_STYLE } from './renderer/line.js';
export { PLOT_SHAPES } from './renderer/plot-styles.js';
export type { PlotShape } from './renderer/plot-styles.js';
export type { VolumeStyle } from './renderer/volume.js';
export type { GridStyle } from './renderer/grid.js';
export type { CrosshairPosition, CrosshairStyle } from './renderer/crosshair.js';
export type { Unsubscribe } from './interaction/pointer.js';
