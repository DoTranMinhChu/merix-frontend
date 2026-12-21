import {
    DEFAULT_DRAWING_STYLE,
    LINE_STYLES,
    PATTERN_BARS_MAX,
    PROFILE_ROWS,
    PROFILE_VALUE_AREA,
    TEXT_ALONG,
    type Drawing,
    type FibLevel,
    type PatternBar,
    type LineStyle,
    type TextAlong,
} from '../drawings/types.js';
import { anchorCountFor, isDrawingKind, isVariableAnchorKind } from '../drawings/store.js';
import type { ChartSeriesType, LogicalRange } from '../types.js';
import { PRICE_SCALE_MODES, type PriceScaleMode } from '../scales/price-scale.js';
import { PRICE_AXIS_PLACEMENTS, type PriceAxisPlacement } from '../layout/pane-layout.js';
import type { GridVisibility } from '../renderer/grid.js';

/**
 * Current on-disk schema version.
 *
 * Version 2 replaced the raw logical `visibleRange` with a `viewport` anchored
 * to a bar's timestamp, since a logical index is only meaningful against one
 * particular history. Version 1 payloads are still read, with their
 * `visibleRange` applied as written.
 */
export const CHART_SCHEMA_VERSION = 2;

/**
 * A viewport pinned to a bar rather than to an index.
 *
 * `anchorTime` is the time of the bar nearest the right edge, `anchorOffset`
 * how many bars past it the edge sits (the empty strip a trader leaves to draw
 * into), and `span` how many bars are across the window.
 */
export interface SavedViewport {
    readonly anchorTime: number;
    readonly anchorOffset: number;
    readonly span: number;
}

export interface ChartState {
    readonly version: number;
    readonly seriesType: ChartSeriesType;
    /** Null means "fit the data", rather than a specific saved viewport. */
    readonly viewport: SavedViewport | null;
    /**
     * Scale settings the reader chose, or null where the payload said nothing.
     *
     * Null is "no opinion", not a default: a version 1 payload predates these
     * fields, and reading silence as "linear" would overrule a choice the reader
     * made after it was written.
     */
    readonly priceScaleMode: PriceScaleMode | null;
    readonly lastPriceLine: boolean | null;
    /** Null is "no opinion", as everywhere else here. */
    readonly priceScaleInverted: boolean | null;
    readonly priceScaleLocked: boolean | null;
    /** Which edge the axis occupies. */
    readonly priceAxisPlacement: PriceAxisPlacement | null;
    /** Which grid lines to draw. Null where the payload said nothing. */
    readonly gridVisible: GridVisibility | null;
    /**
     * The chart's display switches (right margin, previous-close line,
     * countdown, …). Each field is optional: one a payload predates is not
     * an opinion, and reading it as off would overrule the default.
     */
    readonly display?: Partial<SavedDisplay> | null;
    /** Version 1 only: a raw logical range, with no frame of reference. */
    readonly visibleRange: LogicalRange | null;
    readonly drawings: readonly Drawing[];
}

/** The display switches as saved; mirrors `ChartDisplay` in the chart. */
export interface SavedDisplay {
    readonly rightMargin: number;
    readonly previousCloseLine: boolean;
    readonly countdown: boolean;
    readonly rangeLabels: boolean;
    readonly sessionBreaks: boolean;
    readonly watermark: boolean;
    readonly crosshairMagnet: boolean;
    readonly indicatorValues: boolean;
}

const DISPLAY_SWITCHES = [
    'previousCloseLine',
    'countdown',
    'rangeLabels',
    'sessionBreaks',
    'watermark',
    'crosshairMagnet',
    'indicatorValues',
] as const;

/** The most bars of right margin a saved state may ask for. */
const MAX_RIGHT_MARGIN = 500;

function readDisplay(value: unknown): Partial<SavedDisplay> | null {
    if (!isRecord(value)) return null;
    const display: Record<string, number | boolean> = {};
    const margin = value['rightMargin'];
    if (finite(margin) && margin >= 0) display['rightMargin'] = Math.min(MAX_RIGHT_MARGIN, margin);
    for (const name of DISPLAY_SWITCHES) {
        if (typeof value[name] === 'boolean') display[name] = value[name];
    }
    return display as Partial<SavedDisplay>;
}

/** Saved chart state could not be read. Carries a message fit to show a user. */
export class SchemaError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'SchemaError';
    }
}

const SERIES_TYPES: readonly string[] = ['candlestick', 'bar', 'line', 'area'];
/** Reads a fib's level set. A bad level entry is dropped rather than failing the whole set. */
function readLevels(value: unknown): readonly FibLevel[] | null {
    if (!Array.isArray(value)) return null;

    const levels = value.flatMap((entry): FibLevel[] => {
        if (!isRecord(entry)) return [];
        const ratio = entry['ratio'];
        if (!finite(ratio)) return [];

        const color = entry['color'];
        const label = entry['label'];
        return [
            {
                ratio,
                visible: entry['visible'] !== false,
                ...(typeof color === 'string' ? { color } : {}),
                ...(typeof label === 'string' ? { label } : {}),
            },
        ];
    });

    return levels.length === 0 ? null : levels;
}

export function serializeChartState(state: ChartState): string {
    return JSON.stringify({
        version: CHART_SCHEMA_VERSION,
        seriesType: state.seriesType,
        viewport: state.viewport,
        priceScaleMode: state.priceScaleMode,
        lastPriceLine: state.lastPriceLine,
        priceScaleInverted: state.priceScaleInverted,
        priceScaleLocked: state.priceScaleLocked,
        priceAxisPlacement: state.priceAxisPlacement,
        gridVisible: state.gridVisible,
        display: state.display ?? null,
        drawings: state.drawings,
    });
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finite(value: unknown): value is number {
    return typeof value === 'number' && Number.isFinite(value);
}

/** Reads one drawing, or null if it is not usable. A corrupt drawing is dropped rather than failing the whole file. */
function readDrawing(value: unknown): Drawing | null {
    if (!isRecord(value)) return null;

    const { id, kind, anchors } = value;
    if (typeof id !== 'string' || typeof kind !== 'string') return null;
    // Every kind the engine draws. A list of six here dropped every other
    // kind (a rectangle, a path, a Gann fan) whenever the chart was rebuilt.
    if (!isDrawingKind(kind)) return null;
    if (!Array.isArray(anchors)) return null;
    const needed = anchorCountFor(kind);
    // A path is however long it was drawn; its count is a floor.
    if (isVariableAnchorKind(kind) ? anchors.length < needed : anchors.length !== needed)
        return null;

    const readAnchors = anchors.map((anchor) =>
        isRecord(anchor) && finite(anchor['time']) && finite(anchor['price'])
            ? { time: anchor['time'], price: anchor['price'] }
            : null,
    );
    if (readAnchors.some((anchor) => anchor === null)) return null;

    const style = isRecord(value['style']) ? value['style'] : {};
    const text = value['text'];
    const levels = readLevels(value['levels']);
    const pattern = readPattern(value['pattern']);

    return {
        id,
        kind,
        anchors: readAnchors as { time: number; price: number }[],
        style: {
            color:
                typeof style['color'] === 'string' ? style['color'] : DEFAULT_DRAWING_STYLE.color,
            lineWidth: finite(style['lineWidth'])
                ? style['lineWidth']
                : DEFAULT_DRAWING_STYLE.lineWidth,
            // Fields added after a payload was written default rather than fail it.
            lineStyle: (LINE_STYLES as readonly string[]).includes(String(style['lineStyle']))
                ? (style['lineStyle'] as LineStyle)
                : DEFAULT_DRAWING_STYLE.lineStyle,
            opacity: finite(style['opacity']) ? Math.min(1, Math.max(0, style['opacity'])) : 1,
            fill: style['fill'] !== false,
            fontSize: finite(style['fontSize'])
                ? style['fontSize']
                : DEFAULT_DRAWING_STYLE.fontSize,
            ...flags(style, [
                'extendLeft',
                'extendRight',
                'showPriceLabels',
                'showStats',
                'allAngles',
                'bold',
                'italic',
                'border',
                'excludeAuction',
            ]),
            ...(finite(style['profileRows'])
                ? {
                      profileRows: Math.round(
                          Math.min(
                              PROFILE_ROWS.max,
                              Math.max(PROFILE_ROWS.min, style['profileRows']),
                          ),
                      ),
                  }
                : {}),
            ...(finite(style['profileValueArea'])
                ? {
                      profileValueArea: Math.round(
                          Math.min(
                              PROFILE_VALUE_AREA.max,
                              Math.max(PROFILE_VALUE_AREA.min, style['profileValueArea']),
                          ),
                      ),
                  }
                : {}),
            ...(typeof style['background'] === 'string' ? { background: style['background'] } : {}),
            ...(finite(style['backgroundOpacity'])
                ? { backgroundOpacity: Math.min(1, Math.max(0, style['backgroundOpacity'])) }
                : {}),
            ...((TEXT_ALONG as readonly unknown[]).includes(style['textAlign'])
                ? { textAlign: style['textAlign'] as TextAlong }
                : {}),
        },
        locked: value['locked'] === true,
        visible: value['visible'] !== false,
        ...(typeof text === 'string' ? { text } : {}),
        ...(levels === null ? {} : { levels }),
        // Where it applies, and its group: dropped here, a drawing kept to one
        // symbol spread to every symbol the moment the chart was rebuilt.
        ...(strings(value['symbols']) === null ? {} : { symbols: strings(value['symbols'])! }),
        ...(strings(value['timeframes']) === null
            ? {}
            : { timeframes: strings(value['timeframes'])! }),
        ...(typeof value['groupId'] === 'string' ? { groupId: value['groupId'] } : {}),
        ...(typeof value['name'] === 'string' && value['name'] !== ''
            ? { name: value['name'] }
            : {}),
        ...(pattern === null ? {} : { pattern }),
    };
}

/** A bars pattern's copied bars, or null unless every one is four finite prices. */
function readPattern(value: unknown): PatternBar[] | null {
    if (!Array.isArray(value) || value.length === 0 || value.length > PATTERN_BARS_MAX) return null;
    const bars = value.map((bar) =>
        isRecord(bar) &&
        finite(bar['open']) &&
        finite(bar['high']) &&
        finite(bar['low']) &&
        finite(bar['close'])
            ? { open: bar['open'], high: bar['high'], low: bar['low'], close: bar['close'] }
            : null,
    );
    return bars.some((bar) => bar === null) ? null : (bars as PatternBar[]);
}

/** The boolean style switches a payload set, and only those. */
function flags<K extends string>(
    style: Record<string, unknown>,
    names: readonly K[],
): Partial<Record<K, boolean>> {
    const read: Partial<Record<K, boolean>> = {};
    for (const name of names) if (typeof style[name] === 'boolean') read[name] = style[name];
    return read;
}

function strings(value: unknown): string[] | null {
    return Array.isArray(value) &&
        value.length > 0 &&
        value.every((item) => typeof item === 'string')
        ? (value as string[])
        : null;
}

/**
 * Đọc một mảng hình đã lưu (tài liệu hình vẽ của một mã). Phần tử hỏng bị bỏ
 * từng cái và đếm vào `dropped`, để host biết mà sao lưu chuỗi gốc.
 */
export function readDrawings(value: unknown): {
    drawings: Drawing[];
    dropped: number;
    notArray: boolean;
} {
    if (!Array.isArray(value)) return { drawings: [], dropped: 0, notArray: true };
    const drawings = value
        .map(readDrawing)
        .filter((drawing): drawing is Drawing => drawing !== null);
    return { drawings, dropped: value.length - drawings.length, notArray: false };
}

export function deserializeChartState(payload: string): ChartState {
    let parsed: unknown;
    try {
        parsed = JSON.parse(payload);
    } catch {
        throw new SchemaError('Saved chart state could not be read: it is not valid JSON.');
    }

    if (!isRecord(parsed)) {
        throw new SchemaError('Saved chart state could not be read: expected an object.');
    }

    const version = parsed['version'];
    if (!finite(version)) {
        throw new SchemaError('Saved chart state could not be read: it carries no schema version.');
    }
    if (version > CHART_SCHEMA_VERSION) {
        throw new SchemaError(
            `Saved chart state is version ${version}, which is newer than this build understands (${CHART_SCHEMA_VERSION}). Update the application to open it.`,
        );
    }
    if (version < 1) {
        throw new SchemaError(`Saved chart state carries an unusable schema version (${version}).`);
    }

    const seriesType = parsed['seriesType'];
    const viewport = parsed['viewport'];
    const priceScaleMode = parsed['priceScaleMode'];
    const lastPriceLine = parsed['lastPriceLine'];
    const gridVisible = parsed['gridVisible'];
    const visibleRange = parsed['visibleRange'];

    return {
        version: CHART_SCHEMA_VERSION,
        seriesType:
            typeof seriesType === 'string' && SERIES_TYPES.includes(seriesType)
                ? (seriesType as ChartSeriesType)
                : 'candlestick',
        viewport:
            isRecord(viewport) &&
            finite(viewport['anchorTime']) &&
            finite(viewport['anchorOffset']) &&
            finite(viewport['span']) &&
            viewport['span'] > 0
                ? {
                      anchorTime: viewport['anchorTime'],
                      anchorOffset: viewport['anchorOffset'],
                      span: viewport['span'],
                  }
                : null,
        priceScaleMode: (PRICE_SCALE_MODES as readonly string[]).includes(priceScaleMode as string)
            ? (priceScaleMode as PriceScaleMode)
            : null,
        lastPriceLine: typeof lastPriceLine === 'boolean' ? lastPriceLine : null,
        priceScaleInverted:
            typeof parsed['priceScaleInverted'] === 'boolean' ? parsed['priceScaleInverted'] : null,
        priceScaleLocked:
            typeof parsed['priceScaleLocked'] === 'boolean' ? parsed['priceScaleLocked'] : null,
        priceAxisPlacement: (PRICE_AXIS_PLACEMENTS as readonly string[]).includes(
            parsed['priceAxisPlacement'] as string,
        )
            ? (parsed['priceAxisPlacement'] as PriceAxisPlacement)
            : null,
        gridVisible:
            isRecord(gridVisible) &&
            typeof gridVisible['vertical'] === 'boolean' &&
            typeof gridVisible['horizontal'] === 'boolean'
                ? { vertical: gridVisible['vertical'], horizontal: gridVisible['horizontal'] }
                : null,
        display: readDisplay(parsed['display']),
        visibleRange:
            isRecord(visibleRange) && finite(visibleRange['from']) && finite(visibleRange['to'])
                ? { from: visibleRange['from'], to: visibleRange['to'] }
                : null,
        drawings: readDrawings(parsed['drawings']).drawings,
    };
}
