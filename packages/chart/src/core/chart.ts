import { BarSeriesStore } from '../data/series-store.js';
import {
    HistoryLoader,
    type ChartDataSource,
    type HistoryBase,
    type LoadOutcome,
} from '../data/data-source.js';
import { PaneLayout, type PriceAxisPlacement } from '../layout/pane-layout.js';
import {
    drawMarkers,
    type MarkerLocation,
    type MarkerShape,
    type MarkerSize,
} from '../renderer/markers.js';
import {
    drawEventMarkers,
    drawPreviousClose,
    drawPriceLine,
    drawRangeLabels,
    drawSessionBands,
    drawWatermark,
    type EventMarker,
    type ShadedBand,
} from '../renderer/overlays.js';
import { indexAtOrAfter, presetStartTime, rangeForPreset } from '../scales/presets.js';
import { LAYER_ORDER, LayerStack, type ContextFactory } from '../renderer/layer-stack.js';
import { RenderScheduler } from '../renderer/render-scheduler.js';
import { drawCandlesticks, type CandleStyle } from '../renderer/candlestick.js';
import { drawOhlcBars } from '../renderer/ohlc.js';
import { drawArea, drawLine, type LinePoint, type LineStyle } from '../renderer/line.js';
import {
    DEFAULT_BASELINE,
    drawBand,
    drawBars,
    drawCrosses,
    drawDots,
    drawStepLine,
    type PlotShape,
} from '../renderer/plot-styles.js';
import { drawVolume, type VolumeStyle } from '../renderer/volume.js';
import { numberFormat } from '../renderer/intl.js';
import {
    computeVolumeProfile,
    drawVolumeProfile,
    profileColors,
    type VolumeProfile,
    type BarSource,
    type ProfileColors,
} from '../renderer/volume-profile.js';
import { drawGrid, type GridStyle, type GridVisibility } from '../renderer/grid.js';
import {
    DEFAULT_TIME_ZONE,
    drawPriceAxis,
    drawTimeAxis,
    MIN_PRICE_TICKS,
    PANE_PRICE_LABEL_SPACING,
    priceTicks,
    timeTicks,
    type AxisStyle,
    type PriceTick,
} from '../renderer/axes.js';
import {
    drawPriceLabel,
    drawTimeLabel,
    naturalLabelTop,
    priceLabelHeight,
    stackLabels,
    type AxisLabelStyle,
    type LabelRequest,
} from '../renderer/axis-labels.js';
import {
    drawCrosshair,
    type CrosshairPosition,
    type CrosshairStyle,
} from '../renderer/crosshair.js';
import {
    anchorCountFor,
    DrawingStore,
    isVariableAnchorKind,
    type DrawingPatch,
} from '../drawings/store.js';
import { CommandStack } from '../drawings/commands.js';
import { DrawingTools, type DrawingPreview, type Placement } from '../drawings/tools.js';
import { isForecast, MEASURE_KINDS, measurement, type Measurement } from '../drawings/measure.js';
import { drawDrawings } from '../drawings/render.js';
import {
    ANNOTATION_HEIGHT,
    circleRadius,
    hitTest,
    MOUSE_TOLERANCE,
    STANDS_ABOVE_ANCHOR,
    textExtent,
    TOUCH_HANDLE_RADIUS,
    TOUCH_TOLERANCE,
    type HitTolerance,
} from '../drawings/hit-test.js';
import { createProjection, type DrawingProjection } from '../drawings/projection.js';
import {
    DEFAULT_DRAWING_STYLE,
    PROFILE_ROWS,
    PROFILE_VALUE_AREA,
    KIND_STYLES,
    PATTERN_BARS_MAX,
    TEXT_KINDS,
    type Drawing,
    type DrawingAnchor,
    type DrawingKind,
    type DrawingStyle,
    type FibLevel,
    type DrawingContext,
    type PatternBar,
} from '../drawings/types.js';
import {
    CHART_SCHEMA_VERSION,
    deserializeChartState,
    serializeChartState,
    type SavedViewport,
} from '../serialization/schema.js';
import { follow, inkOn, inkStyle } from '../ink.js';
import {
    DARK_THEME,
    LIGHT_THEME,
    themeStyles,
    type ChartStyleSet,
    type ChartTheme,
} from '../theme.js';
import { DEFAULT_MARGIN_RATIO, PriceScale, type PriceScaleMode } from '../scales/price-scale.js';
import { DEFAULT_BAR_SPACING, TimeScale } from '../scales/time-scale.js';
import { priceDecimals } from '../scales/price-format.js';
import { PointerController, type PointerKind, type Unsubscribe } from '../interaction/pointer.js';
import type { Bar, ChartSeriesType, EpochMs, PriceRange, Rect } from '../types.js';

export type { ChartTheme };

export type { ChartSeriesType };

const SERIES_TYPES: readonly ChartSeriesType[] = ['candlestick', 'bar', 'line', 'area'];

export interface ChartOptions {
    readonly theme?: ChartTheme;
    /** BCP 47 tag used for axis formatting. Defaults to `en`. */
    readonly locale?: string;
    /** IANA zone the exchange trades in, e.g. `Asia/Ho_Chi_Minh`. Defaults to UTC. */
    readonly timeZone?: string;
    /** Track the container's size. Defaults to true where ResizeObserver exists. */
    readonly autoSize?: boolean;
    readonly width?: number;
    readonly height?: number;
    /** Host adaptation seam: frame scheduling. Defaults to the global rAF. */
    readonly requestFrame?: (callback: FrameRequestCallback) => number;
    readonly cancelFrame?: (handle: number) => void;
    /** Host adaptation seam: how a drawing context is obtained from a canvas. */
    readonly contextFactory?: ContextFactory;
    /**
     * Whether the screen is mainly worked with a finger, which shows a grip on
     * each pane divider. Defaults to the `(pointer: coarse)` media query; the
     * grip also appears once a finger has touched the chart.
     */
    readonly coarsePointer?: boolean;
    /**
     * The id a new drawing gets. A host with several charts gives ids unique
     * across all of them, so something kept by drawing id (an alert) follows
     * that drawing and no other chart's. Default: `d1`, `d2`… per chart.
     */
    readonly drawingId?: () => string;
    /**
     * Mã một nhóm hình mới (`g-<uuid>` ở MERIX), để mã nhóm không trùng giữa các
     * ô và các lần nạp. Không có thì `g1`, `g2`… theo từng biểu đồ.
     */
    readonly groupId?: () => string;
}

export interface ICandlestickSeries {
    setData(bars: readonly Bar[]): void;
    /**
     * Apply one bar. Replaces the last bar when the timestamp matches and appends
     * when it is newer. An older timestamp is a caller bug and throws rather than
     * silently reordering history.
     */
    update(bar: Bar): void;
}

export interface IVolumeSeries {
    setStyle(style: Partial<VolumeStyle>): void;
}

export interface VolumePaneOptions {
    /**
     * Draw the histogram along the bottom of the price pane, under the candles,
     * instead of in a pane of its own — TradingView's default.
     *
     * An overlay has no axis labels, no grid of its own and no divider to drag:
     * it is a shape along the floor of the chart, read against the candles
     * above it rather than against a scale. Fixed when the volume is added.
     */
    readonly overlay?: boolean;
}

export interface VolumeLayerOptions {
    readonly paneId: string;
    /**
     * "base": the pane is volume's own, autoscaled to [0, maxVolume] with compact
     * axis labels. "overlay": a histogram on a hidden scale along the pane's floor.
     * The caller decides — the engine does not infer it from what else is there.
     */
    readonly mode: 'base' | 'overlay';
    readonly style?: Partial<VolumeStyle>;
}

/** Trade volume drawn in some pane. */
export interface IVolumeLayer {
    remove(): void;
}

export interface ILineSeries {
    setPoints(points: readonly LinePoint[]): void;
    setStyle(style: Partial<LineStyle>): void;
    /** Change how it is drawn without rebuilding it. */
    setShape(shape: PlotShape | 'line' | 'area'): void;
    setOwnScale(scale: OwnScale | null): void;
    /** Turn this series into a band between two value bounds. */
    setBand(lower: readonly LinePoint[], upper: readonly LinePoint[], opacity: number): void;
    /** Sparse signal markers drawn at specific bars. */
    setMarkers(markers: readonly SeriesMarker[]): void;
    /**
     * What this series puts on its pane's price axis: `"level"` for a fixed
     * level (an indicator's hline), always labelled in its colour; `"value"`
     * (the default) for its latest value, shown while the chart's indicator
     * value labels are on; `"none"` for nothing.
     */
    setAxisLabel(mode: LineAxisLabel): void;
    remove(): void;
}

export type LineAxisLabel = 'level' | 'value' | 'none';

/** Where a jump to a time or a range ended up. */
export interface NavigationResult {
    /**
     * False when the history ran out before the time asked for: the chart went
     * to `earliest` instead, and the reader should be told.
     */
    readonly reached: boolean;
    /**
     * Why it fell short, when it did: the source has nothing older
     * (`"exhausted"`), one jump's page limit was reached and jumping again
     * goes further (`"capped"`), a page failed to load (`"failed"`), or the
     * chart has no source to page from (`"detached"`): what it holds is all
     * it will hold, not all there is.
     */
    readonly shortfall?: 'exhausted' | 'capped' | 'failed' | 'detached';
    /** The oldest bar held afterwards, or null with none. */
    readonly earliest: EpochMs | null;
}

/** The visible-range volume profile's settings (VPVR). */
export interface VolumeProfileOptions {
    /** At most this many rows; fewer when the range holds fewer ticks. */
    readonly rows: number;
    /** How far across the pane the busiest row reaches, 0..1. */
    readonly width: number;
    /** Which edge of the pane the rows grow from. */
    readonly placement: 'left' | 'right';
    /** Share of the volume the value area holds, 0..1. */
    readonly valueArea: number;
    readonly developingPoc: boolean;
    /** Leave out the bars `ProfileMarket.isAuction` names. */
    readonly excludeAuction: boolean;
    /** Row, POC and value-area colours; absent ones follow the theme. */
    readonly colors?: Partial<ProfileColors>;
}

/** What a volume profile needs from the host about the instrument and its exchange. */
export interface ProfileMarket {
    /** The price step at a price: every row edge is a multiple of it. */
    readonly tickAt: (price: number) => number;
    /** Bars that are an auction's print, or null when this timeframe cannot tell them apart. */
    readonly isAuction: ((time: EpochMs) => boolean) | null;
}

/** The chart's own display switches, saved with its state. */
export interface ChartDisplay {
    /** Bars of space after the newest one. */
    readonly rightMargin: number;
    readonly previousCloseLine: boolean;
    readonly countdown: boolean;
    readonly rangeLabels: boolean;
    readonly sessionBreaks: boolean;
    readonly watermark: boolean;
    readonly crosshairMagnet: boolean;
    readonly indicatorValues: boolean;
}

/** One label on a price axis, as drawn: for a host or a test to check placement. */
export interface AxisLabelBox {
    readonly kind: 'lastPrice' | 'previousClose' | 'priceLine' | 'level' | 'value';
    readonly paneId: string;
    readonly text: string;
    readonly top: number;
    readonly height: number;
}

/** One signal, at a bar and a price. */
export interface SeriesMarker {
    readonly index: number;
    /** The price it is about, or null to pin it to the pane. */
    readonly price: number | null;
    readonly shape: MarkerShape;
    readonly location: MarkerLocation;
    readonly size: MarkerSize;
    readonly color: string;
    readonly text: string;
}

/** Something that happened to the instrument on a day. */
export interface ChartEvent {
    readonly time: EpochMs;
    /** One or two characters: the axis has room for a mark, not a sentence. */
    readonly label: string;
    readonly color: string;
}

export interface LineSeriesOptions {
    /** Pane to draw in. Omitted means the main price pane, as an overlay. */
    readonly paneId?: string;
    readonly style?: Partial<LineStyle>;
    /** How to draw it. Omitted means a plain line. */
    readonly shape?: PlotShape | 'line' | 'area';
    /** Where a histogram or column plot fills from. */
    readonly baseline?: number;
    readonly opacity?: number;
    /** Absent: the pane's own scale. */
    readonly ownScale?: OwnScale | null;
}

/** Everything the application needs to drive drawing. */
export interface IDrawings {
    activate(kind: DrawingKind): void;
    active(): DrawingKind | null;
    cancel(): void;
    /**
     * Finish a variable-anchor drawing with whatever has been placed so far.
     *
     * A no-op for every other kind, and for one that has not reached its
     * minimum anchor count yet. Returns whether a drawing was committed, so a
     * Done button can say why nothing happened.
     */
    finishCreate(): boolean;
    /** Keep the tool armed after each shape. */
    setStayInDrawingMode(on: boolean): void;
    stayInDrawingMode(): boolean;
    /**
     * Tắt thì con trỏ không cầm, kéo hay tạo hình (thao tác trên hình thành kéo biểu đồ) và Delete,
     * Backspace, Enter không đụng hình; lần kéo đang dở bị huỷ, công cụ đang cầm bị bỏ. API vẫn sửa
     * được hình: host tự chặn. Terminal tắt khi tài liệu hình vẽ của ô chưa `ready`.
     */
    setInteractive(on: boolean): void;
    /** Pull new anchors onto nearby open, high, low or close values. */
    setMagnet(on: boolean): void;
    magnet(): boolean;
    /**
     * How hard the magnet pulls.
     *
     * Strong snaps to the nearest of open, high, low and close however far
     * away it is. Weak leaves the anchor alone unless one is genuinely close.
     */
    setMagnetStrength(strength: MagnetStrength): void;
    magnetStrength(): MagnetStrength;
    all(): readonly Drawing[];
    /**
     * Thay toàn bộ hình (tài liệu vừa nạp, bản mới từ ô khác) và xoá lịch sử
     * hoàn tác. Lựa chọn giữ những id còn có; thao tác tạo hình đang dở không bị
     * huỷ; thao tác kéo một hình không còn thì bị bỏ khi thả.
     */
    replaceAll(drawings: readonly Drawing[]): void;
    get(id: string): Drawing | undefined;
    select(id: string | null): void;
    selectedId(): string | null;
    /** Everything selected, for the operations that act on more than one. */
    selectedIds(): readonly string[];
    addToSelection(id: string): void;
    removeFromSelection(id: string): void;
    /** Select everything a predicate accepts, as a marquee does. */
    selectWithin(matches: (drawing: Drawing) => boolean): void;
    /** Stacking order. */
    bringToFront(id: string): void;
    sendToBack(id: string): void;
    /** Bind drawings so they move and select together. */
    group(ids: readonly string[]): void;
    ungroup(id: string): void;
    /** What is selected, as plain JSON data for a clipboard. */
    copySelected(): readonly Drawing[];
    paste(drawings: readonly Drawing[]): void;
    /** Whether a drawing belongs on this chart. */
    appliesTo(drawing: Drawing, context: DrawingContext): boolean;
    /** Which chart this is, so drawings pinned elsewhere stay hidden. */
    setContext(context: DrawingContext | null): void;
    /**
     * The drawings that belong on this chart (its symbol and timeframe), in
     * stacking order: what is painted, what a press can grab, what a list of
     * this chart's objects shows.
     */
    here(): readonly Drawing[];
    /**
     * The drawing at a point in container pixels, or null, reached the way the
     * pointer type reaches (a finger's targets are wider). Only this chart's.
     */
    drawingAt(
        point: { readonly x: number; readonly y: number },
        pointer?: PointerKind,
    ): string | null;
    /**
     * Where a finger is placing or dragging an anchor right now, or null. The
     * chart draws a crosshair and a price/time bubble through it (K-83).
     */
    placement(): Placement | null;
    /**
     * The drawing under the pointer, or null.
     *
     * Separate from the selection. Changes fire `onChange`, so a host can also
     * change the cursor.
     */
    hoveredId(): string | null;
    /**
     * Point one drawing out without selecting it — the object tree's row under
     * the pointer (K-88). Drawn with its handles; `null` takes it off.
     */
    highlight(id: string | null): void;
    highlightedId(): string | null;
    update(id: string, patch: DrawingPatch): void;
    /**
     * `update` cho nhiều hình trong một bước hoàn tác (sửa cả nhóm); sửa liền tay cùng các id và
     * cùng các trường thì gộp. Từ chối như `update` (ném lỗi) và khi đó không đổi hình nào.
     */
    updateMany(ids: readonly string[], patch: DrawingPatch): void;
    /** Replace a fib's level set, or hand it back to the defaults with `null`. A kind with no levels is left alone rather than refused. */
    setLevels(id: string, levels: readonly FibLevel[] | null): void;
    remove(id: string): void;
    /**
     * Lấy lại lần đặt hình `id` khi đó là bước mới nhất trong lịch sử: hình mất và không còn bước
     * nào để hoàn tác hay làm lại. Bước mới nhất là việc khác thì không đổi gì và trả false.
     */
    takeBack(id: string): boolean;
    deleteSelected(): void;
    duplicate(): void;
    lockAll(): void;
    unlockAll(): void;
    hideAll(): void;
    showAll(): void;
    clear(): void;
    undo(): void;
    redo(): void;
    canUndo(): boolean;
    canRedo(): boolean;
    onChange(listener: () => void): Unsubscribe;
    /**
     * Where a drawing's anchors sit on screen, in container pixels.
     *
     * The box its anchors span, clipped to the pane — not the extent of what is
     * drawn, since a ray or extended line reaches past its anchors.
     *
     * `null` when there is no such drawing. Recompute on every pan and zoom;
     * the box is pixels and the anchors are not.
     */
    bounds(id: string): Rect | null;
    /** Each anchor of a drawing in container pixels, unclipped; empty when there is no such drawing. */
    points(id: string): readonly { readonly x: number; readonly y: number }[];
}

/** A horizontal level at a price: an alert, say. */
export interface PriceLineOptions {
    readonly price: number;
    readonly color: string;
    /** A few words drawn over the line at the plot's right end. */
    readonly label?: string;
}

export interface IPriceLine {
    update(options: Partial<PriceLineOptions>): void;
    remove(): void;
}

export interface ContextMenuEvent {
    /** Pointer position, relative to the chart container. */
    readonly x: number;
    readonly y: number;
    /** The drawing under the pointer, or null for bare chart. */
    readonly drawingId: string | null;
    /** Which part of the chart was clicked. The price axis has its own menu. */
    readonly region: 'plot' | 'priceAxis' | 'timeAxis';
}

export interface HistoryState {
    readonly loading: boolean;
    readonly exhausted: boolean;
    readonly error: Error | null;
}

/**
 * A scale of a series' own rather than its pane's, shared by every series in
 * the pane given the same `group`: one indicator's plots, levels and fills
 * read one scale together. `"left"` labels it on the left axis; `"overlay"`
 * labels it nowhere. The pane's own axis neither covers it nor moves for it.
 */
export interface OwnScale {
    readonly group: string;
    readonly side: 'left' | 'overlay';
}

export interface PriceLayerOptions {
    /** Pane to draw in. Defaults to the main pane. */
    readonly paneId?: string;
    /** Defaults to candlesticks. */
    readonly type?: ChartSeriesType;
    /** One colour for the whole layer, or null for the theme's up/down candles and line. */
    readonly color?: string | null;
    /** Absent: the pane's own scale. */
    readonly ownScale?: OwnScale | null;
}

/** The chart's own bars drawn again, in some pane, in a style of their own. */
export interface IPriceLayer {
    setType(type: ChartSeriesType): void;
    setColor(color: string | null): void;
    setOwnScale(scale: OwnScale | null): void;
    remove(): void;
}

export type DropTarget =
    | { readonly kind: 'join'; readonly paneId: string }
    | { readonly kind: 'insert'; readonly index: number };

/** Height of the strip at a pane's top and bottom edge that means "insert here". */
const DROP_EDGE_BAND = 24;

export interface IChart {
    addCandlestickSeries(style?: Partial<CandleStyle>): ICandlestickSeries;
    addVolumePane(style?: Partial<VolumeStyle>, options?: VolumePaneOptions): IVolumeSeries;
    addVolumeLayer(options: VolumeLayerOptions): IVolumeLayer;
    addLineSeries(options?: LineSeriesOptions): ILineSeries;
    addPriceLayer(options?: PriceLayerOptions): IPriceLayer;
    /** `index` is clamped to at least 1: nothing goes above the main pane. Omitted, the pane goes last. */
    addPane(id: string, heightRatio?: number, index?: number): void;
    /**
     * Restore pane heights saved from `paneHeights()`. Unknown ids and the main
     * pane (which takes whatever the others leave) are ignored.
     */
    setPaneHeights(ratios: Readonly<Record<string, number>>): void;
    /** Current height ratio of every pane by id, in the unit `setPaneHeights` accepts. */
    paneHeights(): Record<string, number>;
    /** Fires after the pane rects change: resize, add/remove/move, divider drag, setPaneHeights. */
    subscribeLayoutChange(listener: () => void): Unsubscribe;
    /**
     * What dropping at a container-relative point would mean: join the pane
     * under it, or insert a new pane at an index. Null outside the plot areas.
     */
    dropTargetAt(x: number, y: number): DropTarget | null;
    removePane(id: string): void;
    /** Every pane, top to bottom, with its current height. The main pane is always first. */
    panes(): readonly { readonly id: string; readonly heightRatio: number }[];
    /** Move a pane up or down among the others. The main pane neither moves nor is moved past. */
    movePane(id: string, delta: number): void;
    paneScale(id: string): PriceScale | null;
    /** The scale a group of series in a pane reads (see {@link OwnScale}), or null while none does. */
    ownScale(paneId: string, group: string): PriceScale | null;
    /** How a pane's own axis is drawn and read, set independently per pane. */
    setPaneScale(
        id: string,
        settings: {
            readonly mode?: PriceScaleMode;
            readonly autoScale?: boolean;
            readonly range?: { readonly min: number; readonly max: number } | null;
        },
    ): void;
    paneRect(id: string): Rect;
    /**
     * Linear or logarithmic, for the main price pane.
     *
     * On a logarithmic scale equal percentage moves take equal height, so a
     * long price history stays readable instead of flattening out early moves.
     */
    setPriceScaleMode(mode: PriceScaleMode): void;
    priceScaleMode(): PriceScaleMode;
    /** Which edge the price axis occupies. */
    setPriceAxisPlacement(placement: PriceAxisPlacement): void;
    priceAxisPlacement(): PriceAxisPlacement;
    /**
     * Put a pane's axis back on auto-fit, or take it off. Redraws now, so the
     * button that asked for it is answered without a pointer move (K-33).
     */
    setAutoScale(paneId: string, on: boolean): void;
    /**
     * Back to the framing a chart opens with: the default bar spacing, the
     * newest bar at the right edge with the right margin, every pane on
     * auto-fit. The scale mode is the reader's choice and is kept (K-34).
     */
    resetViewport(): void;
    /** Only the time axis of `resetViewport`: default spacing at the newest bar. */
    resetTimeScale(): void;
    /** The newest bar at the right edge, keeping the zoom. Ends a glide and a pinned crosshair. */
    scrollToRealtime(): void;
    /** Whether the newest bar sits at the right edge, where `scrollToRealtime` puts it. */
    isAtRealtime(): boolean;
    /**
     * The oldest bar at the left edge, keeping the zoom. Pages the rest of
     * the history in first (up to the paging cap), so it is the first bar
     * there is, not the first one loaded.
     */
    scrollToStart(): Promise<void>;
    /**
     * Zoom the time axis by `factor` (below 1 is in). At the newest bar it
     * holds the right edge, so the newest bar stays on screen; elsewhere it
     * zooms about the centre (K-46).
     */
    zoomBy(factor: number): void;
    /**
     * Centre the last bar at or before a timestamp (a date with no session
     * lands on the session before it), paging older history in first when the
     * time is before it. A time before all of it puts the first bar at the
     * left edge, and the result says so.
     */
    goToTime(time: number): Promise<NavigationResult>;
    /**
     * Frame one of the standard spans back from the newest bar, paging history
     * in until it is covered, anchored at the right edge.
     */
    applyRangePreset(presetId: string): Promise<NavigationResult>;
    /** Bars of empty space kept after the newest one. */
    setRightMargin(bars: number): void;
    rightMargin(): number;
    /** The previous-close line and its axis label. */
    setPreviousCloseLine(visible: boolean): void;
    previousCloseLineVisible(): boolean;
    /** The bar countdown under the last-price label. */
    setCountdownVisible(visible: boolean): void;
    countdownVisible(): boolean;
    /** A dashed line where each trading day starts on an intraday chart. The session shading is separate and always on. */
    setSessionBreaks(visible: boolean): void;
    sessionBreaks(): boolean;
    setWatermarkVisible(visible: boolean): void;
    watermarkVisible(): boolean;
    /** Snap the crosshair's price to the nearest of the bar's open, high, low and close. */
    setCrosshairMagnet(on: boolean): void;
    crosshairMagnet(): boolean;
    /** Each indicator's latest value as a label on its axis. */
    setIndicatorValueLabels(visible: boolean): void;
    indicatorValueLabels(): boolean;
    /** Every display switch at once, as saved with the chart. */
    display(): ChartDisplay;
    /** The price-axis tick labels as last drawn on a pane, top to bottom. */
    axisTicks(paneId: string): readonly PriceTick[];
    /** The boxed labels on the price axes as last drawn: last price, previous close, levels, values. */
    axisLabels(): readonly AxisLabelBox[];
    /** The faint symbol and interval behind the bars. */
    setWatermark(watermark: { symbol: string; timeframe: string } | null): void;
    /** The previous session close, as a reference line. */
    setPreviousClose(price: number | null): void;
    /**
     * A level across the price pane with its price boxed on the axis. Never
     * part of autoscale: a level far from the market must not squash the bars.
     */
    addPriceLine(options: PriceLineOptions): IPriceLine;
    /**
     * Dividends, splits and earnings to mark on the time axis.
     *
     * Given in time rather than pixels, so a marker stays correct when the
     * chart scrolls. An event outside the loaded bars is simply not drawn.
     */
    setEvents(events: readonly ChartEvent[]): void;
    /** Label the high and low of what is on screen. */
    setRangeLabels(visible: boolean): void;
    /** Tint stretches of the chart by what part of the day they are, via a predicate over a bar's timestamp. */
    setSessionShading(shade: ((time: number) => string | null) | null): void;
    /** The visible range's volume profile on the price pane (VPVR); null takes it away. */
    setVolumeProfile(options: VolumeProfileOptions | null): void;
    /** The instrument's tick grid and the exchange's auctions, for every volume profile on this chart. */
    setProfileMarket(market: ProfileMarket): void;
    /**
     * The visible-range profile as last drawn, or with an id a fixed-range
     * profile drawing's; null when there is none.
     */
    volumeProfile(drawingId?: string): VolumeProfile | null;
    rangeLabelsVisible(): boolean;
    setLastPriceLine(visible: boolean): void;
    lastPriceLineVisible(): boolean;
    /**
     * A second line under the last price on the axis — the time left in the
     * bar, as TradingView shows it. Null removes it.
     *
     * Text rather than a timestamp: what "left" means depends on the exchange's
     * calendar and the timeframe, which are the application's to know.
     */
    setLastPriceCountdown(text: string | null): void;
    setSeriesType(type: ChartSeriesType): void;
    seriesType(): ChartSeriesType;
    /**
     * Where older history comes from as the reader pans back. Null stops
     * paging: a replay, or a derived series older raw bars cannot extend.
     */
    setDataSource(source: ChartDataSource | null, base?: HistoryBase, pageSize?: number): void;
    timeScale(): TimeScale;
    /** The main pane's price scale. Other panes keep their own. */
    priceScale(): PriceScale;
    subscribeCrosshairMove(listener: (position: CrosshairPosition | null) => void): Unsubscribe;
    /**
     * Show a crosshair at a time this chart's own pointer is not over. Null clears it.
     *
     * Separate from the pointer's own crosshair since the two can be live at
     * once, and a borrowed crosshair must not fire the move subscription back.
     */
    setLinkedCrosshair(time: number | null): void;
    /**
     * A secondary click on the chart, or a finger held on a drawing. The
     * drawing under the pointer is selected first.
     */
    subscribeContextMenu(listener: (event: ContextMenuEvent) => void): Unsubscribe;
    /**
     * The crosshair a finger left behind: fires with its position when a
     * long-press is lifted, and with null when the pin goes (a tap on empty
     * chart, a pan, Escape). While pinned, the move subscription keeps
     * reporting that bar, so a legend keeps reading it.
     */
    subscribeCrosshairPin(listener: (position: CrosshairPosition | null) => void): Unsubscribe;
    /**
     * End a finger's glide now. Anything that moves the view through the time
     * scale already ends it; this is for a host control that is about to.
     */
    stopMomentum(): void;
    /** The bars the chart currently holds, including any history loaded since. */
    bars(): readonly Bar[];
    /** Số nến đang giữ, không chép mảng như `bars()`: dùng cho đường nóng (rê chuột, kéo). */
    barCount(): number;
    /** Nến ở chỉ số `index` (0 là nến cũ nhất), không chép mảng; ngoài miền thì `undefined`. */
    barAt(index: number): Bar | undefined;
    /**
     * Fires whenever the series changes — replaced, appended to, or extended
     * backwards by a loaded history page.
     *
     * Loading older history renumbers every bar, so anything derived from bar
     * indices must be recomputed here.
     */
    subscribeDataChange(listener: () => void): Unsubscribe;
    resize(width: number, height: number): void;
    historyState(): HistoryState | null;
    /** Called whenever loading, exhaustion or failure changes. */
    subscribeHistoryState(listener: (state: HistoryState) => void): Unsubscribe;
    retryHistory(): void;
    drawings(): IDrawings;
    /**
     * The range being measured, or the measuring drawing selected, as numbers;
     * null when there is none. Told on every change while one is drawn or
     * dragged, so a host can show it beside the chart (WP-21).
     */
    subscribeMeasure(listener: (measure: Measurement | null) => void): Unsubscribe;
    /** Serialized chart state: drawings, series type and viewport. */
    saveState(): string;
    /**
     * Replace chart state. Throws SchemaError with a readable message on bad
     * input. `viewport: false` keeps the current framing: a saved viewport
     * belongs to the interval it was saved on. True when a saved viewport was
     * put back, so a host knows whether to frame the chart itself.
     */
    loadState(payload: string, options?: { readonly viewport?: boolean }): boolean;
    locale(): string;
    theme(): ChartTheme;

    /** Restyle at runtime. Each takes a partial and keeps what it is not given. */
    setCandleStyle(style: Partial<CandleStyle>): void;
    candleStyle(): CandleStyle;
    setVolumeStyle(style: Partial<VolumeStyle>): void;
    volumeStyle(): VolumeStyle;
    setGridStyle(style: Partial<GridStyle>): void;
    gridStyle(): GridStyle;
    /** Axis text and border. */
    setAxisStyle(style: Partial<AxisStyle>): void;
    axisStyle(): AxisStyle;
    /**
     * Which grid lines to draw, per axis — horizontal lines are price levels,
     * vertical ones are dates. A partial patch, like every other style setter
     * here: naming one axis says nothing about the other.
     */
    setGridVisible(visible: Partial<GridVisibility>): void;
    gridVisible(): GridVisibility;
    setCrosshairStyle(style: Partial<CrosshairStyle>): void;
    crosshairStyle(): CrosshairStyle;
    /** Fixed decimals on the price axis, or null to let the tick step decide. */
    setPricePrecision(precision: number | null): void;
    pricePrecision(): number | null;
    /**
     * A price as the chart prints its last-price, previous-close and high/low
     * labels: at the precision, or with more decimals when the price carries
     * more (see `priceDecimals`). So a legend beside the chart can print the
     * same text the axis does.
     */
    formatPrice(price: number): string;
    /**
     * Whether the series' prices are prints from the market (the default),
     * whose own digits labels keep, or derived — Heikin Ashi, Renko and the
     * like — whose computed digits are noise and are printed at the precision.
     */
    setExactPrices(exact: boolean): void;
    exactPrices(): boolean;
    /**
     * The real last trade, for a series of derived prices: the last-price
     * line and label show its close, coloured by its own direction, instead
     * of the drawn bar's (TradingView's "real prices on price scale"). Null
     * shows the drawn bar's.
     */
    setRealPrice(bar: { readonly open: number; readonly close: number } | null): void;
    /**
     * The real bars a derived series (Heikin Ashi, Renko…) was computed from,
     * oldest first: drawings that read the market's prices — a forecast's close
     * and outcome, a bars pattern's copy — read these, a drawn bar standing for
     * the last real one at or before its time. Null reads the series itself.
     */
    setSourceBars(bars: readonly Bar[] | null): void;
    /**
     * The text of the last-price label as the axis last drew it, or null when
     * none is on screen (no bars, the line turned off, the price out of view).
     */
    lastPriceLabel(): string | null;
    /** The crosshair's price label as the axis last drew it, or null when none is drawn. */
    crosshairLabel(): string | null;
    /** Dark or light. A repaint rather than a rebuild: viewport and drawings are kept. */
    setTheme(theme: ChartTheme): void;
    theme(): ChartTheme;
    setTimeZone(timeZone: string): void;
    timeZone(): string;
    /** A PNG of every layer composited, or null where the platform cannot make one. */
    toDataURL(): string | null;
    destroy(): void;
}

const MAIN_PANE = 'main';
/** The colours a note is made with in each theme: followed when the theme changes. */
const THEME_FOREGROUNDS: ReadonlySet<string> = new Set([
    DARK_THEME.axis.textColor,
    LIGHT_THEME.axis.textColor,
]);
/** A new note's size (K-90): read at a glance, unlike a line's 12px label. */
const TEXT_FONT_SIZE = 14;
const VOLUME_PANE = 'volume';
const DEFAULT_HISTORY_PAGE = 300;
/** Tỉ lệ chiều cao mặc định của khung khối lượng; xuất ra để host trả về đúng mức này. */
export const VOLUME_HEIGHT_RATIO = 0.18;
/**
 * How much of the price pane an overlaid volume histogram may rise into.
 *
 * Expressed as the top margin of its own scale: the tallest bar in view
 * reaches 20% of the way up, which keeps it clear of all but the lowest
 * candles.
 */
const VOLUME_OVERLAY_TOP_MARGIN = 0.8;
/** Gap either side of the widest label in the price gutter, in pixels. */
const PRICE_AXIS_TRAILING_GAP = 8;
/** Tỉ lệ chiều cao mặc định của khung chỉ báo mới (`addPane`). */
export const INDICATOR_HEIGHT_RATIO = 0.18;
const MIN_MAIN_RATIO = 0.3;

/** How close, as a share of the visible price span, the magnet reaches. */
/** The three things an analyst means by "snap to the candles". */
export const MAGNET_STRENGTHS = ['off', 'weak', 'strong'] as const;

export type MagnetStrength = (typeof MAGNET_STRENGTHS)[number];

/** How visible another chart's crosshair is on this one. Fainter than your own. */
const LINKED_CROSSHAIR_ALPHA = 0.5;

const MAGNET_THRESHOLD_RATIO = 0.015;

/** The placement bubble stands this far above the finger, clear of a fingertip (K-83). */
const BUBBLE_ABOVE = 48;
const BUBBLE_PAD = 6;
const BUBBLE_LINE = 16;

/** How a pane decides its own vertical range. */
type PaneKind = 'price' | 'indicator';

interface PaneEntry {
    readonly id: string;
    heightRatio: number;
    /** What it was created with, so a double click can put it back. */
    readonly defaultHeightRatio: number;
    readonly kind: PaneKind;
    readonly priceScale: PriceScale;
}

/** How close to a divider counts as grabbing it. Generous, since the divider itself is one pixel. */
const DIVIDER_GRAB = 4;

/** The same for a fingertip, which covers ~40px and hides the line it is on (K-20). */
const TOUCH_DIVIDER_GRAB = 12;

/** The grip drawn on a divider for a finger: a short bar, centred on the plot. */
const DIVIDER_GRIP_WIDTH = 28;
const DIVIDER_GRIP_HEIGHT = 4;

/** A pane may not be dragged below this, in pixels. */
const MIN_PANE_HEIGHT = 24;

/** Bars of space after the newest one until a reader chooses otherwise, as TradingView opens. */
const DEFAULT_RIGHT_MARGIN = 5;

/** The most history pages one jump (a date, a preset, Home) asks for before giving up. */
const MAX_NAVIGATION_PAGES = 20;

/**
 * Which axis label keeps its place when two collide (K-40). The crosshair's
 * is drawn on the overlay above all of them, so it is not in the contest.
 */
const LABEL_PRIORITY = {
    lastPrice: 4,
    previousClose: 3,
    priceLine: 2,
    level: 2,
    value: 1,
} as const;

/** The visible-range profile's key among the chart's profiles; a drawing's is its id. */
const VISIBLE_PROFILE = '__visible__';

/** What a profile is computed with, beyond the bars it covers. */
type ProfileSettings = Pick<
    VolumeProfileOptions,
    'rows' | 'valueArea' | 'excludeAuction' | 'developingPoc'
>;

function clamp01(value: number): number {
    return Math.min(1, Math.max(0, value));
}

/** Half the height of a tick label's text, for hiding the ones a boxed label covers. */
const TICK_HALF_HEIGHT = 7;

/** A boxed axis label placed for this frame. */
interface AxisLabelEntry extends AxisLabelBox {
    readonly y: number;
    readonly background: string;
    readonly subtext?: string;
}

interface LineEntry {
    readonly id: number;
    readonly paneId: string;
    style: LineStyle;
    points: readonly LinePoint[];
    /** How to draw it. Absent means a plain line. */
    shape: PlotShape | 'line' | 'area';
    baseline: number;
    /** For a band: the other bound, and how solid the fill is. */
    bound: readonly LinePoint[] | null;
    opacity: number;
    /** Sparse signal markers on this series. */
    markers: readonly SeriesMarker[];
    axisLabel: LineAxisLabel;
    ownScale: OwnScale | null;
}

// Reached through globalThis so the package holds no bare reference to the
// frame globals, which lint forbids precisely to keep them injectable.
const defaultRequestFrame = (callback: FrameRequestCallback): number =>
    globalThis.requestAnimationFrame(callback);
const defaultCancelFrame = (handle: number): void => {
    globalThis.cancelAnimationFrame(handle);
};

/** How many anchors a preview needs before it is a drawing. Delegates to the store's own table. */
function anchorCountForPreview(kind: DrawingKind): number {
    return anchorCountFor(kind);
}

function mergeRange(a: PriceRange | null, b: PriceRange | null): PriceRange | null {
    if (a === null) return b;
    if (b === null) return a;
    return { min: Math.min(a.min, b.min), max: Math.max(a.max, b.max) };
}

/**
 * Thấp nhất và cao nhất của các điểm có chỉ số trong `[from, to)`, bỏ điểm trống hay không hữu hạn.
 * Hai số thay vì một object mỗi điểm: autoscale chạy mỗi khung hình trên mọi điểm của mọi đường.
 */
function pointsRange(points: readonly LinePoint[], from: number, to: number): PriceRange | null {
    let min = Infinity;
    let max = -Infinity;
    for (const point of points) {
        if (point.value === null || !Number.isFinite(point.value)) continue;
        if (point.index < from || point.index >= to) continue;
        if (point.value < min) min = point.value;
        if (point.value > max) max = point.value;
    }
    return min <= max ? { min, max } : null;
}

interface VolumeLayerEntry {
    readonly paneId: string;
    readonly mode: 'base' | 'overlay';
    style: VolumeStyle;
    /** The hidden scale an overlay stands on; null for a base layer, which uses its pane's axis. */
    readonly scale: PriceScale | null;
}

interface PriceLayerEntry {
    readonly paneId: string;
    type: ChartSeriesType;
    color: string | null;
    ownScale: OwnScale | null;
}

/** The key one pane's group of own-scale series is held under. */
function ownScaleKey(paneId: string, group: string): string {
    return `${paneId}\u0000${group}`;
}

function assertSeriesType(type: ChartSeriesType): void {
    if (!SERIES_TYPES.includes(type)) {
        throw new RangeError(`Unknown chart series type "${String(type)}"`);
    }
}

class Chart implements IChart {
    readonly #store = new BarSeriesStore();
    readonly #layout = new PaneLayout();
    readonly #layers: LayerStack;
    readonly #scheduler: RenderScheduler;
    // Bounded by the bars it shows: a pan or a glide stops with a few still on
    // screen rather than leaving an empty chart (K-35, C3).
    readonly #timeScale = new TimeScale({ barCount: () => this.#store.length });
    readonly #pointer: PointerController;
    readonly #locale: string;
    #timeZone: string;
    #theme: ChartTheme;
    #styles: ChartStyleSet;

    readonly #panes: PaneEntry[] = [];
    readonly #lines: LineEntry[] = [];
    readonly #priceLayers: PriceLayerEntry[] = [];
    /** Scales of series' own (OwnScale), by ownScaleKey; made on first use. */
    readonly #ownScales = new Map<string, PriceScale>();
    /**
     * Panes nothing reads the axis of — every series in them is on a scale of
     * its own — by pane id, with the group whose scale the axis then reads, so
     * it never shows an empty scale's -1..1 (WP-14 review I-2).
     */
    readonly #adopted = new Map<string, string>();
    readonly #volumeLayers: VolumeLayerEntry[] = [];
    /** On by default: a chart without one makes you hunt for the current price. */
    #lastPriceLine = true;
    readonly #dataListeners = new Set<() => void>();
    readonly #measureListeners = new Set<(measure: Measurement | null) => void>();
    /** The last measure told, to tell only a change. */
    #measureTold = 'null';
    readonly #layoutListeners = new Set<() => void>();
    #layoutSignature = '';
    readonly #contextMenuListeners = new Set<(event: ContextMenuEvent) => void>();
    readonly #historyListeners = new Set<(state: HistoryState) => void>();
    /** What the watermark says, or null when there is none. */
    #watermark: { readonly symbol: string; readonly timeframe: string } | null = null;
    /** Dividends, splits and earnings to mark on the time axis. */
    #events: readonly ChartEvent[] = [];
    /** Yesterday's close, drawn as a reference line. */
    #previousClose: number | null = null;
    /** Levels drawn across the price pane, outside autoscale. */
    readonly #priceLines = new Set<{ options: PriceLineOptions }>();
    /** Whether the high and low of the visible range are labelled. */
    #rangeLabels = false;
    /** What colour, if any, a bar's stretch of the day is tinted. */
    #sessionShade: ((time: number) => string | null) | null = null;
    /** The visible-range volume profile's settings; null when it is off. */
    #profileOptions: VolumeProfileOptions | null = null;
    /** Until the host says, a cent grid and no auctions. */
    #profileMarket: ProfileMarket = { tickAt: () => 0.01, isAuction: null };
    /** Every profile on the chart with the key it was computed for (`#profileFor`). */
    readonly #profiles = new Map<
        string,
        { readonly key: string; readonly profile: VolumeProfile | null }
    >();
    readonly #drawingStore: DrawingStore;
    readonly #commands = new CommandStack();
    readonly #tools: DrawingTools;
    readonly #drawingsApi: IDrawings;
    #nextLineId = 1;
    /**
     * How hard the magnet pulls.
     *
     * Three states rather than a boolean and a number: "off", "weak" and
     * "strong" are the three things an analyst means, and a strength slider
     * beside a toggle would be two controls for one decision.
     */
    #magnetStrength: MagnetStrength = 'off';
    /** Which chart this is, for the drawings pinned to one. */
    #drawingContext: DrawingContext | null = null;
    /** Con trỏ và phím (Delete, Enter) có được chạm vào hình vẽ không; xem `setInteractive`. */
    #drawingsInteractive = true;
    /** A crosshair borrowed from another chart in the layout. */
    #linkedCrosshairTime: number | null = null;
    #gridStyle: GridStyle;
    /**
     * Whether a caller chose the grid colour. Until one does, the grid follows
     * the theme; afterwards a theme switch must not undo their choice.
     */
    #gridColorChosen = false;
    /** The second line under the last price on the axis, or null. */
    #countdown: string | null = null;
    /** Crosshair time formatters, rebuilt when the zone changes. */
    #crosshairTimeFormat: {
        zone: string;
        date: Intl.DateTimeFormat;
        clock: Intl.DateTimeFormat;
    } | null = null;
    #gridVisible: GridVisibility = { vertical: true, horizontal: true };
    #crosshairStyle: CrosshairStyle;
    #axisStyle: AxisStyle;
    #pricePrecision: number | null = null;
    #exactPrices = true;
    #realPrice: { readonly open: number; readonly close: number } | null = null;
    #sourceBars: readonly Bar[] | null = null;
    /** What the last-price label said when it was last drawn. */
    #drawnLastPriceLabel: string | null = null;
    /** What the crosshair's price label said when it was last drawn. */
    #drawnCrosshairLabel: string | null = null;
    #previousCloseLine = true;
    #countdownVisible = true;
    /** Off by default: day-start lines are extra marks a reader asks for. */
    #sessionBreaks = false;
    #watermarkVisible = true;
    #crosshairMagnet = false;
    #indicatorValues = false;
    /** Each pane's tick labels as last drawn, after the boxed labels hid what they cover. */
    #drawnTicks = new Map<string, readonly PriceTick[]>();
    /** The boxed axis labels for this frame, placed once and read by the grid and the series layer. */
    #axisLabels: AxisLabelEntry[] = [];
    /** Counts host jumps (a date, a preset, Home, End, reset), so a later one overrules a slower earlier one. */
    #navigation = 0;

    #candleStyle: CandleStyle;
    #volumeStyle: VolumeStyle;
    #seriesType: ChartSeriesType = 'candlestick';
    #hasCandles = false;
    #width = 0;
    #height = 0;
    #resizeObserver: ResizeObserver | null = null;
    #rendering = false;
    #history: HistoryLoader | null = null;
    #destroyed = false;
    /** Whether the screen is worked by finger, as the host or the media query said. */
    readonly #coarseScreen: boolean;

    constructor(container: HTMLElement, options: ChartOptions) {
        this.#drawingStore = new DrawingStore(options.drawingId, options.groupId);
        this.#locale = options.locale ?? 'en';
        this.#timeZone = options.timeZone ?? DEFAULT_TIME_ZONE;
        this.#theme = options.theme ?? 'dark';
        this.#styles = themeStyles(this.#theme);
        this.#candleStyle = this.#styles.candle;
        this.#volumeStyle = this.#styles.volume;
        this.#crosshairStyle = this.#styles.crosshair;
        this.#axisStyle = this.#styles.axis;
        this.#gridStyle = this.#styles.grid;
        this.#coarseScreen =
            options.coarsePointer ?? globalThis.matchMedia?.('(pointer: coarse)').matches ?? false;

        // A div with no tabindex never receives keydown from a real user, which
        // would leave every keyboard shortcut unreachable outside tests.
        if (container.tabIndex < 0) container.tabIndex = 0;

        this.#panes.push(this.#makePane(MAIN_PANE, 1, 'price'));

        this.#layers = new LayerStack(
            container,
            ...(options.contextFactory === undefined ? [] : [options.contextFactory]),
        );
        this.#scheduler = new RenderScheduler(
            options.requestFrame ?? defaultRequestFrame,
            options.cancelFrame ?? defaultCancelFrame,
        );
        this.#applyPanes();

        this.#tools = new DrawingTools({
            store: this.#drawingStore,
            commands: this.#commands,
            projection: () => this.#projection(),
            rect: () => this.#layout.paneRect(MAIN_PANE),
            snap: (anchor) => this.#snapAnchor(anchor),
            settle: (kind, anchors, style) =>
                kind === 'fixedRangeVolumeProfile'
                    ? this.#frameRange(anchors, style)
                    : kind === 'forecast'
                      ? this.#fromClose(anchors)
                      : [...anchors],
            capture: (kind, anchors) => (kind === 'barsPattern' ? this.#copyBars(anchors) : null),
            accepts: (kind, anchors) =>
                kind !== 'forecast' || isForecast(anchors[0]!, anchors[1]!, this.#projection()),
            tolerance: () => this.#hitTolerance(),
            // A drawing is made for the chart it is drawn on (K-81): kept to its
            // symbol, so switching to another one does not carry it across.
            scope: () =>
                this.#drawingContext === null ? {} : { symbols: [this.#drawingContext.symbol] },
            drawings: () => this.#here(),
            // A note is for reading: 14px in the theme's own foreground, not a
            // line's blue 12px (K-90). Read at creation, so it suits the theme the
            // note was written in.
            style: (kind) =>
                TEXT_KINDS.has(kind)
                    ? { color: this.#axisStyle.textColor, fontSize: TEXT_FONT_SIZE }
                    : { ...KIND_STYLES[kind] },
            measure: this.#measureText,
        });
        this.#drawingsApi = this.#buildDrawingsApi();

        this.#pointer = new PointerController(container, {
            store: this.#store,
            timeScale: this.#timeScale,
            priceScale: this.#mainScale(),
            layout: this.#layout,
            layers: this.#layers,
            mainPaneId: MAIN_PANE,
            panes: () => this.#panes.map((pane) => ({ id: pane.id, priceScale: pane.priceScale })),
            requestFrame: options.requestFrame ?? defaultRequestFrame,
            cancelFrame: options.cancelFrame ?? defaultCancelFrame,
            snapPrice: (paneId, index, price) => this.#magnetPrice(paneId, index, price),
            paneResizer: {
                dividerAt: (y, pointer) => this.#dividerAt(y, pointer),
                moveDivider: (paneId, deltaY) => this.#moveDivider(paneId, deltaY),
                resetPanes: () => this.#resetPanes(),
            },
            intercept: {
                // A drawing tool, or a drawing under the pointer, claims the gesture:
                // dragging a trendline must not also pan the chart underneath it.
                shouldHandle: (point) =>
                    this.#drawingsInteractive &&
                    (this.#tools.active() !== null || this.#drawingAt(point) !== null),
                backgroundClick: () => {
                    // Clicking empty chart ends the selection, as it does in every
                    // product a broker has used. The drawing layer declines to
                    // intercept here so that a drag still pans, so the click arrives
                    // by this route instead.
                    if (this.#drawingStore.selectedId() !== null) this.#drawingStore.select(null);
                },
                // Một lần ấn bắt đầu khi còn sửa được (ngón tay chưa đi quá ngưỡng) không được
                // cầm hình sau khi `setInteractive(false)`: mất quyền thì không làm gì tới khi nhấc.
                down: (point) => {
                    if (!this.#drawingsInteractive) return;
                    this.#tools.pointerDown(point);
                    this.#invalidateDrawings();
                },
                move: (point) => {
                    if (!this.#drawingsInteractive) return;
                    this.#tools.pointerMove(point);
                    this.#invalidateDrawings();
                },
                up: (point) => {
                    if (!this.#drawingsInteractive) return;
                    this.#tools.pointerUp(point);
                    this.#invalidateDrawings();
                },
                cancel: () => {
                    this.#tools.cancel();
                    this.#invalidateDrawings();
                },
                abort: () => {
                    this.#tools.abortGesture();
                    this.#invalidateDrawings();
                },
                longPress: (point) => {
                    // With a tool armed a hold is part of drawing; only a drawing
                    // already on the chart has a menu to show (TradingView mobile).
                    if (
                        !this.#drawingsInteractive ||
                        this.#tools.active() !== null ||
                        this.#drawingAt(point) === null
                    )
                        return false;
                    // The press began a drag of the drawing; a hold means the menu,
                    // so whatever it moved goes back first.
                    this.#tools.abortGesture();
                    this.#invalidateDrawings();
                    this.#openContextMenu(point);
                    return true;
                },
                contextMenu: (point) => this.#openContextMenu(point),
                key: (key) => {
                    if (!this.#drawingsInteractive) return false;
                    // Backspace as well as Delete: on a Mac keyboard there is no
                    // Delete key, and expecting one is how a feature looks broken.
                    if (key === 'Delete' || key === 'Backspace') {
                        this.#tools.deleteSelected();
                        return true;
                    }
                    // A path cannot know in advance how many points it will have, so
                    // nothing else tells it when to stop.
                    if (key === 'Enter') {
                        this.#tools.finishCreate();
                        this.#invalidateDrawings();
                        return true;
                    }
                    return false;
                },
            },
        });
        this.#pointer.attach();
        this.#pointer.onRangeChange(() => this.#scheduleRender());
        // A finger gets bigger handles and a grip on each divider, so what it can
        // grab looks grabbable; a mouse gets them back at their usual size.
        this.#pointer.onPointerTypeChange(() => {
            this.#layers.markDirty('grid');
            this.#invalidateDrawings();
        });
        // Marking the overlay dirty is not drawing it: without this the crosshair
        // appeared only when something else happened to request a frame.
        this.#pointer.onCrosshairMove((position) => {
            // The pointer leaving is `null`, and a drawing left lit while the reader
            // is looking elsewhere makes the next click seem to come from nowhere.
            this.#drawingStore.setHovered(
                position === null ? null : this.#drawingAt({ x: position.x, y: position.y }),
            );
            this.#scheduleRender();
        });
        this.#timeScale.setRightMargin(DEFAULT_RIGHT_MARGIN);
        this.#timeScale.onChange(() => this.#onScaleChange());
        this.#drawingStore.onChange(() => this.#invalidateDrawings());

        this.resize(
            options.width ?? container.clientWidth,
            options.height ?? container.clientHeight,
        );

        if ((options.autoSize ?? true) && typeof globalThis.ResizeObserver === 'function') {
            this.#resizeObserver = new globalThis.ResizeObserver(() => {
                this.resize(container.clientWidth, container.clientHeight);
            });
            this.#resizeObserver.observe(container);
        }
    }

    // ---------------------------------------------------------------- series

    addCandlestickSeries(style?: Partial<CandleStyle>): ICandlestickSeries {
        this.#hasCandles = true;
        this.#candleStyle = { ...this.#styles.candle, ...style };
        this.#invalidateContent();

        return {
            setData: (bars) => {
                this.#store.setData(bars);
                this.#timeScale.fitContent(this.#store.length);
                this.#invalidateContent();
                this.#emitDataChange();
            },
            update: (bar) => {
                const last = this.#store.at(this.#store.length - 1);
                if (last !== undefined && bar.time === last.time) this.#store.updateLast(bar);
                else this.#store.append(bar);
                this.#invalidateContent();
                this.#emitDataChange();
            },
        };
    }

    addVolumePane(style?: Partial<VolumeStyle>, options: VolumePaneOptions = {}): IVolumeSeries {
        this.#volumeStyle = { ...this.#styles.volume, ...style };
        const overlay = options.overlay === true;

        // Added once: a second call keeps the first volume rather than stacking one
        // on it, in either mode — the pane and the overlay exclude each other, as
        // they always did. addVolumeLayer itself is free to add both.
        const exists =
            this.#paneById(VOLUME_PANE) !== undefined ||
            this.#volumeLayers.some(
                (layer) => layer.paneId === MAIN_PANE && layer.mode === 'overlay',
            );
        if (!exists) {
            if (overlay) {
                this.addVolumeLayer({ paneId: MAIN_PANE, mode: 'overlay', style: { ...style } });
            } else {
                this.#panes.push(this.#makePane(VOLUME_PANE, VOLUME_HEIGHT_RATIO, 'indicator'));
                this.#applyPanes();
                this.addVolumeLayer({ paneId: VOLUME_PANE, mode: 'base', style: { ...style } });
                this.resize(this.#width, this.#height);
            }
        }

        return {
            // Legacy handle from when there was one volume: it restyles every volume
            // layer, since callers of it cannot name a layer.
            setStyle: (next) => {
                this.#volumeStyle = { ...this.#volumeStyle, ...next };
                for (const layer of this.#volumeLayers) layer.style = { ...layer.style, ...next };
                this.#invalidateContent();
            },
        };
    }

    addVolumeLayer(options: VolumeLayerOptions): IVolumeLayer {
        const pane = this.#paneById(options.paneId);
        if (pane === undefined) {
            throw new RangeError(`Chart has no pane with id "${options.paneId}"`);
        }
        let scale: PriceScale | null = null;
        if (options.mode === 'overlay') {
            // No bottom margin: the bars stand on the floor of the host pane.
            scale = new PriceScale({
                topMarginRatio: VOLUME_OVERLAY_TOP_MARGIN,
                bottomMarginRatio: 0,
            });
            scale.setHeight(this.#layout.paneRect(pane.id).height);
        }
        const entry: VolumeLayerEntry = {
            paneId: pane.id,
            mode: options.mode,
            style: { ...this.#styles.volume, ...options.style },
            scale,
        };
        this.#volumeLayers.push(entry);
        this.#syncPaneMargins(pane);
        this.#syncOwnScales();
        this.#invalidateContent();

        return {
            remove: () => {
                const at = this.#volumeLayers.indexOf(entry);
                if (at === -1) return;
                this.#volumeLayers.splice(at, 1);
                const host = this.#paneById(entry.paneId);
                if (host !== undefined) this.#syncPaneMargins(host);
                this.#syncOwnScales();
                this.#invalidateContent();
            },
        };
    }

    /** Whether volume is this pane's own axis, as opposed to riding along on it. */
    #hasBaseVolume(paneId: string): boolean {
        return this.#volumeLayers.some((layer) => layer.paneId === paneId && layer.mode === 'base');
    }

    /** Volume bars stand on the floor of a pane they own; every other pane keeps room below. */
    #syncPaneMargins(pane: PaneEntry): void {
        if (this.#hasBaseVolume(pane.id)) pane.priceScale.setMargins(DEFAULT_MARGIN_RATIO, 0);
        else pane.priceScale.setMargins(DEFAULT_MARGIN_RATIO, DEFAULT_MARGIN_RATIO);
    }

    addLineSeries(options: LineSeriesOptions = {}): ILineSeries {
        const entry: LineEntry = {
            id: this.#nextLineId,
            paneId: options.paneId ?? MAIN_PANE,
            style: { ...this.#styles.line, ...options.style },
            points: [],
            shape: options.shape ?? 'line',
            baseline: options.baseline ?? DEFAULT_BASELINE,
            bound: null,
            opacity: options.opacity ?? 1,
            markers: [],
            axisLabel: 'value',
            ownScale: options.ownScale ?? null,
        };
        this.#nextLineId += 1;
        this.#lines.push(entry);
        this.#syncOwnScales();
        this.#invalidateContent();

        return {
            setPoints: (points) => {
                // Dải vẫn là dải: chép như `setBand`, vì `drawBand` giữ bảng chỉ số theo mảng.
                entry.points = entry.bound === null ? points : [...points];
                this.#invalidateContent();
            },
            setMarkers: (markers: readonly SeriesMarker[]) => {
                entry.markers = markers;
                this.#invalidateContent();
            },
            setStyle: (style) => {
                entry.style = { ...entry.style, ...style };
                this.#invalidateContent();
            },
            setShape: (shape) => {
                entry.shape = shape;
                this.#invalidateContent();
            },
            setOwnScale: (scale) => {
                entry.ownScale = scale;
                this.#syncOwnScales();
                this.#invalidateContent();
            },
            setAxisLabel: (mode) => {
                if (entry.axisLabel === mode) return;
                entry.axisLabel = mode;
                this.#invalidateContent();
            },
            setBand: (lower, upper, opacity) => {
                // Bản chép của engine: `drawBand` giữ bảng chỉ số theo chính mảng này.
                entry.points = [...lower];
                entry.bound = [...upper];
                entry.opacity = opacity;
                this.#invalidateContent();
            },
            remove: () => {
                const at = this.#lines.indexOf(entry);
                if (at !== -1) this.#lines.splice(at, 1);
                this.#syncOwnScales();
                this.#invalidateContent();
            },
        };
    }

    addPriceLayer(options: PriceLayerOptions = {}): IPriceLayer {
        const type = options.type ?? 'candlestick';
        assertSeriesType(type);
        const entry: PriceLayerEntry = {
            paneId: options.paneId ?? MAIN_PANE,
            type,
            color: options.color ?? null,
            ownScale: options.ownScale ?? null,
        };
        this.#priceLayers.push(entry);
        this.#syncOwnScales();
        this.#invalidateContent();

        return {
            setType: (next) => {
                assertSeriesType(next);
                entry.type = next;
                this.#invalidateContent();
            },
            setColor: (color) => {
                entry.color = color;
                this.#invalidateContent();
            },
            setOwnScale: (scale) => {
                entry.ownScale = scale;
                this.#syncOwnScales();
                this.#invalidateContent();
            },
            remove: () => {
                const at = this.#priceLayers.indexOf(entry);
                if (at !== -1) this.#priceLayers.splice(at, 1);
                this.#syncOwnScales();
                this.#invalidateContent();
            },
        };
    }

    /**
     * Make a scale for every group in use and drop the rest, and open the left
     * gutter while any group is labelled there.
     */
    #syncOwnScales(): void {
        const wanted = new Set<string>();
        for (const entry of [...this.#lines, ...this.#priceLayers]) {
            if (entry.ownScale === null) continue;
            const key = ownScaleKey(entry.paneId, entry.ownScale.group);
            wanted.add(key);
            if (!this.#ownScales.has(key)) this.#ownScales.set(key, new PriceScale());
        }
        for (const key of this.#ownScales.keys()) {
            if (!wanted.has(key)) this.#ownScales.delete(key);
        }
        this.#adopted.clear();
        for (const pane of this.#panes) {
            // The price pane's axis is the candles'; a base volume's is volume's.
            if (pane.kind === 'price' || this.#hasBaseVolume(pane.id)) continue;
            const mine = [...this.#lines, ...this.#priceLayers].filter(
                (entry) => entry.paneId === pane.id,
            );
            const first = mine[0]?.ownScale;
            if (
                first !== undefined &&
                first !== null &&
                mine.every((entry) => entry.ownScale !== null)
            ) {
                this.#adopted.set(pane.id, first.group);
            }
        }
        const left = this.#leftScaleEntries().length > 0;
        if (this.#layout.secondaryAxis() !== left) {
            this.#layout.setSecondaryAxis(left);
            // The plot's width changed, so every pane's transform did too.
            this.resize(this.#width, this.#height);
        }
    }

    /** Series labelled on the left axis, in the order they were added. */
    #leftScaleEntries(): (LineEntry | PriceLayerEntry)[] {
        return [...this.#lines, ...this.#priceLayers].filter(
            (entry) => entry.ownScale?.side === 'left',
        );
    }

    /** Whether a series reads its pane's axis: it has no scale of its own, or its pane adopted it. */
    #readsPane(entry: LineEntry | PriceLayerEntry): boolean {
        return entry.ownScale === null || this.#adopted.get(entry.paneId) === entry.ownScale.group;
    }

    /** The scale a series reads: its own group's, or its pane's. */
    #scaleOf(entry: LineEntry | PriceLayerEntry, pane: PaneEntry): PriceScale {
        const own = entry.ownScale;
        return own === null || this.#readsPane(entry)
            ? pane.priceScale
            : (this.#ownScales.get(ownScaleKey(entry.paneId, own.group)) ?? pane.priceScale);
    }

    ownScale(paneId: string, group: string): PriceScale | null {
        return this.#ownScales.get(ownScaleKey(paneId, group)) ?? null;
    }

    setSeriesType(type: ChartSeriesType): void {
        assertSeriesType(type);
        this.#seriesType = type;
        this.#invalidateContent();
    }

    seriesType(): ChartSeriesType {
        return this.#seriesType;
    }

    // ----------------------------------------------------------------- panes

    addPane(id: string, heightRatio = INDICATOR_HEIGHT_RATIO, index?: number): void {
        if (this.#paneById(id) !== undefined) {
            throw new RangeError(`Chart already has a pane with id "${id}"`);
        }
        // Index 0 is the main pane, permanently.
        // NaN would survive min/max and splice at 0, above main.
        const wanted = index === undefined || !Number.isFinite(index) ? this.#panes.length : index;
        const at = Math.min(Math.max(1, Math.trunc(wanted)), this.#panes.length);
        this.#panes.splice(at, 0, this.#makePane(id, heightRatio, 'indicator'));
        this.#applyPanes();
        this.resize(this.#width, this.#height);
    }

    removePane(id: string): void {
        if (id === MAIN_PANE) return;
        const at = this.#panes.findIndex((pane) => pane.id === id);
        if (at === -1) return;

        this.#panes.splice(at, 1);
        // Series bound to a pane that no longer exists would otherwise fall back to
        // the main scale, which is worse than not drawing them.
        for (let i = this.#lines.length - 1; i >= 0; i -= 1) {
            if (this.#lines[i]!.paneId === id) this.#lines.splice(i, 1);
        }
        for (let i = this.#priceLayers.length - 1; i >= 0; i -= 1) {
            if (this.#priceLayers[i]!.paneId === id) this.#priceLayers.splice(i, 1);
        }
        for (let i = this.#volumeLayers.length - 1; i >= 0; i -= 1) {
            if (this.#volumeLayers[i]!.paneId === id) this.#volumeLayers.splice(i, 1);
        }

        this.#applyPanes();
        this.#syncOwnScales();
        this.resize(this.#width, this.#height);
    }

    setPaneHeights(ratios: Readonly<Record<string, number>>): void {
        let changed = false;
        for (const pane of this.#panes.slice(1)) {
            const ratio = ratios[pane.id];
            if (ratio === undefined || !Number.isFinite(ratio) || ratio <= 0) continue;
            if (pane.heightRatio === ratio) continue;
            pane.heightRatio = ratio;
            changed = true;
        }
        if (!changed) return;
        this.#applyPanes();
        this.resize(this.#width, this.#height);
    }

    paneHeights(): Record<string, number> {
        return Object.fromEntries(this.#panes.map((pane) => [pane.id, pane.heightRatio]));
    }

    subscribeLayoutChange(listener: () => void): Unsubscribe {
        this.#layoutListeners.add(listener);
        return () => this.#layoutListeners.delete(listener);
    }

    dropTargetAt(x: number, y: number): DropTarget | null {
        for (let i = 0; i < this.#panes.length; i += 1) {
            const pane = this.#panes[i]!;
            const rect = this.#layout.paneRect(pane.id);
            if (x < rect.x || x > rect.x + rect.width || y < rect.y || y > rect.y + rect.height) {
                continue;
            }
            const band = Math.min(DROP_EDGE_BAND, 0.25 * rect.height);
            // Nothing can be inserted above the main pane, so its top edge joins it.
            if (i > 0 && y < rect.y + band) return { kind: 'insert', index: i };
            if (y > rect.y + rect.height - band) return { kind: 'insert', index: i + 1 };
            return { kind: 'join', paneId: pane.id };
        }
        // The separator gap belongs to the insertion line between its neighbours,
        // so the indicator does not blink off while the pointer crosses it.
        for (let i = 0; i + 1 < this.#panes.length; i += 1) {
            const above = this.#layout.paneRect(this.#panes[i]!.id);
            const below = this.#layout.paneRect(this.#panes[i + 1]!.id);
            if (x < above.x || x > above.x + above.width) continue;
            if (y > above.y + above.height && y < below.y) return { kind: 'insert', index: i + 1 };
        }
        return null;
    }

    /**
     * Notify only when a rect actually moved: a listener that answers by
     * re-applying the same heights must not be able to start a loop.
     */
    #emitLayoutChange(): void {
        const signature = this.#panes
            .map((pane) => {
                const r = this.#layout.paneRect(pane.id);
                return `${pane.id}:${r.x},${r.y},${r.width},${r.height}`;
            })
            .join('|');
        if (signature === this.#layoutSignature) return;
        this.#layoutSignature = signature;
        for (const listener of this.#layoutListeners) {
            try {
                listener();
            } catch (error) {
                // One broken subscriber must not starve the rest; surface it without
                // unwinding the chart's own operation.
                queueMicrotask(() => {
                    throw error;
                });
            }
        }
    }

    panes(): readonly { readonly id: string; readonly heightRatio: number }[] {
        return this.#panes.map((pane) => ({ id: pane.id, heightRatio: pane.heightRatio }));
    }

    movePane(id: string, delta: number): void {
        if (id === MAIN_PANE || delta === 0) return;

        const at = this.#panes.findIndex((pane) => pane.id === id);
        if (at <= 0) return;

        // Index 0 is the main pane, permanently: nothing may move into or past
        // it, so the reorderable range is everything from 1 onward.
        const target = Math.min(Math.max(1, at + delta), this.#panes.length - 1);
        if (target === at) return;

        const [moved] = this.#panes.splice(at, 1);
        this.#panes.splice(target, 0, moved!);

        this.#applyPanes();
        this.#invalidateContent();
        this.#emitLayoutChange();
    }

    paneScale(id: string): PriceScale | null {
        return this.#paneById(id)?.priceScale ?? null;
    }

    setPaneScale(
        id: string,
        settings: {
            readonly mode?: PriceScaleMode;
            readonly autoScale?: boolean;
            readonly range?: { readonly min: number; readonly max: number } | null;
        },
    ): void {
        const scale = this.paneScale(id);
        if (scale === null) return;

        if (settings.mode !== undefined) scale.setMode(settings.mode);
        // The range first, then auto-scale: setting a range turns auto-scale off
        // by itself, so doing it the other way round would undo the caller.
        if (settings.range !== undefined && settings.range !== null) {
            scale.setManualRange(settings.range.min, settings.range.max);
        }
        if (settings.autoScale !== undefined) scale.setAutoScale(settings.autoScale);

        this.#invalidateContent();
    }

    paneRect(id: string): Rect {
        return this.#layout.paneRect(id);
    }

    setAutoScale(paneId: string, on: boolean): void {
        const scale = this.paneScale(paneId);
        if (scale === null) return;
        scale.setAutoScale(on);
        this.#invalidateContent();
    }

    /**
     * Centre the last bar at or before `time`, paging older history first when the
     * time is before what is held. Before all of the history there is, the
     * first bar goes to the left edge instead: centring it would show half a
     * screen of nothing (CHART-6).
     */
    async goToTime(time: number): Promise<NavigationResult> {
        const ticket = this.#startOver();
        const newest = this.#store.at(this.#store.length - 1);
        // At or after the newest bar is "now": the newest bar at the right edge,
        // not centred over half a screen of future.
        if (newest !== undefined && time >= newest.time) {
            this.#timeScale.scrollToLatest(this.#store.length);
            this.#invalidateContent();
            return { reached: true, earliest: this.#store.at(0)!.time };
        }
        const covered = (): boolean =>
            (this.#store.at(0)?.time ?? Number.POSITIVE_INFINITY) <= time;
        const outcome = await this.#loadUntil(covered);
        if (this.#superseded(ticket))
            return { reached: true, earliest: this.#store.at(0)?.time ?? null };

        // Nến cuối cùng tại hay trước thời điểm: ngày không có phiên thì là phiên liền trước, như
        // thị trường hôm ấy (MERIX, kế hoạch 1e task 14; BI lấy nến sau).
        const after = indexAtOrAfter(this.#store, time);
        if (after === null) return { reached: false, earliest: null };
        const index = after > 0 && this.#store.at(after)!.time > time ? after - 1 : after;
        const reached = covered();
        if (reached) this.#timeScale.centerOn(index);
        else this.#timeScale.scrollToIndex(-0.5);
        this.#invalidateContent();
        return reached
            ? { reached, earliest: this.#store.at(0)!.time }
            : { reached, shortfall: shortfallOf(outcome), earliest: this.#store.at(0)!.time };
    }

    /** Page history until `done`, or say why not; a chart with no source has nothing older. */
    async #loadUntil(done: () => boolean): Promise<LoadOutcome | 'detached'> {
        if (this.#history === null) return done() ? 'done' : 'detached';
        return this.#history.loadUntil(done, MAX_NAVIGATION_PAGES);
    }

    /**
     * Frame a preset's span back from the newest bar. History is paged until
     * the span is covered, and the frame is anchored at the right edge: when
     * the spacing limits cannot fit it, the newest bar is what stays (CHART-16).
     */
    async applyRangePreset(presetId: string): Promise<NavigationResult> {
        const ticket = this.#startOver();
        const newest = this.#store.at(this.#store.length - 1)?.time;
        if (newest === undefined) return { reached: false, earliest: null };

        const start = presetStartTime(presetId, newest);
        const covered = (): boolean =>
            start !== null && (this.#store.at(0)?.time ?? Number.POSITIVE_INFINITY) <= start;
        const outcome = await this.#loadUntil(covered);
        if (this.#superseded(ticket))
            return { reached: true, earliest: this.#store.at(0)?.time ?? null };

        const range = rangeForPreset(this.#store, presetId);
        if (range === null) return { reached: false, earliest: null };
        const margin = Math.min(this.#timeScale.rightMargin(), (range.to - range.from) * 0.4);
        this.#timeScale.setVisibleLogicalRange(
            { from: range.from - 0.5, to: range.to + Math.max(0.5, margin) },
            'right',
        );
        this.#invalidateContent();
        const reached = start === null || covered();
        return reached
            ? { reached, earliest: this.#store.at(0)!.time }
            : { reached, shortfall: shortfallOf(outcome), earliest: this.#store.at(0)!.time };
    }

    resetViewport(): void {
        this.#startOver();
        this.#defaultTimeFrame();
        // Every pane's price back on auto, so nothing is left squashed under a
        // window it was not sized for. The mode stays: a reader on log who
        // resets wants the default framing on log (K-34).
        for (const pane of this.#panes) pane.priceScale.setAutoScale(true);
        this.#invalidateContent();
    }

    resetTimeScale(): void {
        this.#startOver();
        this.#defaultTimeFrame();
        this.#invalidateContent();
    }

    scrollToRealtime(): void {
        this.#startOver();
        this.#timeScale.scrollToLatest(this.#store.length);
        this.#invalidateContent();
    }

    isAtRealtime(): boolean {
        return this.#timeScale.isAtLatest(this.#store.length);
    }

    async scrollToStart(): Promise<void> {
        const ticket = this.#startOver();
        // Everything, as far as the cap allows: Home is "the beginning", not
        // "the beginning of what happened to load".
        await this.#loadUntil(() => false);
        if (this.#superseded(ticket) || this.#store.length === 0) return;
        this.#timeScale.scrollToIndex(-0.5);
        this.#invalidateContent();
    }

    zoomBy(factor: number): void {
        this.#pointer.stopMomentum();
        // A bar of slack: a reader watching the newest bar whose last zoom
        // moved the edge a fraction is still watching it.
        if (this.#timeScale.isAtLatest(this.#store.length, 1)) this.#timeScale.stretchBy(factor);
        else this.#timeScale.zoom(this.#timeScale.width() / 2, factor);
        this.#invalidateContent();
    }

    /**
     * A host-driven jump is the reader starting over: a glide still running
     * would carry them off the place they asked for, and a pinned crosshair
     * would mark a bar from before (C2).
     */
    #startOver(): number {
        this.#pointer.stopMomentum();
        this.#pointer.clearPin();
        this.#navigation += 1;
        return this.#navigation;
    }

    /**
     * Whether a jump that was waiting for history has been overtaken: the
     * chart is gone, or the reader asked for somewhere else meanwhile. The
     * latest request wins; an older one landing after it would undo it.
     */
    #superseded(ticket: number): boolean {
        return this.#destroyed || ticket !== this.#navigation;
    }

    /** The default bar spacing, the newest bar at the right edge with the margin. */
    #defaultTimeFrame(): void {
        const count = this.#store.length;
        if (count === 0) return;
        const width = this.#timeScale.width();
        if (width <= 0) {
            this.#timeScale.fitContent(count);
            return;
        }
        this.#timeScale.setVisibleLogicalRange({ from: 0, to: width / DEFAULT_BAR_SPACING });
        this.#timeScale.scrollToLatest(count);
    }

    setRightMargin(bars: number): void {
        this.#timeScale.setRightMargin(bars);
    }

    rightMargin(): number {
        return this.#timeScale.rightMargin();
    }

    setPreviousCloseLine(visible: boolean): void {
        if (this.#previousCloseLine === visible) return;
        this.#previousCloseLine = visible;
        this.#invalidateContent();
    }

    previousCloseLineVisible(): boolean {
        return this.#previousCloseLine;
    }

    setCountdownVisible(visible: boolean): void {
        if (this.#countdownVisible === visible) return;
        this.#countdownVisible = visible;
        this.#invalidateContent();
    }

    countdownVisible(): boolean {
        return this.#countdownVisible;
    }

    setSessionBreaks(visible: boolean): void {
        if (this.#sessionBreaks === visible) return;
        this.#sessionBreaks = visible;
        this.#invalidateContent();
    }

    sessionBreaks(): boolean {
        return this.#sessionBreaks;
    }

    setWatermarkVisible(visible: boolean): void {
        if (this.#watermarkVisible === visible) return;
        this.#watermarkVisible = visible;
        this.#invalidateContent();
    }

    watermarkVisible(): boolean {
        return this.#watermarkVisible;
    }

    setCrosshairMagnet(on: boolean): void {
        this.#crosshairMagnet = on;
    }

    crosshairMagnet(): boolean {
        return this.#crosshairMagnet;
    }

    setIndicatorValueLabels(visible: boolean): void {
        if (this.#indicatorValues === visible) return;
        this.#indicatorValues = visible;
        this.#invalidateContent();
    }

    indicatorValueLabels(): boolean {
        return this.#indicatorValues;
    }

    display(): ChartDisplay {
        return {
            rightMargin: this.rightMargin(),
            previousCloseLine: this.#previousCloseLine,
            countdown: this.#countdownVisible,
            rangeLabels: this.#rangeLabels,
            sessionBreaks: this.#sessionBreaks,
            watermark: this.#watermarkVisible,
            crosshairMagnet: this.#crosshairMagnet,
            indicatorValues: this.#indicatorValues,
        };
    }

    #applyDisplay(display: Partial<ChartDisplay>): void {
        if (display.rightMargin !== undefined) this.setRightMargin(display.rightMargin);
        if (display.previousCloseLine !== undefined) {
            this.setPreviousCloseLine(display.previousCloseLine);
        }
        if (display.countdown !== undefined) this.setCountdownVisible(display.countdown);
        if (display.rangeLabels !== undefined) this.setRangeLabels(display.rangeLabels);
        if (display.sessionBreaks !== undefined) this.setSessionBreaks(display.sessionBreaks);
        if (display.watermark !== undefined) this.setWatermarkVisible(display.watermark);
        if (display.crosshairMagnet !== undefined) this.setCrosshairMagnet(display.crosshairMagnet);
        if (display.indicatorValues !== undefined) {
            this.setIndicatorValueLabels(display.indicatorValues);
        }
    }

    axisTicks(paneId: string): readonly PriceTick[] {
        return this.#drawnTicks.get(paneId) ?? [];
    }

    axisLabels(): readonly AxisLabelBox[] {
        return this.#axisLabels.map(({ kind, paneId, text, top, height }) => ({
            kind,
            paneId,
            text,
            top,
            height,
        }));
    }

    setPriceAxisPlacement(placement: PriceAxisPlacement): void {
        if (this.#layout.priceAxisPlacement() === placement) return;
        this.#layout.setPriceAxisPlacement(placement);
        // The plot's width changed, so every pane's transform did too.
        this.resize(this.#width, this.#height);
    }

    priceAxisPlacement(): PriceAxisPlacement {
        return this.#layout.priceAxisPlacement();
    }

    setPriceScaleMode(mode: PriceScaleMode): void {
        this.#mainScale().setMode(mode);
        this.#invalidateContent();
    }

    priceScaleMode(): PriceScaleMode {
        return this.#mainScale().mode();
    }

    /**
     * The faint symbol and interval behind the bars.
     *
     * Null turns it off. The chart does not know its own symbol — the
     * application does — so it is told rather than asked.
     */
    setWatermark(watermark: { symbol: string; timeframe: string } | null): void {
        this.#watermark = watermark;
        this.#invalidateContent();
    }

    /**
     * The previous session's close, as a reference line.
     *
     * Supplied rather than derived: which bar counts as "previous" depends on
     * the timeframe and the exchange's calendar, and neither is the chart's to
     * know.
     */
    setPreviousClose(price: number | null): void {
        if (this.#previousClose === price) return;
        this.#previousClose = price;
        this.#invalidateContent();
    }

    addPriceLine(options: PriceLineOptions): IPriceLine {
        const entry = { options: { ...options } };
        this.#priceLines.add(entry);
        this.#invalidateContent();
        return {
            update: (patch) => {
                entry.options = { ...entry.options, ...patch };
                this.#invalidateContent();
            },
            remove: () => {
                if (this.#priceLines.delete(entry)) this.#invalidateContent();
            },
        };
    }

    setEvents(events: readonly ChartEvent[]): void {
        this.#events = [...events];
        this.#invalidateContent();
    }

    /** Label the high and low of what is on screen. */
    setRangeLabels(visible: boolean): void {
        if (this.#rangeLabels === visible) return;
        this.#rangeLabels = visible;
        this.#invalidateContent();
    }

    setSessionShading(shade: ((time: number) => string | null) | null): void {
        this.#sessionShade = shade;
        this.#invalidateContent();
    }

    setVolumeProfile(options: VolumeProfileOptions | null): void {
        this.#profileOptions = options;
        if (options === null) this.#profiles.delete(VISIBLE_PROFILE);
        this.#invalidateContent();
    }

    setProfileMarket(market: ProfileMarket): void {
        this.#profileMarket = market;
        this.#profiles.clear();
        this.#invalidateContent();
    }

    volumeProfile(drawingId: string = VISIBLE_PROFILE): VolumeProfile | null {
        return this.#profiles.get(drawingId)?.profile ?? null;
    }

    /**
     * A profile over bars `from`..`to`, computed again only when its key moves:
     * the range, the rows, the pane's height, the bars or its settings. A pan
     * inside one bar, a crosshair move or a redraw for anything else reuses it.
     */
    #profileFor(
        id: string,
        from: number,
        to: number,
        settings: ProfileSettings,
    ): VolumeProfile | null {
        const height = this.#layout.paneRect(MAIN_PANE).height;
        const key = [
            from,
            to,
            settings.rows,
            height,
            this.#store.revision,
            settings.valueArea,
            settings.excludeAuction,
            settings.developingPoc,
        ].join('|');
        const cached = this.#profiles.get(id);
        if (cached?.key === key) return cached.profile;

        const profile = this.#computeProfile(from, to, settings);
        this.#profiles.set(id, { key, profile });
        return profile;
    }

    /** A profile over bars `from`..`to`, uncached: `#profileFor` keeps it. */
    #computeProfile(from: number, to: number, settings: ProfileSettings): VolumeProfile | null {
        // The step at the range's highest price: the coarsest in it, so no row
        // splits a tick anywhere in the range.
        const range = this.#store.priceRange(from, to + 1);
        if (range === null) return null;
        const exclude = settings.excludeAuction ? this.#profileMarket.isAuction : null;
        return computeVolumeProfile(this.#store, {
            from,
            to,
            rows: settings.rows,
            tick: this.#profileMarket.tickAt(range.max),
            valueArea: settings.valueArea,
            developing: settings.developingPoc,
            ...(exclude === null ? {} : { exclude }),
        });
    }

    /** The bars a fixed-range profile's two anchors span, first to last, and its settings. */
    #fixedRange(
        anchors: readonly DrawingAnchor[],
        style: Partial<DrawingStyle>,
    ): { from: number; to: number; settings: ProfileSettings } {
        const projection = this.#projection();
        const [a, b] = anchors.map((anchor) => Math.round(projection.timeToIndex(anchor.time))) as [
            number,
            number,
        ];
        return {
            from: Math.min(a, b),
            to: Math.max(a, b),
            settings: {
                rows: style.profileRows ?? PROFILE_ROWS.default,
                // A bad saved value is NaN here, which the profile reads as 70%.
                valueArea: (style.profileValueArea ?? PROFILE_VALUE_AREA.default) / 100,
                excludeAuction: style.excludeAuction === true,
                developingPoc: false,
            },
        };
    }

    /**
     * A fixed-range profile's anchors on the top and bottom edges of its rows,
     * each keeping its time: the box it draws, its handles and the area that
     * grabs it then frame the histogram exactly (review M-1). With nothing
     * traded between them they stay where they were put.
     */
    #frameRange(anchors: readonly DrawingAnchor[], style: Partial<DrawingStyle>): DrawingAnchor[] {
        const { from, to, settings } = this.#fixedRange(anchors, style);
        const profile = this.#computeProfile(from, to, settings);
        if (profile === null) return [...anchors];
        return [
            { time: anchors[0]!.time, price: profile.rows.at(-1)!.high },
            { time: anchors[1]!.time, price: profile.rows[0]!.low },
        ];
    }

    /**
     * A forecast is made from a bar's close: its source sits on the close of
     * the bar it was placed on, at that bar's time. Past the last bar, where
     * there is no close yet, it stays where it was put.
     */
    #fromClose(anchors: readonly DrawingAnchor[]): DrawingAnchor[] {
        const index = Math.round(this.#projection().timeToIndex(anchors[0]!.time));
        const bar = index >= 0 && index < this.#store.length ? this.#store.at(index) : undefined;
        if (bar === undefined) return [...anchors];
        // The market's close, not a Heikin Ashi average or a brick's edge.
        const { bars, indexOf } = this.#priced();
        const real = bars.at(indexOf(bar.time)) ?? bar;
        return [{ time: bar.time, price: real.close }, ...anchors.slice(1)];
    }

    /**
     * A bars pattern's bars: those from one anchor's bar to the other's, their
     * prices copied, the corners moved onto the first and last bar's time at
     * the highest high and lowest low, so the copy lands exactly on them. No
     * bars when none lies between (drawn past the last one), which refuses it.
     */
    #copyBars(anchors: readonly DrawingAnchor[]): {
        anchors: DrawingAnchor[];
        pattern: PatternBar[];
    } {
        const projection = this.#projection();
        const [a, b] = anchors.map((anchor) => Math.round(projection.timeToIndex(anchor.time)));
        const from = Math.max(0, Math.min(a!, b!));
        const to = Math.min(this.#store.length - 1, Math.max(a!, b!), from + PATTERN_BARS_MAX - 1);
        if (to < from) return { anchors: [...anchors], pattern: [] };
        // The real bars under the drawn ones, on a derived series as many as they are.
        // shortcut: past PATTERN_BARS_MAX real bars the copy ends early but the box
        // still spans every drawn bar; frame the box on the last copied bar if Renko users hit it.
        const { bars, indexOf } = this.#priced();
        const first = Math.max(0, indexOf(this.#store.at(from)!.time));
        const last = Math.min(indexOf(this.#store.at(to)!.time), first + PATTERN_BARS_MAX - 1);
        const pattern: PatternBar[] = [];
        for (let index = first; index <= last; index += 1) {
            const { open, high, low, close } = bars.at(index)!;
            pattern.push({ open, high, low, close });
        }
        return {
            anchors: [
                {
                    time: this.#store.at(from)!.time,
                    price: Math.max(...pattern.map((bar) => bar.high)),
                },
                {
                    time: this.#store.at(to)!.time,
                    price: Math.min(...pattern.map((bar) => bar.low)),
                },
            ],
            pattern,
        };
    }

    /** FRVP: the bars between a drawing's two anchors, at its own rows and value area. */
    #fixedProfile(drawing: Drawing): VolumeProfile | null {
        const { from, to, settings } = this.#fixedRange(drawing.anchors, drawing.style);
        return this.#profileFor(drawing.id, from, to, settings);
    }

    /** VPVR: the bars on screen, from the pane's left or right edge, under the candles. */
    #drawVisibleProfile(ctx: CanvasRenderingContext2D, main: Rect, scale: PriceScale): void {
        const options = this.#profileOptions!;
        const range = this.#timeScale.visibleLogicalRange();
        const from = Math.max(0, Math.floor(range.from));
        const to = Math.min(this.#store.length - 1, Math.ceil(range.to));
        if (to < from) {
            this.#profiles.delete(VISIBLE_PROFILE);
            return;
        }
        const profile = this.#profileFor(VISIBLE_PROFILE, from, to, options);
        if (profile === null) return;

        const left = options.placement === 'left';
        ctx.save();
        ctx.beginPath();
        ctx.rect(main.x, main.y, main.width, main.height);
        ctx.clip();
        drawVolumeProfile(ctx, profile, {
            priceToY: (price) => main.y + scale.priceToY(price),
            edge: left ? main.x : main.x + main.width,
            direction: left ? 1 : -1,
            // Never past the pane, whatever a saved setting says.
            length: main.width * (Number.isFinite(options.width) ? clamp01(options.width) : 0.3),
            lineFrom: main.x,
            lineTo: main.x + main.width,
            colors: inkStyle({ ...profileColors(this.#theme), ...options.colors }, this.#ink),
            barX: (offset) => main.x + this.#timeScale.indexToX(from + offset - 0.5),
        });
        ctx.restore();
    }

    rangeLabelsVisible(): boolean {
        return this.#rangeLabels;
    }

    setLastPriceLine(visible: boolean): void {
        if (this.#lastPriceLine === visible) return;
        this.#lastPriceLine = visible;
        this.#invalidateContent();
    }

    lastPriceLineVisible(): boolean {
        return this.#lastPriceLine;
    }

    setLastPriceCountdown(text: string | null): void {
        // Called once a second by a ticking clock: a repaint per call would be
        // one series redraw a second whether or not the text moved.
        const next = text === '' ? null : text;
        if (this.#countdown === next) return;
        // A second line appearing or going changes the label's height, and with
        // it which tick labels it covers.
        if ((this.#countdown === null) !== (next === null)) this.#layers.markDirty('grid');
        this.#countdown = next;
        this.#layers.markDirty('series');
        this.#scheduleRender();
    }

    // ------------------------------------------------------------- accessors

    setDataSource(
        source: ChartDataSource | null,
        base?: HistoryBase,
        pageSize = DEFAULT_HISTORY_PAGE,
    ): void {
        if (this.#history !== null) {
            this.#history.cancel();
            // Gỡ nguồn thì lệnh đi tới đang chờ trang của nó hết hiệu lực, kẻo đặt khung lên nến khác.
            // Nến sắp được thay và đánh số lại: dừng quán tính, bỏ con trỏ ghim cũng là đúng.
            this.#startOver();
        }
        if (source === null || base === undefined) {
            this.#history = null;
            return;
        }
        this.#history = new HistoryLoader(source, base, pageSize, {
            store: this.#store,
            timeScale: this.#timeScale,
            onLoaded: () => {
                this.#invalidateContent();
                // Prepending renumbers every bar. Without this the application's
                // indicators keep the old indices and strand themselves off-screen.
                this.#emitDataChange();
            },
            onStateChange: () => this.#emitHistoryState(),
        });
        void this.#history.maybeLoadOlder();
    }

    timeScale(): TimeScale {
        return this.#timeScale;
    }

    priceScale(): PriceScale {
        return this.#mainScale();
    }

    subscribeCrosshairMove(listener: (position: CrosshairPosition | null) => void): Unsubscribe {
        return this.#pointer.onCrosshairMove(listener);
    }

    drawings(): IDrawings {
        return this.#drawingsApi;
    }

    saveState(): string {
        return serializeChartState({
            version: CHART_SCHEMA_VERSION,
            seriesType: this.#seriesType,
            viewport: this.#savedViewport(),
            priceScaleMode: this.priceScaleMode(),
            lastPriceLine: this.#lastPriceLine,
            priceScaleInverted: this.#mainScale().isInverted(),
            priceScaleLocked: this.#mainScale().isLocked(),
            priceAxisPlacement: this.priceAxisPlacement(),
            gridVisible: this.#gridVisible,
            display: this.display(),
            visibleRange: null,
            drawings: this.#drawingStore.all(),
        });
    }

    /**
     * The viewport as a bar time plus two offsets.
     *
     * Logical indices shift under the chart whenever an older page of history
     * arrives, so saving them meant coming back to a different stretch of the
     * market. A bar's timestamp does not move.
     */
    #savedViewport(): SavedViewport | null {
        const count = this.#store.length;
        if (count === 0) return null;

        const range = this.#timeScale.visibleLogicalRange();
        const anchorIndex = Math.min(count - 1, Math.max(0, Math.round(range.to)));
        const anchor = this.#store.at(anchorIndex);
        if (anchor === undefined) return null;

        return {
            anchorTime: anchor.time,
            anchorOffset: range.to - anchorIndex,
            span: range.to - range.from,
        };
    }

    /**
     * Put the right edge back on the bar it was on.
     *
     * A viewport whose anchor bar is not in this history — a different
     * instrument, or a window that never reached that far back — is not
     * restored at all. Guessing at an index would land the user somewhere they
     * never were, which is worse than the default framing.
     */
    #restoreViewport(viewport: SavedViewport): boolean {
        const count = this.#store.length;
        if (count === 0) return false;

        const index = this.#store.indexOfTime(viewport.anchorTime);
        if (index >= count || this.#store.at(index)?.time !== viewport.anchorTime) return false;

        const to = index + viewport.anchorOffset;
        this.#timeScale.setVisibleLogicalRange({ from: to - viewport.span, to });
        // setVisibleLogicalRange honours the left edge and lets the spacing limits
        // trim the right one. The right edge is the one that was saved, so put it
        // back where it belongs.
        this.#timeScale.shiftBy(to - this.#timeScale.visibleLogicalRange().to);
        return true;
    }

    loadState(payload: string, options: { readonly viewport?: boolean } = {}): boolean {
        const state = deserializeChartState(payload);
        if (state.display != null) this.#applyDisplay(state.display);
        this.#seriesType = state.seriesType;
        this.#drawingStore.restore(state.drawings);
        if (state.priceScaleMode !== null) this.setPriceScaleMode(state.priceScaleMode);
        if (state.lastPriceLine !== null) this.setLastPriceLine(state.lastPriceLine);
        if (state.priceAxisPlacement !== null) {
            this.setPriceAxisPlacement(state.priceAxisPlacement);
        }
        if (state.priceScaleInverted !== null) {
            this.#mainScale().setInverted(state.priceScaleInverted);
        }
        // Last of the three: locking first would refuse the range the viewport
        // restore is about to ask for.
        if (state.priceScaleLocked !== null) this.#mainScale().setLocked(state.priceScaleLocked);
        if (state.gridVisible !== null) this.setGridVisible(state.gridVisible);
        let restored = false;
        if (options.viewport === false) {
            // The caller frames the chart itself.
        } else if (state.viewport !== null) {
            restored = this.#restoreViewport(state.viewport);
        } else if (state.visibleRange !== null) {
            // A version 1 payload. Its indices mean whatever they meant when it was
            // written; applying them verbatim is the only reading available.
            this.#timeScale.setVisibleLogicalRange(state.visibleRange);
            restored = true;
        }
        // The actions on the stack describe drawings that may no longer exist.
        this.#commands.clear();
        this.#invalidateContent();
        return restored;
    }

    bars(): readonly Bar[] {
        return this.#store.slice(0, this.#store.length);
    }

    barCount(): number {
        return this.#store.length;
    }

    barAt(index: number): Bar | undefined {
        return this.#store.at(index);
    }

    subscribeDataChange(listener: () => void): Unsubscribe {
        this.#dataListeners.add(listener);
        return () => this.#dataListeners.delete(listener);
    }

    subscribeMeasure(listener: (measure: Measurement | null) => void): Unsubscribe {
        this.#measureListeners.add(listener);
        // Told at once: a host that let go and came back (another chart in front
        // meanwhile) would otherwise wait for the next change (review M-1).
        const now = this.#measureNow(this.#tools.preview());
        this.#measureTold = JSON.stringify(now);
        listener(now);
        return () => this.#measureListeners.delete(listener);
    }

    /** The range being drawn, else the measuring drawing selected, as numbers; null for none. */
    #measureNow(preview: DrawingPreview | null): Measurement | null {
        const selectedId = this.#drawingStore.selectedId();
        const selected = selectedId === null ? undefined : this.#drawingStore.get(selectedId);
        const source =
            preview !== null && MEASURE_KINDS.has(preview.kind) && preview.anchors.length >= 2
                ? preview
                : selected !== undefined && MEASURE_KINDS.has(selected.kind)
                  ? selected
                  : null;
        const [from, to] = source?.anchors ?? [];
        return source === null || from === undefined || to === undefined
            ? null
            : measurement(source.kind, from, to, this.#projection());
    }

    /** Tell the measure listeners what is measured now, if it changed (drawn with the drawings). */
    #tellMeasure(preview: DrawingPreview | null): void {
        if (this.#measureListeners.size === 0) return;
        const measure = this.#measureNow(preview);
        const told = JSON.stringify(measure);
        if (told === this.#measureTold) return;
        this.#measureTold = told;
        for (const listener of this.#measureListeners) listener(measure);
    }

    subscribeContextMenu(listener: (event: ContextMenuEvent) => void): Unsubscribe {
        this.#contextMenuListeners.add(listener);
        return () => this.#contextMenuListeners.delete(listener);
    }

    subscribeCrosshairPin(listener: (position: CrosshairPosition | null) => void): Unsubscribe {
        return this.#pointer.onCrosshairPin(listener);
    }

    stopMomentum(): void {
        this.#pointer.stopMomentum();
    }

    historyState(): HistoryState | null {
        const history = this.#history;
        if (history === null) return null;
        return {
            loading: history.isLoading(),
            exhausted: history.isExhausted(),
            error: history.lastError(),
        };
    }

    subscribeHistoryState(listener: (state: HistoryState) => void): Unsubscribe {
        this.#historyListeners.add(listener);
        return () => this.#historyListeners.delete(listener);
    }

    #emitHistoryState(): void {
        const state = this.historyState();
        if (state === null) return;
        for (const listener of this.#historyListeners) listener(state);
    }

    setLinkedCrosshair(time: number | null): void {
        if (this.#linkedCrosshairTime === time) return;
        this.#linkedCrosshairTime = time;
        this.#layers.markDirty('overlay');
        this.#scheduleRender();
    }

    retryHistory(): void {
        this.#history?.retry();
        void this.#history?.maybeLoadOlder();
    }

    locale(): string {
        return this.#locale;
    }

    theme(): ChartTheme {
        return this.#theme;
    }

    setCandleStyle(style: Partial<CandleStyle>): void {
        this.#candleStyle = { ...this.#candleStyle, ...style };
        this.#invalidateContent();
    }

    candleStyle(): CandleStyle {
        return this.#candleStyle;
    }

    /** Legacy single-volume setter: restyles every volume layer, as callers cannot name one. */
    setVolumeStyle(style: Partial<VolumeStyle>): void {
        this.#volumeStyle = { ...this.#volumeStyle, ...style };
        for (const layer of this.#volumeLayers) layer.style = { ...layer.style, ...style };
        this.#invalidateContent();
    }

    volumeStyle(): VolumeStyle {
        return this.#volumeStyle;
    }

    setAxisStyle(style: Partial<AxisStyle>): void {
        this.#axisStyle = { ...this.#axisStyle, ...style };
        this.#invalidateContent();
    }

    axisStyle(): AxisStyle {
        return this.#axisStyle;
    }

    setGridStyle(style: Partial<GridStyle>): void {
        if (style.color !== undefined) this.#gridColorChosen = true;
        this.#gridStyle = { ...this.#gridStyle, ...style };
        this.#invalidateContent();
    }

    gridStyle(): GridStyle {
        return this.#gridStyle;
    }

    setGridVisible(visible: Partial<GridVisibility>): void {
        this.#gridVisible = { ...this.#gridVisible, ...visible };
        this.#invalidateContent();
    }

    gridVisible(): GridVisibility {
        return this.#gridVisible;
    }

    setCrosshairStyle(style: Partial<CrosshairStyle>): void {
        this.#crosshairStyle = { ...this.#crosshairStyle, ...style };
        this.#layers.markDirty('overlay');
        this.#scheduleRender();
    }

    crosshairStyle(): CrosshairStyle {
        return this.#crosshairStyle;
    }

    setPricePrecision(precision: number | null): void {
        if (
            precision !== null &&
            (!Number.isInteger(precision) || precision < 0 || precision > 20)
        ) {
            throw new RangeError(
                `Price precision must be a whole number from 0 to 20, received ${precision}`,
            );
        }
        this.#pricePrecision = precision;
        this.#invalidateContent();
    }

    pricePrecision(): number | null {
        return this.#pricePrecision;
    }

    setTheme(theme: ChartTheme): void {
        if (this.#theme === theme) return;
        const old = this.#styles;
        this.#theme = theme;
        this.#styles = themeStyles(theme);

        // The styles a caller has since overridden are theirs; everything the
        // theme owns follows it.
        const { crosshair, axis, candle, volume, line } = this.#styles;
        this.#crosshairStyle = follow(this.#crosshairStyle, old.crosshair, crosshair);
        this.#axisStyle = follow(this.#axisStyle, old.axis, axis);
        this.#candleStyle = follow(this.#candleStyle, old.candle, candle);
        this.#volumeStyle = follow(this.#volumeStyle, old.volume, volume);
        for (const layer of this.#volumeLayers)
            layer.style = follow(layer.style, old.volume, volume);
        for (const entry of this.#lines) entry.style = follow(entry.style, old.line, line);
        if (!this.#gridColorChosen) {
            this.#gridStyle = { ...this.#gridStyle, color: this.#styles.grid.color };
        }
        // The crosshair's own boxes live on the overlay, which a content repaint
        // does not reach.
        this.#layers.markDirty('overlay');
        this.#invalidateContent();
    }

    setTimeZone(timeZone: string): void {
        try {
            // Intl is the authority on which zones exist; a hand-written list
            // would go stale and reject somewhere real.
            new Intl.DateTimeFormat(this.#locale, { timeZone }).format(0);
        } catch {
            throw new RangeError(`Unknown time zone: ${timeZone}`);
        }
        this.#timeZone = timeZone;
        this.#invalidateContent();
    }

    timeZone(): string {
        return this.#timeZone;
    }

    /**
     * Composite every layer into one image.
     *
     * Returns null rather than throwing where there is no canvas to draw on: a
     * screenshot is a convenience, and failing to take one should not end the
     * session.
     */
    toDataURL(): string | null {
        try {
            const first = this.#layers.canvas('grid');
            if (first === undefined) return null;

            const target = first.ownerDocument.createElement('canvas');
            target.setAttribute('aria-hidden', 'true');
            target.width = first.width;
            target.height = first.height;

            const ctx = target.getContext('2d');
            if (ctx === null) return null;

            ctx.fillStyle = this.#styles.background;
            ctx.fillRect(0, 0, target.width, target.height);

            for (const id of LAYER_ORDER) {
                const layer = this.#layers.canvas(id);
                if (layer !== undefined) ctx.drawImage(layer, 0, 0);
            }

            return target.toDataURL('image/png');
        } catch {
            return null;
        }
    }

    resize(width: number, height: number): void {
        if (this.#destroyed) return;

        this.#width = Math.max(0, width);
        this.#height = Math.max(0, height);

        const ratio =
            typeof globalThis.devicePixelRatio === 'number' ? globalThis.devicePixelRatio : 1;
        const dpr = ratio > 0 ? ratio : 1;

        this.#layout.setSize(this.#width, this.#height, dpr);
        this.#layers.resize(this.#width, this.#height, dpr);

        this.#timeScale.setWidth(this.#layout.paneRect(MAIN_PANE).width);
        for (const pane of this.#panes) {
            pane.priceScale.setHeight(this.#layout.paneRect(pane.id).height);
        }
        for (const layer of this.#volumeLayers) {
            layer.scale?.setHeight(this.#layout.paneRect(layer.paneId).height);
        }

        this.#scheduleRender();
        this.#emitLayoutChange();
    }

    destroy(): void {
        if (this.#destroyed) return;
        this.#destroyed = true;
        this.#resizeObserver?.disconnect();
        this.#resizeObserver = null;
        this.#scheduler.destroy();
        this.#pointer.detach();
        this.#contextMenuListeners.clear();
        this.#historyListeners.clear();
        this.#layers.destroy();
    }

    // -------------------------------------------------------------- internal

    /** Copy the selection, offset so the copy is visible rather than hidden beneath. */
    #duplicateSelected(): void {
        const store = this.#drawingStore;
        const id = store.selectedId();
        const original = id === null ? undefined : store.get(id);
        if (original === undefined) return;

        const spacing = this.#timeScale.barSpacing();
        const offsetTime =
            spacing > 0
                ? (this.#timeScale.visibleLogicalRange().to -
                      this.#timeScale.visibleLogicalRange().from) *
                  0.03
                : 1;
        const bar = this.#store.at(0);
        const step =
            this.#store.length > 1 && bar !== undefined
                ? (this.#store.at(this.#store.length - 1)!.time - bar.time) /
                  (this.#store.length - 1)
                : 1;

        let copy: Drawing | null = null;
        this.#commands.execute({
            label: 'duplicate drawing',
            do: () => {
                if (copy === null) {
                    copy = store.add({
                        kind: original.kind,
                        anchors: original.anchors.map((anchor) => ({
                            time: anchor.time + step * offsetTime,
                            price: anchor.price,
                        })),
                        style: original.style,
                        ...(original.text === undefined ? {} : { text: original.text }),
                        ...(original.symbols === undefined ? {} : { symbols: original.symbols }),
                        ...(original.timeframes === undefined
                            ? {}
                            : { timeframes: original.timeframes }),
                        ...(original.pattern === undefined ? {} : { pattern: original.pattern }),
                    });
                } else {
                    store.restore([...store.all(), copy]);
                }
                store.select(copy.id);
            },
            undo: () => {
                if (copy !== null) store.remove(copy.id);
            },
        });
    }

    /**
     * Clearing is undoable: deleting an afternoon of annotation by accident is
     * easy. It clears this chart's drawings; the ones kept to another symbol
     * are not on screen, and wiping them unseen would be a loss nobody saw.
     */
    #clearAll(): void {
        const store = this.#drawingStore;
        const snapshot = store
            .all()
            .map((drawing) => ({ ...drawing, anchors: [...drawing.anchors] }));
        const gone = new Set(this.#here().map((drawing) => drawing.id));
        if (gone.size === 0) return;

        this.#commands.execute({
            label: 'clear drawings',
            // Xoá từng hình. Id của hình đã xoá không bao giờ bị cấp lại, kể cả qua
            // `restore` lúc hoàn tác, vì bộ đếm id không bao giờ giảm (review M-1).
            do: () => {
                for (const id of gone) store.remove(id);
            },
            undo: () => store.restore(snapshot),
        });
    }

    /**
     * Một thao tác sửa hình thành một bước hoàn tác: chụp cả danh sách trước và
     * sau (hình là đối tượng bất biến nên chỉ tốn một mảng tham chiếu), hoàn tác
     * và làm lại bằng `restore`. Thao tác không đổi gì thì không vào lịch sử;
     * thao tác ném lỗi (hình khoá, id lạ) thì ném trước khi ghi.
     */
    #edit(label: string, change: () => unknown, coalesceKey?: string): void {
        const store = this.#drawingStore;
        const before = [...store.all()];
        // Hoàn tác xoá hay làm lại dán phải chọn lại đúng các hình lúc ấy.
        const picked = () => ({ ids: [...store.selectedIds()], id: store.selectedId() });
        const pickedBefore = picked();
        change();
        const after = [...store.all()];
        const pickedAfter = picked();
        // So cấu trúc chỉ với hình đổi tham chiếu: `update` luôn dựng đối tượng mới,
        // kể cả khi patch không đổi giá trị nào (bảng thuộc tính áp lại màu cũ).
        const same = (d: Drawing, i: number): boolean =>
            d === before[i] || JSON.stringify(d) === JSON.stringify(before[i]);
        if (after.length === before.length && after.every(same)) return;

        let first = true;
        this.#commands.execute(
            {
                label,
                do: () => {
                    // Lần đầu thay đổi đã xảy ra ở trên.
                    if (first) first = false;
                    else {
                        store.restore(after);
                        store.setSelection(pickedAfter.ids, pickedAfter.id);
                    }
                },
                undo: () => {
                    store.restore(before);
                    store.setSelection(pickedBefore.ids, pickedBefore.id);
                },
            },
            coalesceKey,
        );
    }

    /** The drawings that belong on this chart's symbol and timeframe. */
    #here(): readonly Drawing[] {
        const context = this.#drawingContext;
        const store = this.#drawingStore;
        return context === null
            ? store.all()
            : store.all().filter((drawing) => store.appliesTo(drawing, context));
    }

    #buildDrawingsApi(): IDrawings {
        const store = this.#drawingStore;
        const tools = this.#tools;
        const commands = this.#commands;

        return {
            activate: (kind) => tools.activate(kind),
            active: () => tools.active(),
            cancel: () => tools.cancel(),
            finishCreate: () => {
                const done = tools.finishCreate();
                this.#invalidateDrawings();
                return done;
            },
            setStayInDrawingMode: (on) => tools.setStayInDrawingMode(on),
            stayInDrawingMode: () => tools.stayInDrawingMode(),
            setInteractive: (on) => {
                this.#drawingsInteractive = on;
                if (on) return;
                // Lần kéo đang dở trả hình về chỗ cũ, công cụ đang cầm bị bỏ.
                tools.cancel();
                this.#invalidateDrawings();
            },
            setMagnet: (on) => {
                this.#magnetStrength = on ? 'weak' : 'off';
            },
            selectedIds: () => this.#drawingStore.selectedIds(),
            addToSelection: (id: string) => {
                this.#drawingStore.addToSelection(id);
                this.#invalidateDrawings();
            },
            removeFromSelection: (id: string) => {
                this.#drawingStore.removeFromSelection(id);
                this.#invalidateDrawings();
            },
            selectWithin: (matches: (drawing: Drawing) => boolean) => {
                this.#drawingStore.selectWithin(matches);
                this.#invalidateDrawings();
            },
            bringToFront: (id: string) =>
                this.#edit('bring to front', () => store.bringToFront(id)),
            sendToBack: (id: string) => this.#edit('send to back', () => store.sendToBack(id)),
            group: (ids: readonly string[]) => this.#edit('group drawings', () => store.group(ids)),
            ungroup: (id: string) => this.#edit('ungroup drawings', () => store.ungroup(id)),
            copySelected: () => this.#drawingStore.copy(this.#drawingStore.selectedIds()),
            paste: (drawings: readonly Drawing[]) => {
                // A paste lands on this chart, as a drawing made here would (K-81).
                const context = this.#drawingContext;
                this.#edit('paste drawings', () =>
                    store.paste(
                        context === null
                            ? drawings
                            : drawings.map((drawing) => ({
                                  ...drawing,
                                  symbols: [context.symbol],
                                  timeframes: [],
                              })),
                    ),
                );
                this.#invalidateDrawings();
            },
            replaceAll: (drawings: readonly Drawing[]) => {
                store.restore(drawings);
                commands.clear();
                this.#invalidateDrawings();
            },
            appliesTo: (drawing: Drawing, context: DrawingContext) =>
                this.#drawingStore.appliesTo(drawing, context),
            setContext: (context: DrawingContext | null) => {
                this.#drawingContext = context;
                this.#invalidateDrawings();
            },
            here: () => this.#here(),
            drawingAt: (point, pointer) =>
                this.#drawingAt(point, pointer === 'touch' ? TOUCH_TOLERANCE : undefined),
            placement: () => (this.#touching() ? this.#tools.placement() : null),
            magnet: () => this.#magnetStrength !== 'off',
            setMagnetStrength: (strength: MagnetStrength) => {
                this.#magnetStrength = strength;
            },
            magnetStrength: () => this.#magnetStrength,
            all: () => store.all(),
            get: (id) => store.get(id),
            select: (id) => store.select(id),
            selectedId: () => store.selectedId(),
            hoveredId: () => store.hoveredId(),
            highlight: (id) => {
                store.setHighlighted(id);
                this.#invalidateDrawings();
            },
            highlightedId: () => store.highlightedId(),
            update: (id, patch) =>
                this.#edit(
                    'update drawing',
                    () => store.update(id, patch),
                    `update:${id}:${Object.keys(patch).sort().join(',')}`,
                ),
            updateMany: (ids, patch) =>
                this.#edit(
                    'update drawings',
                    () => {
                        const before = [...store.all()];
                        try {
                            for (const id of ids) store.update(id, patch);
                        } catch (error) {
                            store.restore(before);
                            throw error;
                        }
                    },
                    `update:${[...ids].sort().join(',')}:${Object.keys(patch).sort().join(',')}`,
                ),
            setLevels: (id, levels) =>
                this.#edit('set levels', () => store.setLevels(id, levels), `levels:${id}`),
            remove: (id) => this.#edit('remove drawing', () => store.remove(id)),
            takeBack: (id) => commands.takeBack((command) => command.creates?.() === id),
            deleteSelected: () => tools.deleteSelected(),
            duplicate: () => this.#duplicateSelected(),
            lockAll: () => this.#bulk('lock all', (d) => (d.locked ? null : { locked: true })),
            unlockAll: () => this.#bulk('unlock all', (d) => (d.locked ? { locked: false } : null)),
            hideAll: () => this.#bulk('hide all', (d) => (d.visible ? { visible: false } : null)),
            showAll: () => this.#bulk('show all', (d) => (d.visible ? null : { visible: true })),
            clear: () => this.#clearAll(),
            undo: () => void commands.undo(),
            redo: () => void commands.redo(),
            canUndo: () => commands.canUndo(),
            canRedo: () => commands.canRedo(),
            bounds: (id) => this.#drawingBounds(id),
            points: (id) => {
                const projection = this.#projection();
                return (store.get(id)?.anchors ?? []).map((anchor) => ({
                    x: projection.timeToX(anchor.time),
                    y: projection.priceToY(anchor.price),
                }));
            },
            onChange: (listener) => {
                const offStore = store.onChange(listener);
                const offCommands = commands.onChange(listener);
                return () => {
                    offStore();
                    offCommands();
                };
            },
        };
    }

    /**
     * Pull an anchor onto the nearest open, high, low or close of its own bar.
     *
     * Only when it is already close: snapping from anywhere would fight the
     * user rather than help them. The threshold is in price, derived from the
     * pane height, so it means the same thing at every zoom.
     */
    #snapAnchor(anchor: { time: number; price: number }): { time: number; price: number } {
        if (this.#magnetStrength === 'off' || this.#store.length === 0) return anchor;

        const index = Math.round(
            this.#timeScale.xToIndex(
                this.#projection().timeToX(anchor.time) - this.#layout.paneRect(MAIN_PANE).x,
            ),
        );
        const bar = this.#store.at(index);
        if (bar === undefined) return anchor;

        const range = this.#mainScale().visibleRange();
        // Strong means always: the nearest of the four wins however far away it
        // is, which is what an analyst marking levels off candles wants. Weak
        // leaves the anchor alone unless one is genuinely close, which is what
        // everybody else wants.
        const threshold =
            this.#magnetStrength === 'strong'
                ? Number.POSITIVE_INFINITY
                : (range.max - range.min) * MAGNET_THRESHOLD_RATIO;

        let best = anchor.price;
        let bestDistance = threshold;
        for (const candidate of [bar.open, bar.high, bar.low, bar.close]) {
            const distance = Math.abs(candidate - anchor.price);
            if (distance < bestDistance) {
                best = candidate;
                bestDistance = distance;
            }
        }

        // The time snaps whenever the price did. A drawing pinned to a bar's
        // high but floating between two bars horizontally is pinned to nothing.
        return bestDistance === threshold && this.#magnetStrength === 'weak'
            ? anchor
            : { time: bar.time, price: best };
    }

    /**
     * Apply one change to many drawings as a single undoable step.
     *
     * Hiding twelve annotations and then undoing eleven times is not an undo.
     */
    #bulk(label: string, patch: (drawing: Drawing) => DrawingPatch | null): void {
        const store = this.#drawingStore;
        const changes = this.#here()
            .map((drawing) => ({ id: drawing.id, before: drawing, patch: patch(drawing) }))
            .filter(
                (change): change is { id: string; before: Drawing; patch: DrawingPatch } =>
                    change.patch !== null,
            );

        if (changes.length === 0) return;

        this.#commands.execute({
            label,
            do: () => {
                for (const change of changes) store.update(change.id, change.patch);
            },
            undo: () => {
                for (const change of changes) {
                    store.update(change.id, {
                        locked: change.before.locked,
                        visible: change.before.visible,
                    });
                }
            },
        });
    }

    /** The main pane's projection between data coordinates and pixels. */
    #projection(): DrawingProjection {
        return createProjection({
            store: this.#store,
            timeScale: this.#timeScale,
            priceScale: this.#mainScale(),
            rect: this.#layout.paneRect(MAIN_PANE),
        });
    }

    /**
     * The pane whose top edge is within grabbing distance of this y.
     *
     * The main pane is never returned: its top edge is the top of the chart, and
     * there is nothing above it to give height to.
     */
    #dividerAt(y: number, pointer: PointerKind = 'mouse'): string | null {
        const reach = pointer === 'touch' ? TOUCH_DIVIDER_GRAB : DIVIDER_GRAB;
        for (const pane of this.#panes.slice(1)) {
            const rect = this.#layout.paneRect(pane.id);
            if (Math.abs(y - rect.y) <= reach) return pane.id;
        }
        return null;
    }

    /** Whether the last press was a finger's: it sizes every target on the chart. */
    #touching(): boolean {
        return this.#pointer.pointerType() === 'touch';
    }

    #hitTolerance(): HitTolerance {
        return this.#touching() ? TOUCH_TOLERANCE : MOUSE_TOLERANCE;
    }

    /**
     * Select what is under the point and tell the host to show its menu: a
     * right-click, or a finger held on a drawing.
     */
    #openContextMenu(point: { x: number; y: number }): void {
        // Không tương tác thì là menu của biểu đồ trơn: không chọn, không báo hình nào.
        const drawingId = this.#drawingsInteractive ? this.#drawingAt(point) : null;
        // Select first: a menu that acts on something other than what was
        // right-clicked is worse than no menu. Một lựa chọn đã có hình ấy thì giữ nguyên, để menu
        // nhóm được các hình đang chọn.
        const kept = drawingId !== null && this.#drawingStore.selectedIds().includes(drawingId);
        if (this.#drawingsInteractive && !kept) this.#drawingStore.select(drawingId);
        const region = this.#regionAt(point);
        for (const listener of this.#contextMenuListeners) {
            listener({ x: point.x, y: point.y, drawingId, region });
        }
    }

    /**
     * Move one divider, in pixels.
     *
     * Dragging the top edge of a pane down makes it shorter and the one above it
     * taller. Both ends are floored at a height a reader can still see something
     * in, so a divider dragged to the edge stops rather than erasing a pane.
     */
    #moveDivider(paneId: string, deltaY: number): void {
        const index = this.#panes.findIndex((pane) => pane.id === paneId);
        if (index <= 0) return;

        const pane = this.#panes[index]!;
        const available = this.#layout.paneRect(MAIN_PANE).height + this.#totalOtherHeight();
        if (available <= 0) return;
        // A split floored on a short chart, taken as drawn: the drag starts
        // from what the reader sees, not from the bare ratios.
        if (this.#layout.floored()) {
            for (const other of this.#panes.slice(1)) {
                other.heightRatio = this.#layout.paneRect(other.id).height / available;
            }
        }

        const current = this.#layout.paneRect(paneId).height;
        const wanted = current - deltaY;

        // The main pane is whatever is left, so its floor is expressed as a
        // ceiling on everything else.
        const othersHeight = this.#totalOtherHeight() - current;
        const maxHeight = available - othersHeight - MIN_PANE_HEIGHT;
        const height = Math.min(
            Math.max(wanted, MIN_PANE_HEIGHT),
            Math.max(MIN_PANE_HEIGHT, maxHeight),
        );

        pane.heightRatio = height / available;
        this.#applyPanes();
        this.resize(this.#width, this.#height);
    }

    #totalOtherHeight(): number {
        return this.#panes
            .slice(1)
            .reduce((sum, pane) => sum + this.#layout.paneRect(pane.id).height, 0);
    }

    #resetPanes(): void {
        for (const pane of this.#panes) pane.heightRatio = pane.defaultHeightRatio;
        this.#applyPanes();
        this.resize(this.#width, this.#height);
    }

    #drawingBounds(id: string): Rect | null {
        const drawing = this.#drawingStore.get(id);
        if (drawing === undefined || drawing.anchors.length === 0) return null;

        const projection = this.#projection();
        const pane = this.#layout.paneRect(MAIN_PANE);

        let left = Number.POSITIVE_INFINITY;
        let right = Number.NEGATIVE_INFINITY;
        let top = Number.POSITIVE_INFINITY;
        let bottom = Number.NEGATIVE_INFINITY;

        for (const anchor of drawing.anchors) {
            const x = projection.timeToX(anchor.time);
            const y = projection.priceToY(anchor.price);
            if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
        }

        if (!Number.isFinite(left) || !Number.isFinite(top)) return null;

        // A circle reaches its radius round its centre, past its edge anchor.
        if (drawing.kind === 'circle') {
            const [centre, edge] = drawing.anchors.map((anchor) => ({
                x: projection.timeToX(anchor.time),
                y: projection.priceToY(anchor.price),
            }));
            const radius = circleRadius([centre!, edge!]);
            left = centre!.x - radius;
            right = centre!.x + radius;
            top = centre!.y - radius;
            bottom = centre!.y + radius;
        }

        // A note's text stands on a stem above its one anchor. A box of the
        // anchor alone would let anything floated above the selection — the
        // selection toolbar — sit on the very text the reader just typed.
        if (STANDS_ABOVE_ANCHOR.has(drawing.kind)) top -= ANNOTATION_HEIGHT;
        // And a note's words, so whatever is placed beside the box (the
        // properties panel, K-89) is placed beside the text too.
        const first = drawing.anchors[drawing.kind === 'callout' ? 1 : 0]!;
        const words = textExtent(
            drawing,
            { x: projection.timeToX(first.time), y: projection.priceToY(first.price) },
            this.#measureText,
        );
        if (words !== null) {
            left = Math.min(left, words[0].x);
            right = Math.max(right, words[1].x);
            top = Math.min(top, words[0].y);
            bottom = Math.max(bottom, words[1].y);
        }

        // Clipped to the pane so that something positioned from this box stays
        // reachable when the drawing has been panned half off the screen.
        const clippedLeft = Math.max(pane.x, Math.min(left, pane.x + pane.width));
        const clippedRight = Math.max(pane.x, Math.min(right, pane.x + pane.width));
        const clippedTop = Math.max(pane.y, Math.min(top, pane.y + pane.height));
        const clippedBottom = Math.max(pane.y, Math.min(bottom, pane.y + pane.height));

        return {
            x: clippedLeft,
            y: clippedTop,
            width: clippedRight - clippedLeft,
            height: clippedBottom - clippedTop,
        };
    }

    /** Which gutter or pane a point is in, in the layout’s own terms. */
    #regionAt(point: { x: number; y: number }): ContextMenuEvent['region'] {
        const main = this.#layout.paneRect(MAIN_PANE);
        const side = this.#layout.priceAxisPlacement();
        if (side !== 'left' && point.x >= main.x + main.width) return 'priceAxis';
        if (side !== 'right' && point.x < main.x) return 'priceAxis';
        if (point.y >= this.#layout.timeAxisRect().y) return 'timeAxis';
        return 'plot';
    }

    #drawingAt(point: { x: number; y: number }, tolerance?: HitTolerance): string | null {
        const hit = hitTest(
            point,
            this.#here().filter((drawing) => drawing.visible),
            this.#projection(),
            this.#layout.paneRect(MAIN_PANE),
            tolerance ?? this.#hitTolerance(),
            this.#measureText,
        );
        return hit?.drawingId ?? null;
    }

    #makePane(id: string, heightRatio: number, kind: PaneKind): PaneEntry {
        const priceScale = new PriceScale();
        priceScale.onChange(() => this.#onScaleChange());
        return { id, heightRatio, defaultHeightRatio: heightRatio, kind, priceScale };
    }

    #mainScale(): PriceScale {
        return this.#panes[0]!.priceScale;
    }

    #paneById(id: string): PaneEntry | undefined {
        return this.#panes.find((pane) => pane.id === id);
    }

    /** No pane sized by the reader: each at the height it was made with. */
    #defaultSplit(): boolean {
        return this.#panes.slice(1).every((pane) => pane.heightRatio === pane.defaultHeightRatio);
    }

    /** The main pane yields height to the others, down to a floor. */
    #applyPanes(): void {
        const others = this.#panes.slice(1).reduce((sum, pane) => sum + pane.heightRatio, 0);
        this.#panes[0]!.heightRatio = Math.max(MIN_MAIN_RATIO, 1 - others);
        this.#layout.setMainFloor(this.#defaultSplit());
        this.#layout.setPanes(
            this.#panes.map((pane) => ({ id: pane.id, heightRatio: pane.heightRatio })),
        );
    }

    /**
     * A scale moved. While rendering that is autoscaling reacting to the window
     * about to be drawn — it runs before any drawing, so this frame already
     * reflects it and asking for another would burn one frame per data change.
     */
    #onScaleChange(): void {
        if (this.#rendering) return;
        void this.#history?.maybeLoadOlder();
        this.#invalidateContent();
    }

    #emitDataChange(): void {
        for (const listener of this.#dataListeners) listener();
    }

    #invalidateContent(): void {
        this.#layers.markDirty('grid');
        this.#layers.markDirty('series');
        this.#layers.markDirty('drawings');
        // A pinned crosshair is anchored to a bar, like a drawing.
        if (this.#pointer.pinnedCrosshair() !== null) this.#layers.markDirty('overlay');
        this.#scheduleRender();
    }

    /** Only the drawings layer: a preview or a selection changed, nothing else. */
    #invalidateDrawings(): void {
        this.#layers.markDirty('drawings');
        this.#scheduleRender();
    }

    #scheduleRender(): void {
        if (this.#destroyed) return;
        this.#scheduler.request(() => this.#render());
    }

    #render(): void {
        if (this.#destroyed) return;
        if (!this.#layout.isRenderable()) {
            this.#layers.clearDirty();
            return;
        }

        const dirty = new Set(this.#layers.dirtyLayers());
        // Cleared before drawing: anything marked dirty during this frame must
        // survive into the next one rather than being wiped by this one.
        this.#layers.clearDirty();

        this.#rendering = true;
        try {
            this.#applyAutoScale();
            // Before anything is drawn, so every layer this frame agrees on where
            // the plot ends. A gutter that grew changes every x on every layer.
            if (dirty.has('grid') && this.#fitPriceAxis()) {
                // A narrower plot shows fewer bars, which can move every scale.
                this.#applyAutoScale();
                for (const layer of LAYER_ORDER) dirty.add(layer);
            }
            // Placed once for the frame: the grid hides the tick labels they
            // cover, and the series layer draws them.
            if (dirty.has('grid') || dirty.has('series'))
                this.#axisLabels = this.#layoutAxisLabels();
            if (dirty.has('grid')) this.#renderGrid();
            if (dirty.has('series')) this.#renderSeries();
            if (dirty.has('drawings')) this.#renderDrawings();
            if (dirty.has('overlay')) this.#renderOverlay();
        } finally {
            this.#rendering = false;
        }
    }

    /** Index range currently on screen, clamped to the data. */
    #visibleIndices(): { from: number; to: number } {
        const visible = this.#timeScale.visibleLogicalRange();
        return {
            from: Math.max(0, Math.floor(visible.from)),
            to: Math.min(this.#store.length, Math.ceil(visible.to) + 1),
        };
    }

    /** Lowest and highest value across every line drawn into one pane. */
    #lineRange(paneId: string, from: number, to: number): PriceRange | null {
        let range: PriceRange | null = null;
        for (const line of this.#lines) {
            if (line.paneId !== paneId || !this.#readsPane(line)) continue;
            range = mergeRange(range, pointsRange(line.points, from, to));
        }
        return range;
    }

    #applyAutoScale(): void {
        const { from, to } = this.#visibleIndices();

        const maxVolume = this.#store.maxVolume(from, to);
        const volumeRange = maxVolume === null ? null : { min: 0, max: maxVolume };
        for (const layer of this.#volumeLayers) {
            if (layer.scale === null) continue;
            // Overlay scales follow their host's height even when it was dragged since the last resize.
            layer.scale.setHeight(this.#layout.paneRect(layer.paneId).height);
            layer.scale.autoScaleTo(volumeRange);
        }

        // A scale of a group's own covers that group alone: its lines, and the
        // bars where a price layer is one of them.
        const ownRanges = new Map<string, PriceRange | null>();
        for (const entry of [...this.#lines, ...this.#priceLayers]) {
            if (entry.ownScale === null) continue;
            const key = ownScaleKey(entry.paneId, entry.ownScale.group);
            let range = ownRanges.get(key) ?? null;
            if ('points' in entry) {
                range = mergeRange(range, pointsRange(entry.points, from, to));
                if (entry.bound !== null)
                    range = mergeRange(range, pointsRange(entry.bound, from, to));
            } else {
                range = mergeRange(range, this.#store.priceRange(from, to));
            }
            ownRanges.set(key, range);
        }
        for (const [key, range] of ownRanges) {
            const scale = this.#ownScales.get(key);
            if (scale === undefined) continue;
            scale.setHeight(this.#layout.paneRect(key.slice(0, key.indexOf('\u0000'))).height);
            scale.autoScaleTo(range);
        }

        for (const pane of this.#panes) {
            if (!pane.priceScale.isAutoScaled()) continue;

            // A pane's axis covers everything it holds. An overlay volume layer is
            // not part of that: it has a scale of its own and must not move its host's.
            // An overlay indicator can run outside the bars it sits on — a long
            // moving average through a sharp move does exactly that — so the price
            // pane scales to the union rather than clipping the overlay away.
            // A pane holding a price layer needs the bars in view for the same reason.
            const showsBars =
                pane.kind === 'price' ||
                this.#priceLayers.some(
                    (layer) => layer.paneId === pane.id && this.#readsPane(layer),
                );
            const baseVolume = this.#hasBaseVolume(pane.id);
            const bars = showsBars ? this.#store.priceRange(from, to) : null;
            pane.priceScale.autoScaleTo(
                mergeRange(
                    mergeRange(baseVolume ? volumeRange : null, bars),
                    this.#lineRange(pane.id, from, to),
                ),
            );
            // What a percentage or indexed axis measures from: the close of the
            // first bar in view. It follows the viewport, because "how far has it
            // moved" is always about the stretch the reader is looking at.
            if (showsBars || !baseVolume) {
                pane.priceScale.setBaseline(
                    this.#store.at(Math.max(0, Math.ceil(from)))?.close ?? null,
                );
            }
        }
    }

    /** Closing prices for the visible window, for the line and area series types. */
    #closePoints(): LinePoint[] {
        const { from, to } = this.#visibleIndices();
        const points: LinePoint[] = [];
        // A little overscan so the line reaches the edges rather than stopping short.
        for (let i = Math.max(0, from - 2); i < Math.min(this.#store.length, to + 2); i += 1) {
            points.push({ index: i, value: this.#store.at(i)?.close ?? null });
        }
        return points;
    }

    #renderGrid(): void {
        const ctx = this.#layers.context('grid');
        ctx.clearRect(0, 0, this.#width, this.#height);

        const timeAxis = this.#layout.timeAxisRect();
        const ticks = timeTicks(
            this.#store,
            this.#timeScale,
            timeAxis,
            this.#locale,
            this.#timeZone,
        );

        for (const pane of this.#panes) {
            const rect = this.#layout.paneRect(pane.id);
            if (rect.height <= 0) continue;

            const axisRect = this.#layout.priceAxisRect(pane.id);
            // A tick label under a boxed label is hidden rather than left to show
            // through it half-covered (K-40).
            const boxes = this.#axisLabels.filter((label) => label.paneId === pane.id);
            const uncovered = (ticks: readonly PriceTick[]): PriceTick[] =>
                ticks.filter((tick) =>
                    boxes.every(
                        (box) =>
                            tick.y + TICK_HALF_HEIGHT <= box.top ||
                            tick.y - TICK_HALF_HEIGHT >= box.top + box.height,
                    ),
                );
            let values = this.#paneTicks(pane, axisRect);
            let shown = uncovered(values);
            // Boxes that hid a short pane's labels below the floor: a finer step,
            // so the axis still reads with them in the way (K-41).
            if (shown.length < MIN_PRICE_TICKS && shown.length < values.length) {
                const denser = this.#paneTicks(
                    pane,
                    axisRect,
                    MIN_PRICE_TICKS + values.length - shown.length,
                );
                const denserShown = uncovered(denser);
                if (denserShown.length > shown.length) {
                    values = denser;
                    shown = denserShown;
                }
            }
            // The floor of three asks for more than a pane a few labels tall can
            // print: whatever would sit on the label before it is left off, and
            // so is one its pane's edge would cut in half (WP-17).
            const top = rect.y + TICK_HALF_HEIGHT;
            const bottom = rect.y + rect.height - TICK_HALF_HEIGHT;
            shown = shown.reduce<PriceTick[]>((kept, tick) => {
                if (tick.y < top || tick.y > bottom) return kept;
                const before = kept.at(-1);
                if (before === undefined || Math.abs(tick.y - before.y) >= 2 * TICK_HALF_HEIGHT) {
                    kept.push(tick);
                }
                return kept;
            }, []);
            this.#drawnTicks.set(pane.id, shown);

            drawGrid(ctx, {
                rect,
                // Vertical lines belong to the main pane only; repeating them per pane
                // would double-draw the same columns under the separators.
                timeTicks: this.#gridVisible.vertical && pane.id === MAIN_PANE ? ticks : [],
                priceTicks: this.#gridVisible.horizontal ? values : [],
                style: this.#gridStyle,
            });
            // A group on a left scale is labelled in the left gutter, which the
            // layout opens for it (shortcut: with the reader's axis already on the
            // left there is no free gutter, so it goes unlabelled; a mirrored
            // right-hand gutter would be the upgrade).
            const leftRect = this.#layout.leftPriceAxisRect(pane.id);
            const left = this.#leftScaleEntries().find((entry) => entry.paneId === pane.id);
            const leftFree =
                left !== undefined &&
                leftRect !== null &&
                this.#layout.priceAxisPlacement() !== 'left';
            // A pane whose only scale is that left one has nothing else to label:
            // its axis moves to the left, as the reader asked, instead of showing
            // the same numbers on both edges. Boxed labels stay on the right.
            if (leftFree && this.#readsPane(left)) {
                drawPriceAxis(ctx, shown, leftRect, this.#axisStyle);
                continue;
            }
            drawPriceAxis(ctx, shown, axisRect, this.#axisStyle);
            if (leftFree) {
                const scale = this.#scaleOf(left, pane);
                drawPriceAxis(
                    ctx,
                    priceTicks(scale, leftRect, this.#locale, this.#pricePrecision, false, {
                        minSpacing: PANE_PRICE_LABEL_SPACING,
                        minTicks: MIN_PRICE_TICKS,
                    }),
                    leftRect,
                    this.#axisStyle,
                );
            }
        }

        drawTimeAxis(ctx, ticks, timeAxis, this.#axisStyle);
        this.#drawPaneSeparators(ctx);
    }

    /**
     * A pane's axis ticks: volume in "100M" form, everything else at the
     * chart's precision. Panes under the prices are short, so their labels may
     * sit closer (K-41).
     */
    #paneTicks(
        pane: PaneEntry,
        axisRect: Rect,
        minTicks = MIN_PRICE_TICKS,
    ): ReturnType<typeof priceTicks> {
        const options =
            pane.id === MAIN_PANE
                ? { minTicks }
                : { minSpacing: PANE_PRICE_LABEL_SPACING, minTicks };
        return this.#hasBaseVolume(pane.id)
            ? priceTicks(pane.priceScale, axisRect, this.#locale, null, true, options)
            : priceTicks(
                  pane.priceScale,
                  axisRect,
                  this.#locale,
                  this.#pricePrecision,
                  false,
                  options,
              );
    }

    /**
     * Every boxed label on the price axes this frame, stacked so none covers
     * another: last price over previous close over levels over values (K-40).
     */
    #layoutAxisLabels(): AxisLabelEntry[] {
        const style = this.#styles.axisLabel;
        const wanted: (Omit<AxisLabelEntry, 'top' | 'height'> & { priority: number })[] = [];
        const inside = (y: number, rect: Rect): boolean =>
            rect.height > 0 && y >= rect.y && y <= rect.y + rect.height;

        const main = this.#layout.paneRect(MAIN_PANE);
        const mainScale = this.#mainScale();
        this.#drawnLastPriceLabel = null;

        const last = this.#lastPriceBar();
        if (this.#lastPriceLine && last !== undefined) {
            const y = main.y + mainScale.priceToY(last.close);
            if (inside(y, main)) {
                const text = this.#axisText(mainScale, last.close, true);
                this.#drawnLastPriceLabel = text;
                const countdown = this.#countdownVisible ? this.#countdown : null;
                wanted.push({
                    kind: 'lastPrice',
                    paneId: MAIN_PANE,
                    text,
                    y,
                    background:
                        last.close >= last.open
                            ? this.#styles.candle.upColor
                            : this.#styles.candle.downColor,
                    ...(countdown === null ? {} : { subtext: countdown }),
                    priority: LABEL_PRIORITY.lastPrice,
                });
            }
        }

        if (this.#previousCloseLine && this.#previousClose !== null) {
            const y = main.y + mainScale.priceToY(this.#previousClose);
            // Off-screen means no box either: a box pinned to the gutter's edge
            // names a level that is not in view.
            if (inside(y, main)) {
                wanted.push({
                    kind: 'previousClose',
                    paneId: MAIN_PANE,
                    text: this.#axisText(mainScale, this.#previousClose, true),
                    y,
                    background: this.#styles.previousClose,
                    priority: LABEL_PRIORITY.previousClose,
                });
            }
        }

        for (const { options } of this.#priceLines) {
            const y = main.y + mainScale.priceToY(options.price);
            if (!inside(y, main)) continue;
            wanted.push({
                kind: 'priceLine',
                paneId: MAIN_PANE,
                text: this.#axisText(mainScale, options.price, true),
                y,
                background: this.#ink(options.color),
                priority: LABEL_PRIORITY.priceLine,
            });
        }

        for (const line of this.#lines) {
            // A line on a scale of its own is not read off its pane's axis.
            if (line.bound !== null || line.axisLabel === 'none' || !this.#readsPane(line))
                continue;
            if (line.axisLabel === 'value' && !this.#indicatorValues) continue;
            const pane = this.#paneById(line.paneId);
            if (pane === undefined) continue;
            const value = lastValue(line.points);
            if (value === null) continue;
            const rect = this.#layout.paneRect(pane.id);
            const y = rect.y + pane.priceScale.priceToY(value);
            if (!inside(y, rect)) continue;
            wanted.push({
                kind: line.axisLabel,
                paneId: pane.id,
                text: this.#hasBaseVolume(pane.id)
                    ? numberFormat(this.#locale, {
                          notation: 'compact',
                          maximumFractionDigits: 2,
                      }).format(value)
                    : this.#axisText(pane.priceScale, value, false),
                y,
                background: this.#ink(line.style.color),
                priority: LABEL_PRIORITY[line.axisLabel],
            });
        }

        const placed: AxisLabelEntry[] = [];
        for (const pane of this.#panes) {
            const mine = wanted.filter((label) => label.paneId === pane.id);
            if (mine.length === 0) continue;
            const axis = this.#layout.priceAxisRect(pane.id);
            const requests: LabelRequest[] = mine.map((label, index) => {
                const height = priceLabelHeight(style, label.subtext !== undefined);
                return {
                    id: String(index),
                    top: naturalLabelTop(label.y, height, style, axis),
                    height,
                    priority: label.priority,
                };
            });
            let spots = stackLabels(requests, axis.y, axis.y + axis.height);
            // A pane's levels all or none: RSI's 70 left alone beside a line at 54
            // reads as its value. Without them its ticks read the axis (WP-17).
            const isLevel = (id: string): boolean => mine[Number(id)]!.kind === 'level';
            const levels = requests.filter((request) => isLevel(request.id)).length;
            if (spots.filter((spot) => isLevel(spot.id)).length < levels) {
                const rest = requests.filter((request) => !isLevel(request.id));
                spots = stackLabels(rest, axis.y, axis.y + axis.height);
            }
            for (const spot of spots) {
                const { kind, paneId, text, y, background, subtext } = mine[Number(spot.id)]!;
                placed.push({
                    kind,
                    paneId,
                    text,
                    y,
                    background,
                    ...(subtext === undefined ? {} : { subtext }),
                    top: spot.top,
                    height: spot.height,
                });
            }
        }
        return placed;
    }

    /**
     * A price as an axis label prints it, in the scale's mode: per cent or
     * index points on a relabelled axis, so the crosshair and the last price
     * read the same numbers as the ticks beside them (K-39).
     */
    #axisText(scale: PriceScale, price: number, fromData: boolean): string {
        const mode = scale.mode();
        if (mode === 'percentage' || mode === 'indexed') {
            const shown = scale.labelFor(price);
            if (shown !== null) {
                const text = numberFormat(this.#locale, {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                }).format(Math.abs(shown) < 0.005 ? 0 : shown);
                return mode === 'percentage' ? `${text}%` : text;
            }
        }
        return fromData ? this.#formatPrice(price) : this.#formatLevel(price);
    }

    /** The magnet crosshair's price: the bar's nearest open, high, low or close, in the price pane. */
    #magnetPrice(paneId: string, index: number, price: number): number | null {
        if (!this.#crosshairMagnet || paneId !== MAIN_PANE) return null;
        const bar = this.#store.at(index);
        if (bar === undefined) return null;
        let best = bar.open;
        for (const candidate of [bar.high, bar.low, bar.close]) {
            if (Math.abs(candidate - price) < Math.abs(best - price)) best = candidate;
        }
        return best;
    }

    /**
     * One hairline between stacked panes, across plot and gutter alike.
     *
     * Drawn rather than left as a gap: a one-pixel gap shows whatever the host
     * page put behind the canvas, which is the wrong colour in one theme or the
     * other.
     */
    #drawPaneSeparators(ctx: CanvasRenderingContext2D): void {
        if (this.#panes.length < 2) return;
        ctx.save();
        ctx.strokeStyle = this.#axisStyle.lineColor;
        ctx.lineWidth = 1;
        // On a touch screen each divider also gets a grip: a one-pixel line is
        // not something a finger looks for, let alone finds.
        const grip = this.#coarseScreen || this.#touching();
        const plot = this.#layout.paneRect(MAIN_PANE);
        ctx.fillStyle = this.#axisStyle.textColor;
        for (const pane of this.#panes.slice(1)) {
            const rect = this.#layout.paneRect(pane.id);
            const y = Math.round(rect.y) - 0.5;
            ctx.beginPath();
            ctx.moveTo(0, y);
            ctx.lineTo(this.#width, y);
            ctx.stroke();
            if (grip) {
                const left = Math.round(plot.x + (plot.width - DIVIDER_GRIP_WIDTH) / 2);
                const top = Math.round(y - DIVIDER_GRIP_HEIGHT / 2);
                ctx.fillRect(left, top, DIVIDER_GRIP_WIDTH, DIVIDER_GRIP_HEIGHT);
            }
        }
        ctx.restore();
    }

    /**
     * Size the price gutter to its widest label. True when it changed.
     *
     * A fixed gutter cut "100,000,000" to "100,000,00" and a four-digit index
     * with two decimals ran into the edge. The last price is measured too: it
     * is the label a reader is looking at.
     */
    #fitPriceAxis(): boolean {
        const ctx = this.#layers.context('grid');
        ctx.save();
        ctx.font = this.#axisStyle.font;

        let widest = 0;
        for (const pane of this.#panes) {
            const rect = this.#layout.priceAxisRect(pane.id);
            if (rect.height <= 0) continue;
            for (const tick of this.#paneTicks(pane, rect)) {
                widest = Math.max(widest, ctx.measureText(tick.label).width);
            }
        }
        const last = this.#lastPriceBar();
        if (last !== undefined && this.#lastPriceLine) {
            ctx.font = this.#styles.axisLabel.font;
            widest = Math.max(widest, ctx.measureText(this.#formatPrice(last.close)).width);
        }
        ctx.restore();

        const wanted =
            widest +
            Math.max(
                this.#axisStyle.tickLength + this.#axisStyle.labelPadding,
                this.#styles.axisLabel.paddingX,
            ) +
            PRICE_AXIS_TRAILING_GAP;

        const before = this.#layout.priceAxisWidth();
        this.#layout.setPriceAxisWidth(wanted);
        if (this.#layout.priceAxisWidth() === before) return false;

        this.#timeScale.setWidth(this.#layout.paneRect(MAIN_PANE).width);
        return true;
    }

    /**
     * Label the extremes of what is on screen.
     *
     * At the bar rather than on the axis: the question is "when" as much as
     * "how much", and an axis label answers only half of it.
     */
    #drawRangeLabels(ctx: CanvasRenderingContext2D, rect: Rect, scale: PriceScale): void {
        const range = this.#timeScale.visibleLogicalRange();
        const first = Math.max(0, Math.floor(range.from));
        const last = Math.min(this.#store.length - 1, Math.ceil(range.to));
        if (last < first) return;

        let highIndex = -1;
        let lowIndex = -1;
        for (let index = first; index <= last; index += 1) {
            const bar = this.#store.at(index);
            if (bar === undefined) continue;
            if (highIndex === -1 || bar.high > this.#store.at(highIndex)!.high) highIndex = index;
            if (lowIndex === -1 || bar.low < this.#store.at(lowIndex)!.low) lowIndex = index;
        }
        if (highIndex === -1 || lowIndex === -1) return;

        const high = this.#store.at(highIndex)!;
        const low = this.#store.at(lowIndex)!;

        drawRangeLabels(ctx, rect, {
            high: {
                x: rect.x + this.#timeScale.indexToX(highIndex),
                y: rect.y + scale.priceToY(high.high),
                label: this.#formatPrice(high.high),
            },
            low: {
                x: rect.x + this.#timeScale.indexToX(lowIndex),
                y: rect.y + scale.priceToY(low.low),
                label: this.#formatPrice(low.low),
            },
            color: this.#axisStyle.textColor,
        });
    }

    /**
     * Runs of visible bars that share a tint.
     *
     * Runs rather than one fill per bar: a five-minute chart holds hundreds of
     * bars in a session, and a fill each would be hundreds of draw calls a
     * frame to paint four stripes.
     */
    /**
     * Events placed on the time axis.
     *
     * Matched to the bar that covers each event rather than to an exact
     * timestamp: a dividend is announced for a day, and the chart may be on
     * any timeframe. An event with no bar is left out.
     */
    #eventMarkers(): EventMarker[] {
        const markers: EventMarker[] = [];

        const first = this.#store.at(0);
        const last = this.#store.at(this.#store.length - 1);
        if (first === undefined || last === undefined) return markers;

        for (const event of this.#events) {
            // Outside the loaded history is not a thing to draw at the edge; it
            // is a thing that is not on screen.
            if (event.time < first.time || event.time > last.time) continue;

            const index = Math.min(this.#store.indexOfTime(event.time), this.#store.length - 1);
            markers.push({
                x: this.#timeScale.indexToX(index),
                label: event.label,
                color: event.color,
            });
        }

        return markers;
    }

    #sessionBands(shade: (time: number) => string | null): ShadedBand[] {
        const range = this.#timeScale.visibleLogicalRange();
        const first = Math.max(0, Math.floor(range.from));
        const last = Math.min(this.#store.length - 1, Math.ceil(range.to));

        const bands: ShadedBand[] = [];
        let runColor: string | null = null;
        let runStart = first;

        for (let index = first; index <= last; index += 1) {
            const bar = this.#store.at(index);
            const colour = bar === undefined ? null : shade(bar.time);

            if (colour === runColor) continue;
            if (runColor !== null) {
                bands.push({
                    from: this.#timeScale.indexToX(runStart),
                    to: this.#timeScale.indexToX(index),
                    color: runColor,
                });
            }
            runColor = colour;
            runStart = index;
        }

        if (runColor !== null) {
            bands.push({
                from: this.#timeScale.indexToX(runStart),
                to: this.#timeScale.indexToX(last + 1),
                color: runColor,
            });
        }

        return bands;
    }

    formatPrice(price: number): string {
        return this.#formatPrice(price);
    }

    setExactPrices(exact: boolean): void {
        if (this.#exactPrices === exact) return;
        this.#exactPrices = exact;
        this.#invalidateContent();
    }

    exactPrices(): boolean {
        return this.#exactPrices;
    }

    setRealPrice(bar: { readonly open: number; readonly close: number } | null): void {
        const before = this.#realPrice;
        if (before?.open === bar?.open && before?.close === bar?.close) return;
        this.#realPrice = bar === null ? null : { open: bar.open, close: bar.close };
        this.#invalidateContent();
    }

    setSourceBars(bars: readonly Bar[] | null): void {
        if (this.#sourceBars === bars) return;
        this.#sourceBars = bars;
        this.#invalidateContent();
    }

    /**
     * The bars drawings read prices from, and which of them a time falls on:
     * the real bars under a derived series, else the series itself. Past the
     * last real bar is past them all (length), so a target there is pending.
     */
    #priced(): { readonly bars: BarSource; readonly indexOf: (time: EpochMs) => number } {
        const real = this.#sourceBars;
        if (real === null) {
            const projection = this.#projection();
            return {
                bars: this.#store,
                indexOf: (time) => Math.round(projection.timeToIndex(time)),
            };
        }
        return {
            bars: real,
            indexOf: (time) => {
                if (real.length === 0 || time > real[real.length - 1]!.time) return real.length;
                let low = 0;
                let high = real.length;
                while (low < high) {
                    const mid = (low + high) >>> 1;
                    if (real[mid]!.time <= time) low = mid + 1;
                    else high = mid;
                }
                return low - 1;
            },
        };
    }

    /** What the last-price line and label show: the real last trade, else the newest bar. */
    #lastPriceBar(): { readonly open: number; readonly close: number } | undefined {
        if (this.#store.length === 0) return undefined;
        return this.#realPrice ?? this.#store.at(this.#store.length - 1);
    }

    lastPriceLabel(): string | null {
        return this.#drawnLastPriceLabel;
    }

    crosshairLabel(): string | null {
        return this.#drawnCrosshairLabel;
    }

    /** A caller's colour as it is drawn on the background now showing. */
    readonly #ink = (color: string, least?: number): string =>
        inkOn(color, this.#styles.background, least);

    /** One formatter for every price from the data the chart prints itself. */
    #formatPrice(price: number): string {
        if (!this.#exactPrices) return this.#formatLevel(price);
        return this.#formatLevel(price, priceDecimals(price, this.#pricePrecision ?? 2));
    }

    /** A level the chart made up, like the crosshair's: the precision as it is. */
    #formatLevel(price: number, decimals = this.#pricePrecision ?? 2): string {
        return numberFormat(this.#locale, {
            minimumFractionDigits: decimals,
            maximumFractionDigits: decimals,
        }).format(price);
    }

    /** The chart's own bars in one rectangle, in the renderer for `type`. */
    #drawPriceBars(
        ctx: CanvasRenderingContext2D,
        rect: Rect,
        priceScale: PriceScale,
        type: ChartSeriesType,
        candleStyle: CandleStyle,
        lineStyle: LineStyle,
    ): void {
        const shared = {
            store: this.#store,
            timeScale: this.#timeScale,
            priceScale,
            rect,
            style: candleStyle,
        };

        if (type === 'candlestick') {
            drawCandlesticks(ctx, shared);
        } else if (type === 'bar') {
            drawOhlcBars(ctx, shared);
        } else {
            const lineArgs = {
                points: this.#closePoints(),
                timeScale: this.#timeScale,
                priceScale,
                rect,
                style: lineStyle,
                dpr: this.#layout.devicePixelRatio(),
            };
            if (type === 'area') drawArea(ctx, lineArgs);
            else drawLine(ctx, lineArgs);
        }
    }

    #drawVolumeLayers(ctx: CanvasRenderingContext2D, mode: 'base' | 'overlay'): void {
        for (const layer of this.#volumeLayers) {
            if (layer.mode !== mode) continue;
            const pane = this.#paneById(layer.paneId);
            if (pane === undefined) continue;
            const rect = this.#layout.paneRect(pane.id);
            if (rect.height <= 0) continue;
            drawVolume(ctx, {
                store: this.#store,
                timeScale: this.#timeScale,
                priceScale: layer.scale ?? pane.priceScale,
                rect,
                style: inkStyle(layer.style, this.#ink),
            });
        }
    }

    #renderSeries(): void {
        const ctx = this.#layers.context('series');
        ctx.clearRect(0, 0, this.#width, this.#height);

        const main = this.#layout.paneRect(MAIN_PANE);
        const mainScale = this.#mainScale();

        // Each overlay on its own: one that throws (a bad setting, a host
        // callback) loses itself for the frame, never the candles drawn after it.
        const isolated = (draw: () => void): void => {
            ctx.save();
            try {
                draw();
            } catch {
                // Skipped this frame; the rest of the chart still draws.
            } finally {
                ctx.restore();
            }
        };

        // The lunch break and the auctions are always tinted; the day-start
        // lines are the reader's switch (K-49).
        if (this.#sessionShade !== null && main.height > 0) {
            const shade = this.#sessionShade;
            isolated(() => drawSessionBands(ctx, main, this.#sessionBands(shade)));
        }
        if (this.#sessionBreaks && main.height > 0) isolated(() => this.#drawSessionBreaks(ctx));

        // Under the bars, not over them: a watermark that dimmed the candles
        // would be a watermark a desk turns off on the first day.
        if (this.#watermark !== null && this.#watermarkVisible && main.height > 0) {
            const watermark = this.#watermark;
            isolated(() =>
                drawWatermark(ctx, main, { ...watermark, color: this.#axisStyle.textColor }),
            );
        }

        // Under the candles, on the floor of the pane: volume is context for the
        // bars, and a histogram painted over them would hide the wicks.
        isolated(() => this.#drawVolumeLayers(ctx, 'overlay'));
        isolated(() => this.#drawVolumeLayers(ctx, 'base'));

        if (this.#events.length > 0 && main.height > 0) {
            isolated(() => drawEventMarkers(ctx, main, this.#eventMarkers()));
        }

        if (this.#previousCloseLine && this.#previousClose !== null && main.height > 0) {
            const y = main.y + mainScale.priceToY(this.#previousClose);
            isolated(() => drawPreviousClose(ctx, main, { y, color: this.#styles.previousClose }));
        }

        if (main.height > 0) {
            for (const { options } of this.#priceLines) {
                isolated(() =>
                    drawPriceLine(ctx, main, {
                        y: main.y + mainScale.priceToY(options.price),
                        color: this.#ink(options.color),
                        ...(options.label === undefined ? {} : { label: options.label }),
                    }),
                );
            }
        }

        // Under the candles, like volume: context for the bars, not over them.
        if (this.#profileOptions !== null && main.height > 0) {
            isolated(() => this.#drawVisibleProfile(ctx, main, mainScale));
        }

        // Over the profile, which would otherwise tint them (review M-7).
        if (this.#rangeLabels && main.height > 0) {
            isolated(() => this.#drawRangeLabels(ctx, main, mainScale));
        }

        if (this.#hasCandles && main.height > 0) {
            this.#drawPriceBars(
                ctx,
                main,
                mainScale,
                this.#seriesType,
                inkStyle(this.#candleStyle, this.#ink),
                this.#styles.line,
            );
        }

        for (const layer of this.#priceLayers) {
            const pane = this.#paneById(layer.paneId);
            if (pane === undefined || this.#store.length === 0) continue;
            const rect = this.#layout.paneRect(pane.id);
            if (rect.height <= 0) continue;
            // One colour overrides every part of the style, so a recoloured layer
            // cannot show a theme colour through its wicks or fill.
            const color = layer.color === null ? null : this.#ink(layer.color);
            const candle: CandleStyle =
                color === null
                    ? this.#styles.candle
                    : {
                          ...this.#styles.candle,
                          upColor: color,
                          downColor: color,
                          wickUpColor: color,
                          wickDownColor: color,
                          borderUpColor: color,
                          borderDownColor: color,
                      };
            const line: LineStyle =
                color === null ? this.#styles.line : { ...this.#styles.line, color };
            this.#drawPriceBars(ctx, rect, this.#scaleOf(layer, pane), layer.type, candle, line);
        }

        for (const line of this.#lines) {
            isolated(() => this.#drawSeriesLine(ctx, line));
        }

        // Last, so it sits above the series it describes.
        this.#drawLastPriceLine(ctx);
        this.#drawAxisLabelsOnSeries(ctx);
    }

    /** One indicator line, band or histogram, and its markers. */
    #drawSeriesLine(ctx: CanvasRenderingContext2D, line: LineEntry): void {
        const pane = this.#paneById(line.paneId);
        if (pane === undefined) return;
        const rect = this.#layout.paneRect(pane.id);
        if (rect.height <= 0) return;

        const args = {
            points: line.points,
            timeScale: this.#timeScale,
            priceScale: this.#scaleOf(line, pane),
            rect,
            style: inkStyle(line.style, this.#ink),
            dpr: this.#layout.devicePixelRatio(),
            ink: this.#ink,
        };

        if (line.bound !== null) {
            drawBand(ctx, {
                ...args,
                lower: line.points,
                upper: line.bound,
                opacity: line.opacity,
            });
            return;
        }

        switch (line.shape) {
            case 'histogram':
                drawBars(ctx, args, { baseline: line.baseline, widthRatio: 0.6 });
                break;
            case 'columns':
                drawBars(ctx, args, { baseline: line.baseline, widthRatio: 0.85 });
                break;
            case 'dots':
                drawDots(ctx, args);
                break;
            case 'cross':
                drawCrosses(ctx, args);
                break;
            case 'stepLine':
                drawStepLine(ctx, args);
                break;
            case 'area':
                drawArea(ctx, args);
                break;
            default:
                drawLine(ctx, args);
        }

        // Over the series they mark, because a signal under its own line is a
        // signal a reader has to look for.
        if (line.markers.length > 0) {
            drawMarkers(
                ctx,
                rect,
                line.markers.flatMap((marker) => {
                    const x = rect.x + this.#timeScale.indexToX(marker.index);
                    const y =
                        marker.price === null
                            ? rect.y
                            : rect.y + this.#scaleOf(line, pane).priceToY(marker.price);
                    return [{ ...marker, color: this.#ink(marker.color), x, y }];
                }),
            );
        }
    }

    /** Every boxed axis label, where the layout for this frame put it. */
    #drawAxisLabelsOnSeries(ctx: CanvasRenderingContext2D): void {
        for (const label of this.#axisLabels) {
            drawPriceLabel(ctx, {
                y: label.y,
                top: label.top,
                text: label.text,
                rect: this.#layout.priceAxisRect(label.paneId),
                style: { ...this.#styles.axisLabel, background: label.background },
                ...(label.subtext === undefined ? {} : { subtext: label.subtext }),
            });
        }
    }

    /**
     * A dashed vertical where each trading day begins, on an intraday chart:
     * TradingView's session breaks. A daily bar is a whole day, so there is
     * nothing between two of them to mark.
     */
    #drawSessionBreaks(ctx: CanvasRenderingContext2D): void {
        if (!this.#intraday()) return;
        const plot = this.#plotRect();
        const range = this.#timeScale.visibleLogicalRange();
        const first = Math.max(1, Math.floor(range.from));
        const last = Math.min(this.#store.length - 1, Math.ceil(range.to));
        const day = new Intl.DateTimeFormat('en-CA', {
            timeZone: this.#timeZone,
            dateStyle: 'short',
        });

        ctx.save();
        ctx.strokeStyle = this.#axisStyle.textColor;
        ctx.globalAlpha = 0.35;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        let before = this.#store.at(first - 1);
        for (let index = first; index <= last; index += 1) {
            const bar = this.#store.at(index);
            if (bar === undefined || before === undefined) continue;
            if (day.format(bar.time) !== day.format(before.time)) {
                // Between the two bars, where the night falls.
                const x = Math.round(plot.x + this.#timeScale.indexToX(index - 0.5)) + 0.5;
                ctx.moveTo(x, plot.y);
                ctx.lineTo(x, plot.y + plot.height);
            }
            before = bar;
        }
        ctx.stroke();
        ctx.restore();
    }

    /** A note's words measured the way the drawings layer will draw them (review M-3). */
    readonly #measureText = (text: string, font: string): number => {
        const ctx = this.#layers.context('drawings');
        ctx.font = font;
        return ctx.measureText(text).width;
    };

    #renderDrawings(): void {
        const ctx = this.#layers.context('drawings');
        ctx.clearRect(0, 0, this.#width, this.#height);

        const preview = this.#tools.preview();
        // A drawing pinned to another symbol or timeframe is not on this chart.
        // Filtered here rather than hidden, because `visible` is the analyst's
        // own switch and overwriting it would lose their choice the moment they
        // changed timeframe.
        const committed = this.#here();

        // A note in a theme's own foreground (what a note is made with) is read
        // in this theme's: one written in light theme kept #131722, the dark
        // background itself (review I-1). A colour the analyst chose stays.
        const foreground = this.#axisStyle.textColor;
        // The in-progress shape is drawn from the same code as a committed one,
        // so what the user sees while dragging is what they will get.
        const drawings: Drawing[] = committed.map((drawing) => {
            const { style, kind } = drawing;
            const box = (style.backgroundOpacity ?? 1) >= 0.5 && style.background;
            const text = TEXT_KINDS.has(kind);
            const color = inkOn(
                text && THEME_FOREGROUNDS.has(style.color) ? foreground : style.color,
                // A note is read against its own box, when it has one.
                box || this.#styles.background,
                undefined,
                text ? 4.5 : undefined,
            );
            return color === style.color ? drawing : { ...drawing, style: { ...style, color } };
        });
        // A path's preview has as many points as were placed, plus the live one:
        // matching its floor exactly showed nothing after the first two (K-80).
        if (
            preview !== null &&
            (isVariableAnchorKind(preview.kind)
                ? preview.anchors.length >= anchorCountForPreview(preview.kind)
                : preview.anchors.length === anchorCountForPreview(preview.kind))
        ) {
            drawings.push({
                id: '__preview__',
                kind: preview.kind,
                anchors: preview.anchors,
                // A kind with a look of its own (a highlighter) is previewed in it.
                style: {
                    ...DEFAULT_DRAWING_STYLE,
                    color: this.#styles.line.color,
                    ...KIND_STYLES[preview.kind],
                },
                locked: true,
                visible: true,
            });
        }

        const priced = this.#priced();
        drawDrawings(ctx, {
            drawings,
            selectedId: this.#drawingStore.selectedId(),
            hoveredId: this.#drawingStore.hoveredId(),
            highlightedId: this.#drawingStore.highlightedId(),
            projection: this.#projection(),
            rect: this.#layout.paneRect(MAIN_PANE),
            locale: this.#locale,
            theme: this.#theme,
            ink: this.#ink,
            ...(this.#touching() ? { handleRadius: TOUCH_HANDLE_RADIUS } : {}),
            // Only copied out when something on the chart actually needs prices
            // it was not given directly: every other drawing is self-contained in
            // its own anchors.
            ...(drawings.some((drawing) => drawing.kind === 'regressionTrend')
                ? { bars: this.#store.slice(0, this.#store.length) }
                : {}),
            // A forecast is judged on the market's bars, the real ones under a derived series.
            series: priced.bars,
            seriesIndex: priced.indexOf,
            profileOf: (drawing) => this.#fixedProfile(drawing),
        });
        // A deleted profile drawing's rows go with it.
        for (const id of this.#profiles.keys()) {
            if (id !== VISIBLE_PROFILE && !drawings.some((drawing) => drawing.id === id)) {
                this.#profiles.delete(id);
            }
        }

        const placing = this.#touching() ? this.#tools.placement() : null;
        if (placing !== null) this.#drawPlacement(ctx, placing);
        this.#tellMeasure(preview);
    }

    /**
     * A finger covers the point it is placing. Full-length lines through the
     * anchor show where it is against the bars and the axes, and a bubble well
     * above the fingertip reads its price and time (K-83). No offset and no
     * loupe: the point stays under the finger that is moving it.
     */
    #drawPlacement(ctx: CanvasRenderingContext2D, placing: Placement): void {
        const pane = this.#layout.paneRect(MAIN_PANE);
        const { x, y } = placing;
        if (x < pane.x || x > pane.x + pane.width || y < pane.y || y > pane.y + pane.height) return;

        ctx.save();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = this.#ink(this.#crosshairStyle.color);
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(pane.x, y);
        ctx.lineTo(pane.x + pane.width, y);
        ctx.moveTo(x, pane.y);
        ctx.lineTo(x, pane.y + pane.height);
        ctx.stroke();
        ctx.setLineDash([]);

        const lines = [
            this.#axisText(this.#mainScale(), placing.price, false),
            this.#formatCrosshairTime(placing.time),
        ];
        const label = this.#styles.axisLabel;
        ctx.font = label.font;
        const width =
            Math.max(...lines.map((line) => ctx.measureText(line).width)) + 2 * BUBBLE_PAD;
        const height = lines.length * BUBBLE_LINE + 2 * BUBBLE_PAD;
        const left = Math.min(Math.max(pane.x, x - width / 2), pane.x + pane.width - width);
        // Above the fingertip; below the point when it is too near the top to fit.
        const above = y - BUBBLE_ABOVE - height;
        const top = above >= pane.y ? above : y + BUBBLE_ABOVE;

        ctx.fillStyle = label.background;
        ctx.fillRect(left, top, width, height);
        ctx.fillStyle = label.textColor;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        lines.forEach((line, index) => {
            ctx.fillText(line, left + width / 2, top + BUBBLE_PAD + index * BUBBLE_LINE);
        });
        ctx.restore();
    }

    /**
     * A dashed line at the latest close, with its price on the axis.
     *
     * Drawn on the series layer, not the overlay: it persists whatever the
     * pointer does, and the overlay is cleared every time the pointer leaves.
     *
     * Coloured by the bar's own direction rather than by a fixed colour, so the
     * label says which way the last bar went without the reader comparing it to
     * anything.
     */
    #drawLastPriceLine(ctx: CanvasRenderingContext2D): void {
        if (!this.#lastPriceLine) return;

        const last = this.#lastPriceBar();
        if (last === undefined) return;

        const pane = this.#panes[0]!;
        const rect = this.#layout.paneRect(pane.id);
        if (rect.height <= 0) return;

        const y = rect.y + pane.priceScale.priceToY(last.close);
        if (y < rect.y || y > rect.y + rect.height) return;

        const rising = last.close >= last.open;
        const colour = rising ? this.#styles.candle.upColor : this.#styles.candle.downColor;

        ctx.save();
        ctx.beginPath();
        ctx.rect(rect.x, rect.y, rect.width, rect.height);
        ctx.clip();
        ctx.strokeStyle = colour;
        ctx.lineWidth = 1;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(rect.x, y);
        ctx.lineTo(rect.x + rect.width, y);
        ctx.stroke();
        ctx.restore();
    }

    #renderOverlay(): void {
        const ctx = this.#layers.context('overlay');
        ctx.clearRect(0, 0, this.#width, this.#height);
        this.#drawnCrosshairLabel = null;

        // A pinned crosshair follows its bar and price through whatever moved
        // since (history landing, a scroll, autoscale this frame), so the line
        // and the legend reading it never disagree.
        this.#pointer.reprojectPin();
        const position = this.#pointer.crosshair();

        // A borrowed crosshair: just the vertical, because the price under
        // another chart's pointer means nothing on this one's scale.
        if (position === null) {
            const borrowed = this.#linkedCrosshairTime;
            if (borrowed === null) return;

            const x = this.#projection().timeToX(borrowed);
            const plot = this.#plotRect();
            if (x < plot.x || x > plot.x + plot.width) return;

            ctx.save();
            ctx.strokeStyle = this.#ink(this.#crosshairStyle.color);
            ctx.lineWidth = this.#crosshairStyle.lineWidth;
            ctx.setLineDash([...this.#crosshairStyle.dash]);
            ctx.globalAlpha = LINKED_CROSSHAIR_ALPHA;
            ctx.beginPath();
            ctx.moveTo(Math.round(x) + 0.5, plot.y);
            ctx.lineTo(Math.round(x) + 0.5, plot.y + plot.height);
            ctx.stroke();
            ctx.restore();
            return;
        }

        const pane = this.#paneById(position.paneId) ?? this.#panes[0]!;
        const paneRect = this.#layout.paneRect(pane.id);
        const plot = this.#plotRect();

        drawCrosshair(
            ctx,
            position,
            { plot, pane: paneRect },
            inkStyle(this.#crosshairStyle, this.#ink),
        );

        // A pinned crosshair whose bar has scrolled off the plot draws no line,
        // and its labels go with it: a price box stuck at the axis's foot and a
        // date at its left edge would be reading a bar nobody can see (C1).
        if (position.x < plot.x || position.x > plot.x + plot.width) return;

        const labelStyle: AxisLabelStyle = this.#styles.axisLabel;
        if (position.y >= paneRect.y && position.y <= paneRect.y + paneRect.height) {
            const text = this.#hasBaseVolume(pane.id)
                ? numberFormat(this.#locale, {
                      notation: 'compact',
                      maximumFractionDigits: 2,
                  }).format(position.price)
                : this.#axisText(pane.priceScale, position.price, false);
            this.#drawnCrosshairLabel = text;
            drawPriceLabel(ctx, {
                y: position.y,
                text,
                rect: this.#layout.priceAxisRect(pane.id),
                style: labelStyle,
            });
        }

        if (position.time !== null) {
            drawTimeLabel(ctx, {
                x: position.x,
                text: this.#formatCrosshairTime(position.time),
                rect: this.#layout.timeAxisRect(),
                style: labelStyle,
            });
        }
    }

    /**
     * "Wed 06 Nov '24", and "Wed 06 Nov '24  14:30" on an intraday chart —
     * TradingView's shape, assembled from parts so it holds in every locale
     * instead of being whatever order the locale's own date pattern prefers.
     */
    #formatCrosshairTime(time: number): string {
        let formats = this.#crosshairTimeFormat;
        if (formats === null || formats.zone !== this.#timeZone) {
            formats = {
                zone: this.#timeZone,
                date: new Intl.DateTimeFormat(this.#locale, {
                    weekday: 'short',
                    day: '2-digit',
                    month: 'short',
                    year: '2-digit',
                    timeZone: this.#timeZone,
                }),
                clock: new Intl.DateTimeFormat(this.#locale, {
                    hour: '2-digit',
                    minute: '2-digit',
                    hourCycle: 'h23',
                    timeZone: this.#timeZone,
                }),
            };
            this.#crosshairTimeFormat = formats;
        }

        const parts = formats.date.formatToParts(time);
        const part = (type: Intl.DateTimeFormatPartTypes): string =>
            parts.find((entry) => entry.type === type)?.value ?? '';
        const date = this.#locale.toLowerCase().startsWith('vi')
            ? vietnameseDate(time, this.#timeZone)
            : `${part('weekday')} ${part('day')} ${part('month')} '${part('year')}`;
        return this.#intraday() ? `${date}  ${formats.clock.format(time)}` : date;
    }

    /** Whether the bars are less than a day apart: the chart is never told its timeframe. */
    #intraday(): boolean {
        const count = this.#store.length;
        if (count < 2) return false;
        const last = this.#store.at(count - 1)!;
        const before = this.#store.at(count - 2)!;
        return last.time - before.time < 86_400_000;
    }

    /** Every pane together, excluding the time axis — what the crosshair's time line spans. */
    #plotRect(): Rect {
        const first = this.#layout.paneRect(this.#panes[0]!.id);
        const last = this.#layout.paneRect(this.#panes[this.#panes.length - 1]!.id);
        return {
            x: first.x,
            y: first.y,
            width: first.width,
            height: last.y + last.height - first.y,
        };
    }
}

/** Why a jump fell short, from how its paging ended. "done" there means the time is past the data's start. */
function shortfallOf(
    outcome: LoadOutcome | 'detached',
): 'exhausted' | 'capped' | 'failed' | 'detached' {
    return outcome === 'capped' || outcome === 'failed' || outcome === 'detached'
        ? outcome
        : 'exhausted';
}

/** The newest value a series has, or null when it has none. */
function lastValue(points: readonly LinePoint[]): number | null {
    for (let at = points.length - 1; at >= 0; at -= 1) {
        const value = points[at]!.value;
        if (value !== null && Number.isFinite(value)) return value;
    }
    return null;
}

/** Vietnamese weekdays as a desk writes them: CN for Sunday, then T2 to T7. */
const VI_WEEKDAYS: Readonly<Record<string, string>> = {
    Sun: 'CN',
    Mon: 'T2',
    Tue: 'T3',
    Wed: 'T4',
    Thu: 'T5',
    Fri: 'T6',
    Sat: 'T7',
};

const viDateFormats = new Map<string, Intl.DateTimeFormat>();

/**
 * "T6 08/05/26": the crosshair date in Vietnamese. The locale's own pattern,
 * "Thứ 6 08 thg 5 '26", is long and reads awkwardly beside the axis.
 */
function vietnameseDate(time: number, timeZone: string): string {
    let format = viDateFormats.get(timeZone);
    if (format === undefined) {
        format = new Intl.DateTimeFormat('en-US', {
            weekday: 'short',
            day: '2-digit',
            month: '2-digit',
            year: '2-digit',
            timeZone,
        });
        viDateFormats.set(timeZone, format);
    }
    const parts = format.formatToParts(time);
    const part = (type: Intl.DateTimeFormatPartTypes): string =>
        parts.find((entry) => entry.type === type)?.value ?? '';
    return `${VI_WEEKDAYS[part('weekday')] ?? part('weekday')} ${part('day')}/${part('month')}/${part('year')}`;
}

/**
 * Create a chart inside `container`.
 *
 * The returned object is the entire public surface. Everything else in this
 * package is internal and may change without a major version.
 */
export function createChart(container: HTMLElement, options: ChartOptions = {}): IChart {
    return new Chart(container, options);
}
