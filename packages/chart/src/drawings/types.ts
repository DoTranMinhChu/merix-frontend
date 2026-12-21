import type { EpochMs } from '../types.js';

/**
 * A point a drawing is pinned to, in **data coordinates**.
 *
 * Never pixels. A trendline drawn today must sit on the same two bars after a
 * resize, a zoom, a pan, or a move to a second monitor — and a pixel anchor
 * survives none of those.
 */
export interface DrawingAnchor {
    readonly time: EpochMs;
    readonly price: number;
}

/**
 * Every shape the chart can draw.
 *
 * Grouped the way the toolbar groups them: lines, shapes, measured tools,
 * annotations. The separate `ray`, `extended` and `horizontalRay` kinds exist
 * rather than flags on a trendline because a broker picks the tool before
 * drawing, not the behaviour afterwards.
 */
export type DrawingKind =
    // lines
    | 'horizontal'
    | 'horizontalRay'
    | 'vertical'
    | 'trendline'
    | 'ray'
    | 'extended'
    | 'arrow'
    | 'parallelChannel'
    /** Two lines with their own, independent slopes — a channel only where a parallel one does not fit. */
    | 'disjointChannel'
    | 'horizontalChannel'
    /** One tool, not two drawings: a moment and a level that move together. */
    | 'crossLine'
    /** A line that says what it measures. */
    | 'infoLine'
    /** However many points the analyst drew. */
    | 'path'
    /** A stroke sampled from a drag rather than placed click by click. */
    | 'freehand'
    /** A brush stroke made wide and see-through, to mark an area rather than a line. */
    | 'highlighter'
    /** A trend line with its own angle, read off the pixels it is drawn at. */
    | 'trendAngle'
    // shapes
    | 'rectangle'
    | 'ellipse'
    /** A centre and a point on the edge: round on screen at every zoom, where an ellipse stretches. */
    | 'circle'
    // measured
    | 'fib'
    | 'fibExtension'
    /** A parallel channel with fib-ratio lines drawn between its two sides. */
    | 'fibChannel'
    /** Vertical lines at Fibonacci-multiples of one base interval. */
    | 'fibTimeZone'
    /** Arcs and a fan from one anchor, both scaled by fib ratios of the distance to the other. */
    | 'fibSpeedFan'
    /** A median line and two parallel teeth, from three anchors. */
    | 'pitchfork'
    /** A pitchfork whose median starts at the midpoint of the first two anchors instead of the first anchor itself. */
    | 'pitchforkSchiff'
    /** A Schiff pitchfork whose median aims at the third anchor directly instead of the midpoint of the second and third. */
    | 'pitchforkModifiedSchiff'
    /** A pitchfork read from its other end: the median starts at the third anchor and aims at the midpoint of the first two. */
    | 'pitchforkInside'
    /** Three anchors, closed. */
    | 'triangle'
    /** One edge's length and angle, then a perpendicular width. */
    | 'rotatedRectangle'
    /** Two anchors bulged into a curve by a fixed fraction of their own span. */
    | 'arc'
    /** A quadratic curve: two endpoints and one control point. */
    | 'curve'
    /** A cubic curve: two endpoints and two independent control points, the usual S shape. */
    | 'doubleCurve'
    /** A move between two anchors, replayed from a third. */
    | 'projection'
    /** A least-squares fit over the closes between two anchors, with its own spread. */
    | 'regressionTrend'
    /** The volume traded at each price between two anchors, with its point of control and value area. */
    | 'fixedRangeVolumeProfile'
    /** A fan of angled lines from one anchor, scaled off the 1x1 line to the other. */
    | 'gannFan'
    /** A rectangle between two anchors, gridded at eighths of its own width and height, plus both diagonals. */
    | 'gannBox'
    /** The same rectangle as a Gann box, gridded into equal squares instead of eighths. */
    | 'gannSquare'
    /** One anchor, rays at the classic Gann angles — the arctangent of each Gann ratio, mirrored above and below. */
    | 'gannAngles'
    /** Six anchors, labelled 0 through 5. */
    | 'elliottImpulse'
    /** Four anchors, labelled 0, A, B, C. */
    | 'elliottCorrection'
    /** Five anchors, labelled A through E. */
    | 'elliottTriangle'
    /** Four anchors, labelled 0, W, X, Y — a double three, the simplest Elliott combination. */
    | 'elliottCombination'
    /** Four anchors, labelled A, B, C, D. */
    | 'harmonicABCD'
    /** Four turning points, A to D, between two sides run on to where they meet. */
    | 'trianglePattern'
    /** Five anchors, labelled X, A, B, C, D — the shape Gartley, Bat, Butterfly, Crab and Cypher all share. */
    | 'harmonicXABCD'
    /** An XABCD drawn as two triangles, with the ratios a Cypher is read by: AB/XA, XC/XA and CD/XC. */
    | 'cypherPattern'
    /** Six anchors, labelled 0, 1, A, 2, B, 3 — two retracements between three drives. */
    | 'harmonicThreeDrives'
    /** Seven anchors tracing two shoulders either side of a head, plus the neckline between the two troughs. */
    | 'harmonicHeadShoulders'
    /** Bars copied from where it was drawn, stretched between its two corners wherever it is moved. */
    | 'barsPattern'
    /** A call from a bar's close to a price by a date, marked a success once a bar reaches it. */
    | 'forecast'
    | 'priceRange'
    | 'dateRange'
    | 'dateAndPriceRange'
    /** Entry, stop and target, with the ratio between them. */
    | 'longPosition'
    | 'shortPosition'
    // annotations
    | 'text'
    | 'callout'
    | 'note'
    | 'priceNote'
    | 'signpost'
    | 'flag'
    /** A single glyph pinned to a bar — an icon or an emoji. */
    | 'stamp';

export const LINE_STYLES = ['solid', 'dashed', 'dotted'] as const;
export type LineStyle = (typeof LINE_STYLES)[number];

export interface DrawingStyle {
    readonly color: string;
    readonly lineWidth: number;
    readonly lineStyle: LineStyle;
    /** 0..1. Applied through the canvas alpha so fills and strokes agree. */
    readonly opacity: number;
    /** Shapes only: whether the interior is tinted. */
    readonly fill: boolean;
    readonly fontSize: number;
    /**
     * Line options of the trend-line family (`LINE_OPTION_KINDS`). Optional so
     * every drawing saved before them reads as off. Left and right are the
     * screen's: the end further left runs on to the pane's left edge.
     */
    readonly extendLeft?: boolean;
    readonly extendRight?: boolean;
    /** Each anchor's price beside it. */
    readonly showPriceLabels?: boolean;
    /** Δ price, % and bars between the anchors, as an info line shows them. */
    readonly showStats?: boolean;
    /** Where along the line `Drawing.text` is written. Default: the middle. */
    readonly textAlign?: TextAlong;
    /** Gann fan and angles: every angle rather than the 1x1 and its two neighbours. */
    readonly allAngles?: boolean;
    /** A text note's lettering and box (`TEXT_KINDS`, K-90). All off unless set. */
    readonly bold?: boolean;
    readonly italic?: boolean;
    /** A colour filled behind the text; absent or empty means none. */
    readonly background?: string;
    /** 0..1, on top of `opacity`. Default 1. */
    readonly backgroundOpacity?: number;
    /** A frame round the text, in the drawing's colour. */
    readonly border?: boolean;
    /** A fixed-range volume profile's most rows (`PROFILE_ROWS` bounds it). Default 24. */
    readonly profileRows?: number;
    /** A fixed-range volume profile's value area, in percent (`PROFILE_VALUE_AREA` bounds it). Default 70. */
    readonly profileValueArea?: number;
    /** A fixed-range volume profile leaves the opening and closing auctions out. */
    readonly excludeAuction?: boolean;
}

/**
 * The look a kind is made with when it is not a line's 1.5px blue. A
 * highlighter is a broad, see-through yellow marker; the properties panel's
 * "Apply default" puts this back.
 */
export const KIND_STYLES: Partial<Record<DrawingKind, Partial<DrawingStyle>>> = {
    highlighter: { color: '#FBBF24', lineWidth: 12, opacity: 0.5 },
};

/**
 * Kinds drawn by dragging a stroke, sampled as it goes, rather than click by
 * click. Their points are samples every few pixels, so only the two ends are
 * handles: with every sample one, any press on the stroke reshaped it and it
 * could never be moved whole.
 */
export const STROKE_KINDS: ReadonlySet<DrawingKind> = new Set<DrawingKind>([
    'freehand',
    'highlighter',
]);

/** The anchors a drawing shows a handle on, by index. */
export function handleIndices(drawing: Pick<Drawing, 'kind' | 'anchors'>): number[] {
    const last = drawing.anchors.length - 1;
    if (STROKE_KINDS.has(drawing.kind)) return last > 0 ? [0, last] : [0];
    return drawing.anchors.map((_anchor, index) => index);
}

/** How many rows a volume profile may be asked for, and what it starts with. */
export const PROFILE_ROWS = { min: 10, max: 200, default: 24 } as const;

/** The share of a volume profile's volume its value area may be set to hold, in percent. */
export const PROFILE_VALUE_AREA = { min: 10, max: 100, default: 70 } as const;

/**
 * Kinds whose content is the text the analyst writes. They are made 14px in
 * the theme's foreground rather than a line's blue 12px: a note is for
 * reading (K-90).
 */
export const TEXT_KINDS: ReadonlySet<DrawingKind> = new Set<DrawingKind>([
    'text',
    'callout',
    'note',
    'priceNote',
    'signpost',
]);

export const TEXT_ALONG = ['start', 'middle', 'end'] as const;
export type TextAlong = (typeof TEXT_ALONG)[number];

/** Kinds that take the line options (extend, price labels, stats, text). */
export const LINE_OPTION_KINDS: ReadonlySet<DrawingKind> = new Set<DrawingKind>([
    'trendline',
    'infoLine',
    'trendAngle',
]);

/**
 * One line of a fib, as the analyst set it.
 *
 * `ratio` is the fraction of the anchor span, so 0.618 is the usual one and
 * nothing stops a desk adding 0.705. Colour and label are overrides: absent
 * means the drawing's own colour and the generated "0.618 (1,234.50)".
 *
 * `visible` rather than deletion for a level switched off, because turning
 * 0.236 off for a week and back on should not mean typing it in again.
 */
export interface FibLevel {
    readonly ratio: number;
    readonly visible: boolean;
    readonly color?: string;
    readonly label?: string;
}

/**
 * Most bars a bars pattern copies, and so the most a saved one may hold.
 * shortcut: 500 is a sane drag's worth; raise this one constant if analysts copy more.
 */
export const PATTERN_BARS_MAX = 500;

/** One bar a bars pattern copied: its prices only, framed by the drawing's corners. */
export interface PatternBar {
    readonly open: number;
    readonly high: number;
    readonly low: number;
    readonly close: number;
}

export interface Drawing {
    readonly id: string;
    readonly kind: DrawingKind;
    readonly anchors: readonly DrawingAnchor[];
    readonly style: DrawingStyle;
    /** A locked drawing cannot be moved or reshaped, only hidden or unlocked. */
    readonly locked: boolean;
    readonly visible: boolean;
    /** Content of a text annotation or callout. Ignored by every other kind. */
    readonly text?: string;
    /**
     * The level set, for a fib. Absent means it inherits the default one.
     *
     * Absent rather than a copy of the defaults, so changing the default set
     * reaches every fib nobody has edited — the same reasoning as an indicator
     * override.
     */
    readonly levels?: readonly FibLevel[];
    /**
     * The group this drawing moves with, if any.
     *
     * An id rather than nesting: a group is a fact about its members, and a
     * tree would mean every operation handling two shapes of drawing.
     */
    readonly groupId?: string;
    /**
     * Timeframes this drawing appears on. Absent or empty means all of them.
     *
     * Empty is "everywhere", not "nowhere": clearing the restriction is how an
     * analyst undoes it, and the other reading would make the drawing vanish.
     */
    readonly timeframes?: readonly string[];
    /** Symbols this drawing appears on. Absent or empty means all of them. */
    readonly symbols?: readonly string[];
    /** What the analyst called it ("Support"); absent means its kind's name. */
    readonly name?: string;
    /**
     * A bars pattern's bars, copied when it was drawn. A copy rather than a
     * range to read: moved onto other bars it shows the ones it copied.
     */
    readonly pattern?: readonly PatternBar[];
}

/** Which chart a drawing is being asked about. */
export interface DrawingContext {
    readonly symbol: string;
    readonly timeframe: string;
}

export const DEFAULT_DRAWING_STYLE: DrawingStyle = {
    color: '#60A5FA',
    lineWidth: 1.5,
    lineStyle: 'solid',
    opacity: 1,
    fill: true,
    fontSize: 12,
};

/**
 * Dash pattern for a line style, scaled by width.
 *
 * A fixed pattern on a 3px line reads as a solid line with nicks in it, so the
 * gaps grow with the stroke.
 */
export function dashPattern(style: LineStyle, lineWidth: number): number[] {
    const scale = Math.max(1, lineWidth);
    if (style === 'dashed') return [6 * scale, 4 * scale];
    if (style === 'dotted') return [1 * scale, 3 * scale];
    return [];
}

/** Fibonacci retracement levels, as fractions of the anchor span. */
export const FIB_LEVELS: readonly number[] = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];

/**
 * The ratios a Gann fan's lines run at, relative to its own 1x1 line.
 *
 * "2x1" is twice the 1x1 line's rise over the same run, "1x2" is half —
 * eight named speeds either side of the 45-degree line, the way the tool
 * has always offered them, rather than an arbitrary set this engine chose.
 */
export const GANN_RATIOS: readonly number[] = [8, 4, 3, 2, 1, 1 / 2, 1 / 3, 1 / 4, 1 / 8];

/**
 * What a Gann fan or angles draws until asked for the full set: the 1x1 and
 * the angle either side. Nine rays from one point is a hairball at most
 * zooms; `style.allAngles` brings the rest back.
 */
export const GANN_DEFAULT_RATIOS: readonly number[] = [2, 1, 1 / 2];

export function gannRatios(drawing: { readonly style: DrawingStyle }): readonly number[] {
    return drawing.style.allAngles === true ? GANN_RATIOS : GANN_DEFAULT_RATIOS;
}

/** Fractions a Gann box grids its rectangle at, both ways — plain eighths. */
export const GANN_BOX_LEVELS: readonly number[] = [
    0, 0.125, 0.25, 0.375, 0.5, 0.625, 0.75, 0.875, 1,
];

/** How many equal squares a Gann square divides its shorter side into. */
export const GANN_SQUARE_DIVISIONS = 4;

/**
 * How far an arc's midpoint bulges off its own chord, as a fraction of the
 * chord's length.
 *
 * There is no one "correct" bulge — every platform's Arc tool picks its own
 * — so this is a disclosed choice, not a derived constant.
 */
export const ARC_SAGITTA_RATIO = 0.25;

/** Fibonacci extension levels, projected beyond the third anchor. */
export const FIB_EXTENSION_LEVELS: readonly number[] = [0, 0.618, 1, 1.272, 1.618, 2, 2.618];

/** How many Fibonacci time zones to draw past the base interval. */
export const FIB_TIME_ZONE_COUNT = 10;

/**
 * The Fibonacci sequence itself, as multiples of one base interval.
 *
 * Starting at 1 rather than 0: the zeroth zone is the second anchor, which
 * is already implied by the base interval, and drawing it again would be a
 * zone on top of a zone.
 */
export function fibonacciSequence(count: number): readonly number[] {
    const values: number[] = [1, 2];
    while (values.length < count) {
        values.push(values[values.length - 1]! + values[values.length - 2]!);
    }
    return values.slice(0, count);
}
