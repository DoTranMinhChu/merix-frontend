import {
    circleRadius,
    DEFAULT_FONT_FAMILY,
    HANDLE_RADIUS,
    NOTE_TEXT_RISE,
    noteFont,
    reachOutOf,
    trendSegment,
    triangleSides,
} from './hit-test.js';
import { levelsFor } from './levels.js';
import {
    angleDegrees,
    cypherRatios,
    forecastOutcome,
    infoLineReadout,
    positionReadout,
    rangeReadout,
} from './measure.js';
import type { DrawingProjection } from './projection.js';
import { regressionLine } from './regression.js';
import { numberFormat } from '../renderer/intl.js';
import type { Bar } from '../types.js';
import {
    drawVolumeProfile,
    profileColors,
    type BarSource,
    type VolumeProfile,
} from '../renderer/volume-profile.js';
import {
    ARC_SAGITTA_RATIO,
    dashPattern,
    FIB_LEVELS,
    FIB_TIME_ZONE_COUNT,
    fibonacciSequence,
    GANN_BOX_LEVELS,
    GANN_SQUARE_DIVISIONS,
    gannRatios,
    handleIndices,
    type Drawing,
    type DrawingAnchor,
    type DrawingKind,
} from './types.js';
import type { ChartTheme } from '../theme.js';
import type { Rect } from '../types.js';

/** How much thicker a hovered drawing is stroked. */
const HOVER_WIDTH_BOOST = 1;

/** How wide a position tool's bands are drawn, in pixels. */
const POSITION_WIDTH = 160;

/** The two sides of a trade, so they read apart at a glance. */
const RISK_COLOR = '#EF4444';
const REWARD_COLOR = '#22C55E';

/** How far a note floats above the bar it points at. */
const NOTE_STEM = NOTE_TEXT_RISE;

/** Room between a note's words and the box behind them. */
const TEXT_BOX_PADDING = 4;

const FLAG_HEIGHT = 20;
const FLAG_WIDTH = 14;

/** How big a stamp's glyph is drawn, in pixels — bigger than body text, because it is the whole point of the mark. */
const STAMP_SIZE = 20;

/** Turning-point labels for each labelled-path kind, in anchor order. */
const TURNING_POINT_LABELS: Partial<Record<DrawingKind, readonly string[]>> = {
    elliottImpulse: ['0', '1', '2', '3', '4', '5'],
    elliottCorrection: ['0', 'A', 'B', 'C'],
    elliottTriangle: ['A', 'B', 'C', 'D', 'E'],
    elliottCombination: ['0', 'W', 'X', 'Y'],
    harmonicABCD: ['A', 'B', 'C', 'D'],
    trianglePattern: ['A', 'B', 'C', 'D'],
    harmonicXABCD: ['X', 'A', 'B', 'C', 'D'],
    cypherPattern: ['X', 'A', 'B', 'C', 'D'],
    harmonicThreeDrives: ['0', '1', 'A', '2', 'B', '3'],
    harmonicHeadShoulders: ['1', '2', '3', '4', '5', '6', '7'],
};

export interface DrawingRenderArgs {
    readonly drawings: readonly Drawing[];
    readonly selectedId: string | null;
    /** What the pointer is over; drawn with a heavier stroke rather than a different color. */
    readonly hoveredId?: string | null;
    /** Pointed out from outside the chart (the object tree): drawn with handles, as if selected. */
    readonly highlightedId?: string | null;
    readonly projection: DrawingProjection;
    readonly rect: Rect;
    readonly locale: string;
    readonly handleColor?: string;
    /** Radius of the selected drawing's handles. Bigger for a finger. */
    readonly handleRadius?: number;
    readonly labelColor?: string;
    readonly theme?: ChartTheme;
    /** Màu lưu trong hình hay của công cụ, lúc vẽ trên nền đang mở; `least`: tương phản tối thiểu. */
    readonly ink?: (color: string, least?: number) => string;
    readonly fontFamily?: string;
    /** The bars this pane is showing, needed only by the regression tool. Omitted when unused. */
    readonly bars?: readonly Bar[];
    /** The chart's bars read in place, by index: what a forecast is judged on. Never copied per frame. */
    readonly series?: BarSource;
    /** Which of `series` a time falls on; absent, the projection's bar index. */
    readonly seriesIndex?: (time: number) => number;
    /** A fixed-range volume profile's rows; the chart computes and keeps them. Omitted when unused. */
    readonly profileOf?: (drawing: Drawing) => VolumeProfile | null;
}

/** How far across its range a fixed-range profile's busiest row reaches. */
const FIXED_PROFILE_WIDTH = 0.4;

const DEFAULT_HANDLE_COLOR = '#F9FAFB';
const DEFAULT_LABEL_COLOR = '#9CA3AF';

/** Chữ mà công cụ tự chọn màu: đọc được ở nền nào cũng vậy. */
const TEXT_CONTRAST = 4.5;

/** Words in a drawing's own colour may stand on its 12% tint, which costs them about a fifth. */
const WORD_CONTRAST = 5.3;

/** Tint applied to a filled shape, relative to its stroke opacity. */
const FILL_ALPHA = 0.12;

interface Point {
    readonly x: number;
    readonly y: number;
}

function toPixels(anchor: DrawingAnchor, projection: DrawingProjection): Point {
    return { x: projection.timeToX(anchor.time), y: projection.priceToY(anchor.price) };
}

/** Push a point far enough along a direction to leave the pane; the clip trims it to the rect. */
function project(from: Point, through: Point, rect: Rect, sign = 1): Point {
    const dx = through.x - from.x;
    const dy = through.y - from.y;
    const length = Math.hypot(dx, dy);
    if (length === 0) return through;

    const reach = reachOutOf(from, rect) * sign;
    return { x: from.x + (dx / length) * reach, y: from.y + (dy / length) * reach };
}

function strokeSegment(ctx: CanvasRenderingContext2D, from: Point, to: Point): void {
    ctx.beginPath();
    ctx.moveTo(from.x, from.y);
    ctx.lineTo(to.x, to.y);
    ctx.stroke();
}

/** A filled triangle at `tip`, pointing away from `from`. */
function arrowHead(ctx: CanvasRenderingContext2D, from: Point, tip: Point, size: number): void {
    const angle = Math.atan2(tip.y - from.y, tip.x - from.x);
    const spread = Math.PI / 7;

    ctx.beginPath();
    ctx.moveTo(tip.x, tip.y);
    ctx.lineTo(tip.x - size * Math.cos(angle - spread), tip.y - size * Math.sin(angle - spread));
    ctx.lineTo(tip.x - size * Math.cos(angle + spread), tip.y - size * Math.sin(angle + spread));
    ctx.closePath();
    ctx.fill();
}

/**
 * What a drawing writes in its own colour, in the light theme dark enough to read: the default blue
 * is a fine line on white but 2.5:1 as text. The dark theme shows every colour as picked.
 */
function wordColor({ ink, theme }: DrawingRenderArgs, color: string): string {
    return theme === 'light' && ink ? ink(color, WORD_CONTRAST) : color;
}

function levelLabel(level: number, price: number, locale: string): string {
    const format = numberFormat(locale, { maximumFractionDigits: 2 });
    return `${(level * 100).toFixed(1)}%  ${format.format(price)}`;
}

function drawOne(ctx: CanvasRenderingContext2D, drawing: Drawing, args: DrawingRenderArgs): void {
    const { projection, rect, locale, ink = (color: string) => color } = args;
    const hovered = drawing.id === args.hoveredId && drawing.id !== args.selectedId;
    const points = drawing.anchors.map((anchor) => toPixels(anchor, projection));
    const first = points[0]!;
    const style = drawing.style;
    const font = noteFont(style, args.fontFamily ?? DEFAULT_FONT_FAMILY);

    ctx.globalAlpha = style.opacity;
    ctx.lineWidth = hovered ? style.lineWidth + HOVER_WIDTH_BOOST : style.lineWidth;
    const words = wordColor(args, style.color);
    ctx.strokeStyle = style.color;
    ctx.fillStyle = style.color;
    ctx.lineWidth = style.lineWidth;
    ctx.setLineDash(dashPattern(style.lineStyle, style.lineWidth));

    switch (drawing.kind) {
        case 'horizontal':
            strokeSegment(ctx, { x: rect.x, y: first.y }, { x: rect.x + rect.width, y: first.y });
            return;

        case 'crossLine':
            strokeSegment(ctx, { x: rect.x, y: first.y }, { x: rect.x + rect.width, y: first.y });
            strokeSegment(ctx, { x: first.x, y: rect.y }, { x: first.x, y: rect.y + rect.height });
            return;

        case 'path':
        case 'freehand': {
            ctx.beginPath();
            ctx.moveTo(first.x, first.y);
            for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
            ctx.stroke();
            return;
        }

        // One path, so where the stroke crosses itself it is not painted twice
        // darker; round ends and joins, as a marker pen leaves them.
        case 'highlighter': {
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            ctx.moveTo(first.x, first.y);
            for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
            ctx.stroke();
            ctx.lineCap = 'butt';
            ctx.lineJoin = 'miter';
            return;
        }

        // Draws the pattern's turning points joined, labelled with its own names.
        case 'elliottImpulse':
        case 'elliottCorrection':
        case 'elliottTriangle':
        case 'elliottCombination':
        case 'harmonicABCD':
        case 'harmonicXABCD':
        case 'harmonicThreeDrives': {
            ctx.beginPath();
            ctx.moveTo(first.x, first.y);
            for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
            ctx.stroke();

            const labels = TURNING_POINT_LABELS[drawing.kind] ?? [];
            ctx.font = font;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.setLineDash([]);
            ctx.fillStyle = words;
            points.forEach((point, index) => {
                ctx.fillText(labels[index] ?? '', point.x, point.y - 6);
            });
            return;
        }

        // Two triangles, XAB and BCD, tinted; its legs; dashed X-B and X-C
        // with AB/XA and XC/XA at their middles, dashed B-D closing BCD, and
        // CD/XC on the C-D leg it measures.
        case 'cypherPattern': {
            const [x, a, b, c, d] = points as [Point, Point, Point, Point, Point];
            if (style.fill) {
                ctx.globalAlpha = style.opacity * FILL_ALPHA;
                for (const corners of [
                    [x, a, b],
                    [b, c, d],
                ]) {
                    ctx.beginPath();
                    ctx.moveTo(corners[0]!.x, corners[0]!.y);
                    ctx.lineTo(corners[1]!.x, corners[1]!.y);
                    ctx.lineTo(corners[2]!.x, corners[2]!.y);
                    ctx.closePath();
                    ctx.fill();
                }
                ctx.globalAlpha = style.opacity;
            }
            ctx.beginPath();
            ctx.moveTo(first.x, first.y);
            for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
            ctx.stroke();

            const ratios = cypherRatios(drawing.anchors);
            const format = numberFormat(locale, { maximumFractionDigits: 3 });
            ctx.font = font;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.setLineDash(dashPattern('dashed', style.lineWidth));
            strokeSegment(ctx, x, b);
            strokeSegment(ctx, x, c);
            strokeSegment(ctx, b, d);
            ctx.setLineDash([]);
            ctx.fillStyle = words;
            for (const [from, to, ratio] of [
                [x, b, ratios.ab],
                [x, c, ratios.xc],
                [c, d, ratios.cd],
            ] as const) {
                if (ratio !== null) {
                    ctx.fillText(format.format(ratio), (from.x + to.x) / 2, (from.y + to.y) / 2);
                }
            }

            ctx.textBaseline = 'bottom';
            points.forEach((point, index) => {
                ctx.fillText(TURNING_POINT_LABELS.cypherPattern![index]!, point.x, point.y - 6);
            });
            return;
        }

        // The zigzag A-B-C-D between its two sides, dashed from A and B to
        // where they meet (or to C and D when they do not), the inside tinted.
        case 'trianglePattern': {
            const [[a, endA], [b, endB]] = triangleSides(points);
            if (style.fill) {
                ctx.globalAlpha = style.opacity * FILL_ALPHA;
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(endA.x, endA.y);
                ctx.lineTo(endB.x, endB.y);
                ctx.lineTo(b.x, b.y);
                ctx.closePath();
                ctx.fill();
                ctx.globalAlpha = style.opacity;
            }
            ctx.beginPath();
            ctx.moveTo(first.x, first.y);
            for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
            ctx.stroke();
            ctx.setLineDash(dashPattern('dashed', style.lineWidth));
            strokeSegment(ctx, a, endA);
            strokeSegment(ctx, b, endB);
            ctx.setLineDash([]);

            ctx.font = font;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.fillStyle = words;
            points.forEach((point, index) => {
                ctx.fillText(TURNING_POINT_LABELS.trianglePattern![index]!, point.x, point.y - 6);
            });
            return;
        }

        // Same as the other labelled paths, plus a dashed neckline between points 2 and 6.
        case 'harmonicHeadShoulders': {
            ctx.beginPath();
            ctx.moveTo(first.x, first.y);
            for (const point of points.slice(1)) ctx.lineTo(point.x, point.y);
            ctx.stroke();

            const neckline = points[1]!;
            const neckEnd = points[5]!;
            ctx.setLineDash(dashPattern('dashed', style.lineWidth));
            strokeSegment(ctx, neckline, neckEnd);
            ctx.setLineDash([]);

            const labels = TURNING_POINT_LABELS[drawing.kind] ?? [];
            ctx.font = font;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.fillStyle = words;
            points.forEach((point, index) => {
                ctx.fillText(labels[index] ?? '', point.x, point.y - 6);
            });
            return;
        }

        case 'infoLine': {
            const [from, to] = drawing.anchors as [DrawingAnchor, DrawingAnchor];
            const end = points[1]!;
            strokeSegment(ctx, ...trendSegment(first, end, style, rect));
            drawLineOptions(ctx, drawing, first, end, args, font);

            // Mid-line, because that is where the eye is while the gesture is
            // still happening.
            ctx.font = font;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.setLineDash([]);
            ctx.fillStyle = words;
            ctx.fillText(
                infoLineReadout(from, to, projection, locale),
                (first.x + end.x) / 2,
                Math.min(first.y, end.y) - 4,
            );
            return;
        }

        case 'horizontalChannel': {
            // Two horizontal levels: prices from the first and third anchors, span from the first two.
            const end = points[1]!;
            const other = points[2]!;
            const left = Math.min(first.x, end.x);
            const right = Math.max(first.x, end.x);

            strokeSegment(ctx, { x: left, y: first.y }, { x: right, y: first.y });
            strokeSegment(ctx, { x: left, y: other.y }, { x: right, y: other.y });

            if (style.fill) {
                ctx.globalAlpha = style.opacity * FILL_ALPHA;
                ctx.fillRect(
                    left,
                    Math.min(first.y, other.y),
                    right - left,
                    Math.abs(other.y - first.y),
                );
                ctx.globalAlpha = style.opacity;
            }
            return;
        }

        case 'barsPattern': {
            // The copied bars, spread evenly from one corner's time to the
            // other's, their highest high on the first corner's price and their
            // lowest low on the second's: stretched or squeezed with the box, and
            // upside down if its corners are swapped. Mapped in price and drawn
            // through the scale, so on a log scale the copy still lands on its
            // originals. OHLC bars, in one colour.
            const [a, b] = points as [Point, Point];
            const bars = drawing.pattern ?? [];
            if (bars.length === 0) {
                ctx.setLineDash(dashPattern('dashed', style.lineWidth));
                ctx.strokeRect(
                    Math.min(a.x, b.x),
                    Math.min(a.y, b.y),
                    Math.abs(b.x - a.x),
                    Math.abs(b.y - a.y),
                );
                return;
            }
            const high = Math.max(...bars.map((bar) => bar.high));
            const low = Math.min(...bars.map((bar) => bar.low));
            const [top, bottom] = [drawing.anchors[0]!.price, drawing.anchors[1]!.price];
            const yOf = (price: number): number =>
                projection.priceToY(
                    high === low
                        ? (top + bottom) / 2
                        : top + ((bottom - top) * (high - price)) / (high - low),
                );
            const step = bars.length === 1 ? 0 : (b.x - a.x) / (bars.length - 1);
            const tick = Math.max(1, Math.min(4, Math.abs(step) * 0.35));
            ctx.setLineDash([]);
            ctx.beginPath();
            bars.forEach((bar, index) => {
                const x = bars.length === 1 ? (a.x + b.x) / 2 : a.x + step * index;
                ctx.moveTo(x, yOf(bar.high));
                ctx.lineTo(x, yOf(bar.low));
                ctx.moveTo(x - tick, yOf(bar.open));
                ctx.lineTo(x, yOf(bar.open));
                ctx.moveTo(x, yOf(bar.close));
                ctx.lineTo(x + tick, yOf(bar.close));
            });
            ctx.stroke();
            return;
        }

        case 'forecast': {
            // The call: a line from the source bar's close to the target, a dot
            // where it was made, a ring where it aims, and above the target its
            // move, ticked or crossed once the market has answered it.
            const [from, to] = drawing.anchors as [DrawingAnchor, DrawingAnchor];
            const target = points[1]!;
            strokeSegment(ctx, first, target);
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.arc(first.x, first.y, 3, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(target.x, target.y, 4, 0, Math.PI * 2);
            ctx.stroke();

            const outcome = forecastOutcome(
                from,
                to,
                args.series ?? [],
                args.seriesIndex === undefined ? projection : { timeToIndex: args.seriesIndex },
            );
            const mark = outcome === 'success' ? '✓ ' : outcome === 'failure' ? '✗ ' : '';
            ctx.fillStyle =
                outcome === 'success'
                    ? ink(REWARD_COLOR, TEXT_CONTRAST)
                    : outcome === 'failure'
                      ? ink(RISK_COLOR, TEXT_CONTRAST)
                      : words;
            ctx.font = font;
            ctx.textAlign = 'center';
            ctx.textBaseline = to.price >= from.price ? 'bottom' : 'top';
            ctx.fillText(
                mark + infoLineReadout(from, to, projection, locale),
                target.x,
                target.y + (to.price >= from.price ? -8 : 8),
            );
            return;
        }

        case 'priceRange':
        case 'dateRange':
        case 'dateAndPriceRange': {
            const [from, to] = drawing.anchors as [DrawingAnchor, DrawingAnchor];
            const end = points[1]!;
            const left = Math.min(first.x, end.x);
            const right = Math.max(first.x, end.x);
            const top = Math.min(first.y, end.y);
            const bottom = Math.max(first.y, end.y);

            ctx.strokeRect(left, top, right - left, bottom - top);
            if (style.fill) {
                ctx.globalAlpha = style.opacity * FILL_ALPHA;
                ctx.fillRect(left, top, right - left, bottom - top);
                ctx.globalAlpha = style.opacity;
            }

            ctx.font = font;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.setLineDash([]);
            ctx.fillStyle = words;
            ctx.fillText(
                rangeReadout(drawing.kind, from, to, projection, locale),
                (left + right) / 2,
                top - 4,
            );
            return;
        }

        case 'longPosition':
        case 'shortPosition': {
            const [entry, stop, target] = drawing.anchors as [
                DrawingAnchor,
                DrawingAnchor,
                DrawingAnchor,
            ];
            const entryY = first.y;
            const stopY = points[1]!.y;
            const targetY = points[2]!.y;

            // Fixed width from the entry; the horizontal extent is just framing.
            const left = first.x;
            const right = left + POSITION_WIDTH;

            ctx.globalAlpha = style.opacity * FILL_ALPHA;
            ctx.fillStyle = RISK_COLOR;
            ctx.fillRect(left, Math.min(entryY, stopY), POSITION_WIDTH, Math.abs(stopY - entryY));
            ctx.fillStyle = REWARD_COLOR;
            ctx.fillRect(
                left,
                Math.min(entryY, targetY),
                POSITION_WIDTH,
                Math.abs(targetY - entryY),
            );
            ctx.globalAlpha = style.opacity;

            ctx.fillStyle = style.color;
            ctx.setLineDash([]);
            strokeSegment(ctx, { x: left, y: entryY }, { x: right, y: entryY });

            const readout = positionReadout(entry, stop, target);
            ctx.font = font;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'bottom';
            ctx.fillStyle = words;
            ctx.fillText(
                readout.ratio === null
                    ? '—'
                    : `1 : ${numberFormat(locale, { maximumFractionDigits: 2 }).format(readout.ratio)}`,
                left + 4,
                entryY - 4,
            );
            return;
        }

        case 'note':
        case 'signpost': {
            const text = drawing.text ?? '';
            ctx.setLineDash([]);
            ctx.font = font;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';

            // A stem, so the note points at the bar it is about rather than
            // floating near it.
            strokeSegment(ctx, first, { x: first.x, y: first.y - NOTE_STEM });
            noteText(ctx, text, first.x + 4, first.y - NOTE_STEM, drawing);
            return;
        }

        case 'priceNote': {
            ctx.setLineDash([]);
            ctx.font = font;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            const price = drawing.anchors[0]!.price;
            const shown =
                drawing.text ?? numberFormat(locale, { maximumFractionDigits: 2 }).format(price);
            strokeSegment(ctx, { x: rect.x, y: first.y }, { x: rect.x + rect.width, y: first.y });
            noteText(ctx, shown, first.x + 4, first.y - 8, drawing);
            return;
        }

        case 'flag': {
            ctx.setLineDash([]);
            strokeSegment(ctx, first, { x: first.x, y: first.y - FLAG_HEIGHT });
            ctx.beginPath();
            ctx.moveTo(first.x, first.y - FLAG_HEIGHT);
            ctx.lineTo(first.x + FLAG_WIDTH, first.y - FLAG_HEIGHT + FLAG_HEIGHT / 3);
            ctx.lineTo(first.x, first.y - FLAG_HEIGHT + (2 * FLAG_HEIGHT) / 3);
            ctx.closePath();
            ctx.fill();
            return;
        }

        // A single glyph centered on the bar it marks.
        case 'stamp': {
            ctx.setLineDash([]);
            ctx.font = `${STAMP_SIZE}px ${args.fontFamily ?? DEFAULT_FONT_FAMILY}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(drawing.text ?? '★', first.x, first.y);
            return;
        }

        case 'horizontalRay':
            // Runs forward only, from where it was placed.
            strokeSegment(ctx, first, { x: rect.x + rect.width, y: first.y });
            return;

        case 'vertical':
            strokeSegment(ctx, { x: first.x, y: rect.y }, { x: first.x, y: rect.y + rect.height });
            return;

        case 'trendline':
            strokeSegment(ctx, ...trendSegment(first, points[1]!, style, rect));
            drawLineOptions(ctx, drawing, first, points[1]!, args, font);
            return;

        case 'trendAngle': {
            const end = points[1]!;
            strokeSegment(ctx, ...trendSegment(first, end, style, rect));
            drawLineOptions(ctx, drawing, first, end, args, font);

            ctx.font = font;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.setLineDash([]);
            ctx.fillStyle = words;
            ctx.fillText(
                `${numberFormat(locale, {}).format(angleDegrees(first, end))}°`,
                (first.x + end.x) / 2,
                Math.min(first.y, end.y) - 4,
            );
            return;
        }

        case 'ray':
            strokeSegment(ctx, first, project(first, points[1]!, rect));
            return;

        case 'extended':
            strokeSegment(
                ctx,
                project(first, points[1]!, rect, -1),
                project(first, points[1]!, rect),
            );
            return;

        case 'arrow': {
            const tip = points[1]!;
            strokeSegment(ctx, first, tip);
            ctx.setLineDash([]);
            arrowHead(ctx, first, tip, Math.max(8, style.lineWidth * 5));
            return;
        }

        case 'parallelChannel': {
            // Two parallels through the first two anchors, offset to the third.
            const [a, b, c] = points as [Point, Point, Point];
            const offsetX = c.x - b.x;
            const offsetY = c.y - b.y;

            strokeSegment(ctx, a, b);
            strokeSegment(
                ctx,
                { x: a.x + offsetX, y: a.y + offsetY },
                { x: b.x + offsetX, y: b.y + offsetY },
            );

            if (style.fill) {
                ctx.globalAlpha = style.opacity * FILL_ALPHA;
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
                ctx.lineTo(b.x + offsetX, b.y + offsetY);
                ctx.lineTo(a.x + offsetX, a.y + offsetY);
                ctx.closePath();
                ctx.fill();
                ctx.globalAlpha = style.opacity;
            }
            return;
        }

        case 'disjointChannel': {
            // Two independent lines, each on its own pair of anchors.
            const [a, b, c, d] = points as [Point, Point, Point, Point];

            strokeSegment(ctx, a, b);
            strokeSegment(ctx, c, d);

            if (style.fill) {
                ctx.globalAlpha = style.opacity * FILL_ALPHA;
                ctx.beginPath();
                ctx.moveTo(a.x, a.y);
                ctx.lineTo(b.x, b.y);
                ctx.lineTo(d.x, d.y);
                ctx.lineTo(c.x, c.y);
                ctx.closePath();
                ctx.fill();
                ctx.globalAlpha = style.opacity;
            }
            return;
        }

        case 'rectangle': {
            const second = points[1]!;
            const x = Math.min(first.x, second.x);
            const y = Math.min(first.y, second.y);
            const width = Math.abs(second.x - first.x);
            const height = Math.abs(second.y - first.y);

            // Filled then stroked as one path.
            ctx.beginPath();
            ctx.rect(x, y, width, height);
            if (style.fill) {
                ctx.globalAlpha = style.opacity * FILL_ALPHA;
                ctx.fill();
                ctx.globalAlpha = style.opacity;
            }
            ctx.stroke();
            return;
        }

        case 'ellipse': {
            const second = points[1]!;
            const cx = (first.x + second.x) / 2;
            const cy = (first.y + second.y) / 2;
            const rx = Math.abs(second.x - first.x) / 2;
            const ry = Math.abs(second.y - first.y) / 2;

            if (style.fill) {
                ctx.globalAlpha = style.opacity * FILL_ALPHA;
                ctx.beginPath();
                ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = style.opacity;
            }
            ctx.beginPath();
            ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
            ctx.stroke();
            return;
        }

        case 'circle': {
            ctx.beginPath();
            ctx.arc(first.x, first.y, circleRadius(points), 0, Math.PI * 2);
            if (style.fill) {
                ctx.globalAlpha = style.opacity * FILL_ALPHA;
                ctx.fill();
                ctx.globalAlpha = style.opacity;
            }
            ctx.stroke();
            return;
        }

        case 'fib': {
            const second = points[1]!;
            const span = second.y - first.y;
            const priceSpan = drawing.anchors[1]!.price - drawing.anchors[0]!.price;
            const left = Math.min(first.x, second.x);
            const right = Math.max(first.x, second.x);

            ctx.font = font;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'bottom';

            for (const level of levelsFor(drawing)) {
                if (!level.visible) continue;

                const y = first.y + span * level.ratio;
                // Use the level's own colour if set, falling back to the drawing's.
                if (level.color !== undefined) ctx.strokeStyle = ink(level.color);
                strokeSegment(ctx, { x: left, y }, { x: right, y });
                ctx.strokeStyle = style.color;

                ctx.fillStyle =
                    level.color === undefined
                        ? (args.labelColor ?? ink(DEFAULT_LABEL_COLOR, TEXT_CONTRAST))
                        : ink(level.color);
                ctx.fillText(
                    level.label ??
                        levelLabel(
                            level.ratio,
                            drawing.anchors[0]!.price + priceSpan * level.ratio,
                            locale,
                        ),
                    left + 4,
                    y - 2,
                );
                ctx.fillStyle = style.color;
            }
            return;
        }

        case 'fibExtension': {
            // Levels of the first leg, projected from the third anchor.
            const [a, b, c] = drawing.anchors as [DrawingAnchor, DrawingAnchor, DrawingAnchor];
            const legPrice = b.price - a.price;
            const originY = projection.priceToY(c.price);
            const left = Math.min(points[0]!.x, points[2]!.x);
            const right = Math.max(points[1]!.x, points[2]!.x);

            ctx.font = font;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'bottom';

            for (const level of levelsFor(drawing)) {
                if (!level.visible) continue;

                const price = c.price + legPrice * level.ratio;
                const y = projection.priceToY(price);
                if (level.color !== undefined) ctx.strokeStyle = ink(level.color);
                strokeSegment(ctx, { x: left, y }, { x: right, y });
                ctx.strokeStyle = style.color;

                ctx.fillStyle =
                    level.color === undefined
                        ? (args.labelColor ?? ink(DEFAULT_LABEL_COLOR, TEXT_CONTRAST))
                        : ink(level.color);
                ctx.fillText(
                    level.label ?? levelLabel(level.ratio, price, locale),
                    left + 4,
                    y - 2,
                );
                ctx.fillStyle = style.color;
            }
            void originY;
            return;
        }

        case 'fibChannel': {
            // Same two boundaries as a parallel channel, plus fib-ratio lines between them.
            const [a, b, c] = points as [Point, Point, Point];
            const offsetX = c.x - b.x;
            const offsetY = c.y - b.y;

            strokeSegment(ctx, a, b);
            strokeSegment(
                ctx,
                { x: a.x + offsetX, y: a.y + offsetY },
                { x: b.x + offsetX, y: b.y + offsetY },
            );

            ctx.font = font;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'bottom';

            const priceSpan = drawing.anchors[2]!.price - drawing.anchors[1]!.price;

            for (const level of levelsFor(drawing)) {
                if (!level.visible) continue;

                const from = { x: a.x + offsetX * level.ratio, y: a.y + offsetY * level.ratio };
                const to = { x: b.x + offsetX * level.ratio, y: b.y + offsetY * level.ratio };

                if (level.color !== undefined) ctx.strokeStyle = ink(level.color);
                strokeSegment(ctx, from, to);
                ctx.strokeStyle = style.color;

                ctx.fillStyle =
                    level.color === undefined
                        ? (args.labelColor ?? ink(DEFAULT_LABEL_COLOR, TEXT_CONTRAST))
                        : ink(level.color);
                ctx.fillText(
                    level.label ??
                        levelLabel(
                            level.ratio,
                            drawing.anchors[1]!.price + priceSpan * level.ratio,
                            locale,
                        ),
                    Math.min(from.x, to.x) + 4,
                    from.y - 2,
                );
                ctx.fillStyle = style.color;
            }
            return;
        }

        case 'fibTimeZone': {
            // Verticals at Fibonacci multiples of the base interval between the two anchors.
            const [a, b] = points as [Point, Point];
            const unit = b.x - a.x;

            for (const multiple of fibonacciSequence(FIB_TIME_ZONE_COUNT)) {
                const x = a.x + unit * multiple;
                strokeSegment(ctx, { x, y: rect.y }, { x, y: rect.y + rect.height });
            }
            return;
        }

        case 'fibSpeedFan': {
            // A fan of lines and a set of arcs, both scaled off the span between the anchors.
            const [a, b] = points as [Point, Point];
            const radius = Math.hypot(b.x - a.x, b.y - a.y);

            for (const ratio of FIB_LEVELS) {
                if (ratio === 0) continue;

                // Fan: a line from the origin to the point that divides the
                // opposite vertical edge at this ratio.
                strokeSegment(ctx, a, { x: b.x, y: a.y + (b.y - a.y) * ratio });

                // Arc: the same ratio, read as a fraction of the distance between
                // the anchors instead of a fraction of the vertical edge.
                ctx.beginPath();
                ctx.arc(a.x, a.y, radius * ratio, 0, Math.PI * 2);
                ctx.stroke();
            }
            return;
        }

        case 'pitchfork': {
            // A median through the midpoint of anchors 2 and 3, with two parallel teeth through each.
            const [p0, p1, p2] = points as [Point, Point, Point];
            const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
            const dir = { x: mid.x - p0.x, y: mid.y - p0.y };

            strokeSegment(ctx, p0, project(p0, mid, rect));
            strokeSegment(ctx, p1, project(p1, { x: p1.x + dir.x, y: p1.y + dir.y }, rect));
            strokeSegment(ctx, p2, project(p2, { x: p2.x + dir.x, y: p2.y + dir.y }, rect));
            return;
        }

        // Same median-and-teeth shape as a plain pitchfork; only the median's start and target differ.
        case 'pitchforkSchiff':
        case 'pitchforkModifiedSchiff':
        case 'pitchforkInside': {
            const [a0, a1, a2] = points as [Point, Point, Point];
            // Schiff and modified Schiff start from the midpoint of the first two
            // anchors; "inside" reads the same three anchors from the other end,
            // starting at the last one instead of the first.
            const origin =
                drawing.kind === 'pitchforkInside'
                    ? a2
                    : { x: (a0.x + a1.x) / 2, y: (a0.y + a1.y) / 2 };
            const target =
                drawing.kind === 'pitchforkModifiedSchiff'
                    ? a2
                    : drawing.kind === 'pitchforkInside'
                      ? { x: (a0.x + a1.x) / 2, y: (a0.y + a1.y) / 2 }
                      : { x: (a1.x + a2.x) / 2, y: (a1.y + a2.y) / 2 };
            const dir = { x: target.x - origin.x, y: target.y - origin.y };

            strokeSegment(ctx, origin, project(origin, target, rect));
            strokeSegment(ctx, a1, project(a1, { x: a1.x + dir.x, y: a1.y + dir.y }, rect));
            strokeSegment(ctx, a2, project(a2, { x: a2.x + dir.x, y: a2.y + dir.y }, rect));
            return;
        }

        case 'triangle': {
            const [p0, p1, p2] = points as [Point, Point, Point];
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.lineTo(p2.x, p2.y);
            ctx.closePath();
            if (style.fill) {
                ctx.globalAlpha = style.opacity * FILL_ALPHA;
                ctx.fill();
                ctx.globalAlpha = style.opacity;
            }
            ctx.stroke();
            return;
        }

        case 'rotatedRectangle': {
            // Edge length and angle from the first two anchors; the third gives the perpendicular width.
            const [p0, p1, p2] = points as [Point, Point, Point];
            const edge = { x: p1.x - p0.x, y: p1.y - p0.y };
            const edgeLength = Math.hypot(edge.x, edge.y) || 1;
            // Unit vector perpendicular to the edge, for projecting the third anchor's offset into a width.
            const perpUnit = { x: -edge.y / edgeLength, y: edge.x / edgeLength };
            const toThird = { x: p2.x - p1.x, y: p2.y - p1.y };
            const width = toThird.x * perpUnit.x + toThird.y * perpUnit.y;
            const perp = { x: perpUnit.x * width, y: perpUnit.y * width };

            const far1 = { x: p1.x + perp.x, y: p1.y + perp.y };
            const far0 = { x: p0.x + perp.x, y: p0.y + perp.y };

            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.lineTo(far1.x, far1.y);
            ctx.lineTo(far0.x, far0.y);
            ctx.closePath();
            if (style.fill) {
                ctx.globalAlpha = style.opacity * FILL_ALPHA;
                ctx.fill();
                ctx.globalAlpha = style.opacity;
            }
            ctx.stroke();
            return;
        }

        // Bulges the chord between two anchors by a fixed fraction of its length, via a quadratic Bezier.
        case 'arc': {
            const [p0, p1] = points as [Point, Point];
            const dx = p1.x - p0.x;
            const dy = p1.y - p0.y;
            const length = Math.hypot(dx, dy) || 1;
            const perp = { x: -dy / length, y: dx / length };
            const bulge = length * ARC_SAGITTA_RATIO;
            const mid = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
            const peak = { x: mid.x + perp.x * bulge, y: mid.y + perp.y * bulge };
            // B(0.5) = 0.25 p0 + 0.5 control + 0.25 p1 = peak, solved for control.
            const control = { x: 2 * peak.x - mid.x, y: 2 * peak.y - mid.y };

            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.quadraticCurveTo(control.x, control.y, p1.x, p1.y);
            ctx.stroke();
            return;
        }

        // Two endpoints and one control point, passed straight to Canvas.
        case 'curve': {
            const [p0, control, p1] = points as [Point, Point, Point];
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.quadraticCurveTo(control.x, control.y, p1.x, p1.y);
            ctx.stroke();
            return;
        }

        // Two endpoints and two independent control points, drawn as a cubic Bezier.
        case 'doubleCurve': {
            const [p0, c1, c2, p1] = points as [Point, Point, Point, Point];
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, p1.x, p1.y);
            ctx.stroke();
            return;
        }

        case 'gannFan': {
            // A fan from the first anchor, each line's rise scaled against the 1x1 line to the second anchor.
            const [a, b] = points as [Point, Point];
            const dx = b.x - a.x;
            const dy = b.y - a.y;

            for (const ratio of gannRatios(drawing)) {
                const through = { x: a.x + dx, y: a.y + dy * ratio };
                strokeSegment(ctx, a, project(a, through, rect));
            }
            return;
        }

        // Rectangle between the two anchors, gridded at eighths, plus both diagonals.
        case 'gannBox': {
            const [a, b] = points as [Point, Point];
            const left = Math.min(a.x, b.x);
            const right = Math.max(a.x, b.x);
            const top = Math.min(a.y, b.y);
            const bottom = Math.max(a.y, b.y);

            for (const level of GANN_BOX_LEVELS) {
                const x = left + (right - left) * level;
                strokeSegment(ctx, { x, y: top }, { x, y: bottom });
                const y = top + (bottom - top) * level;
                strokeSegment(ctx, { x: left, y }, { x: right, y });
            }
            strokeSegment(ctx, { x: left, y: top }, { x: right, y: bottom });
            strokeSegment(ctx, { x: left, y: bottom }, { x: right, y: top });
            return;
        }

        // Same rectangle as a Gann box, gridded into equal squares sized off the shorter side.
        case 'gannSquare': {
            const [a, b] = points as [Point, Point];
            const left = Math.min(a.x, b.x);
            const right = Math.max(a.x, b.x);
            const top = Math.min(a.y, b.y);
            const bottom = Math.max(a.y, b.y);
            const cell = Math.min(right - left, bottom - top) / GANN_SQUARE_DIVISIONS || 1;

            for (let x = left; x <= right + 1e-6; x += cell) {
                strokeSegment(ctx, { x, y: top }, { x, y: bottom });
            }
            for (let y = top; y <= bottom + 1e-6; y += cell) {
                strokeSegment(ctx, { x: left, y }, { x: right, y });
            }
            return;
        }

        // One anchor, rays at the classic Gann angles, mirrored above and below.
        case 'gannAngles': {
            const [a] = points as [Point];
            for (const ratio of gannRatios(drawing)) {
                strokeSegment(ctx, a, project(a, { x: a.x + 1, y: a.y + ratio }, rect));
                strokeSegment(ctx, a, project(a, { x: a.x + 1, y: a.y - ratio }, rect));
            }
            return;
        }

        case 'regressionTrend': {
            // A least-squares fit over the closes between the two anchors, not the raw anchor prices.
            const bars = args.bars ?? [];

            const fromIndex = Math.round(projection.timeToIndex(drawing.anchors[0]!.time));
            const toIndex = Math.round(projection.timeToIndex(drawing.anchors[1]!.time));
            const fit = regressionLine(bars, fromIndex, toIndex);
            if (fit === null) return;

            // Keep the anchors' x pixels; only their y (price) comes from the fit.
            const left = points[0]!;
            const right = points[1]!;
            const leftY = projection.priceToY(fit.valueAt(fromIndex));
            const rightY = projection.priceToY(fit.valueAt(toIndex));

            strokeSegment(ctx, { x: left.x, y: leftY }, { x: right.x, y: rightY });

            // The channel: one standard deviation either side, dashed so the fit
            // itself stays the one solid line.
            if (fit.stdev > 0) {
                ctx.setLineDash(dashPattern('dashed', style.lineWidth));
                ctx.globalAlpha = style.opacity * 0.7;

                const band = (x: number, price: number, sign: number): Point => ({
                    x,
                    y: projection.priceToY(price + sign * fit.stdev),
                });

                strokeSegment(
                    ctx,
                    band(left.x, fit.valueAt(fromIndex), 1),
                    band(right.x, fit.valueAt(toIndex), 1),
                );
                strokeSegment(
                    ctx,
                    band(left.x, fit.valueAt(fromIndex), -1),
                    band(right.x, fit.valueAt(toIndex), -1),
                );
                ctx.globalAlpha = style.opacity;
            }
            return;
        }

        case 'fixedRangeVolumeProfile': {
            // The range it reads, as a box between the anchors, then the volume
            // traded in it growing from its left edge.
            const [a, b] = points as [Point, Point];
            const left = Math.min(a.x, b.x);
            const right = Math.max(a.x, b.x);
            const top = Math.min(a.y, b.y);
            const bottom = Math.max(a.y, b.y);
            ctx.globalAlpha = style.opacity * 0.5;
            ctx.strokeRect(left, top, right - left, bottom - top);
            if (style.fill) {
                ctx.globalAlpha = style.opacity * FILL_ALPHA * 0.5;
                ctx.fillRect(left, top, right - left, bottom - top);
            }
            ctx.globalAlpha = style.opacity;

            const profile = args.profileOf?.(drawing) ?? null;
            if (profile === null) return;
            // Placed and moved, the box sits on the rows' edges; a forming bar or a
            // new row count can still move them, and the box stays what bounds it.
            // A pixel of slack, so a VAH or VAL on the box's own edge still shows.
            ctx.save();
            ctx.beginPath();
            ctx.rect(left - 1, top - 1, right - left + 2, bottom - top + 2);
            ctx.clip();
            drawVolumeProfile(ctx, profile, {
                priceToY: projection.priceToY,
                edge: left,
                direction: 1,
                length: (right - left) * FIXED_PROFILE_WIDTH,
                lineFrom: left,
                lineTo: right,
                colors: { ...profileColors(args.theme ?? 'dark'), valueArea: style.color },
                lineWidth: style.lineWidth,
            });
            ctx.restore();
            return;
        }

        case 'projection': {
            // Replays the move between the first two anchors, starting from the third.
            const [p0, p1, p2] = points as [Point, Point, Point];
            const move = { x: p1.x - p0.x, y: p1.y - p0.y };

            strokeSegment(ctx, p0, p1);
            ctx.setLineDash(dashPattern('dashed', style.lineWidth));
            strokeSegment(ctx, p2, { x: p2.x + move.x, y: p2.y + move.y });
            return;
        }

        case 'text': {
            const text = drawing.text ?? '';
            // An empty note draws nothing rather than an invisible click target the
            // user cannot see but can still hit.
            if (text === '') return;
            ctx.font = font;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'bottom';
            noteText(ctx, text, first.x, first.y, drawing);
            return;
        }

        case 'callout': {
            const tip = points[0]!;
            const box = points[1]!;
            const text = drawing.text ?? '';

            // Pointer line is drawn even for an empty callout, since it shows which bar the note is about.
            strokeSegment(ctx, tip, box);

            if (text === '') return;

            ctx.font = font;
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';

            const padding = 6;
            const width = ctx.measureText(text).width + padding * 2;
            const height = style.fontSize + padding * 2;
            const left = box.x;
            const top = box.y - height / 2;

            ctx.setLineDash([]);
            if (style.fill) {
                ctx.globalAlpha = style.opacity * FILL_ALPHA * 3;
                ctx.fillRect(left, top, width, height);
                ctx.globalAlpha = style.opacity;
            }
            ctx.beginPath();
            ctx.rect(left, top, width, height);
            ctx.stroke();
            ctx.fillText(text, left + padding, box.y);
            return;
        }

        default:
            return;
    }
}

/**
 * A trend line's own options: each anchor's price, the move's stats, and the
 * analyst's text along the line. All off unless asked for (K-84).
 */
function drawLineOptions(
    ctx: CanvasRenderingContext2D,
    drawing: Drawing,
    a: Point,
    b: Point,
    args: DrawingRenderArgs,
    font: string,
): void {
    const { style } = drawing;
    const text = drawing.text ?? '';
    // The info line always shows its stats; asking again would print them twice.
    const stats = style.showStats === true && drawing.kind !== 'infoLine';
    if (style.showPriceLabels !== true && !stats && text === '') return;

    ctx.font = font;
    ctx.fillStyle = wordColor(args, style.color);
    ctx.setLineDash([]);
    const [left, right] = a.x <= b.x ? [a, b] : [b, a];

    if (style.showPriceLabels === true) {
        const format = numberFormat(args.locale, { maximumFractionDigits: 2 });
        ctx.textBaseline = 'middle';
        drawing.anchors.forEach((anchor, index) => {
            const point = index === 0 ? a : b;
            // Outside the line's own span, so the label never sits on the stroke.
            ctx.textAlign = point === left ? 'right' : 'left';
            ctx.fillText(format.format(anchor.price), point.x + (point === left ? -6 : 6), point.y);
        });
    }

    if (stats) {
        const [from, to] = drawing.anchors as [DrawingAnchor, DrawingAnchor];
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.fillText(
            infoLineReadout(from, to, args.projection, args.locale),
            (a.x + b.x) / 2,
            Math.max(a.y, b.y) + 4,
        );
    }

    if (text !== '') {
        const along = style.textAlign ?? 'middle';
        const at = along === 'start' ? left : along === 'end' ? right : midpoint(a, b);
        ctx.textAlign = along === 'start' ? 'left' : along === 'end' ? 'right' : 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(text, at.x, at.y - 4);
    }
}

/**
 * A note's words at (x, y) as the context is aligned (left, and a bottom or
 * middle baseline), with the box behind them the analyst asked for: a
 * background at its own opacity and a frame in the drawing's colour (K-90).
 */
function noteText(
    ctx: CanvasRenderingContext2D,
    text: string,
    x: number,
    y: number,
    drawing: Drawing,
): void {
    const { style } = drawing;
    const background = style.background ?? '';
    if (text !== '' && (background !== '' || style.border === true)) {
        const pad = TEXT_BOX_PADDING;
        const width = ctx.measureText(text).width + pad * 2;
        const height = style.fontSize + pad * 2;
        const top =
            (ctx.textBaseline === 'middle' ? y - style.fontSize / 2 : y - style.fontSize) - pad;
        if (background !== '') {
            ctx.globalAlpha = style.opacity * (style.backgroundOpacity ?? 1);
            ctx.fillStyle = background;
            ctx.fillRect(x - pad, top, width, height);
            ctx.globalAlpha = style.opacity;
            ctx.fillStyle = style.color;
        }
        if (style.border === true) {
            ctx.setLineDash([]);
            ctx.strokeRect(x - pad, top, width, height);
        }
    }
    ctx.fillText(text, x, y);
}

function midpoint(a: Point, b: Point): Point {
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

function drawHandles(
    ctx: CanvasRenderingContext2D,
    drawing: Drawing,
    args: DrawingRenderArgs,
): void {
    ctx.globalAlpha = 1;
    ctx.setLineDash([]);
    ctx.fillStyle = args.handleColor ?? DEFAULT_HANDLE_COLOR;
    ctx.strokeStyle = drawing.style.color;
    ctx.lineWidth = 1.5;

    for (const index of handleIndices(drawing)) {
        const point = toPixels(drawing.anchors[index]!, args.projection);
        ctx.beginPath();
        ctx.arc(point.x, point.y, args.handleRadius ?? HANDLE_RADIUS, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
    }
}

/**
 * Draw every visible drawing, then the selected one's handles.
 *
 * Insertion order is z-order, so a drawing added later lands on top — matching
 * what hit-testing picks when they overlap.
 */
export function drawDrawings(ctx: CanvasRenderingContext2D, args: DrawingRenderArgs): void {
    const { drawings, rect, selectedId, highlightedId } = args;
    if (rect.width <= 0 || rect.height <= 0) return;
    if (drawings.length === 0) return;

    ctx.save();
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();

    for (const drawing of drawings) {
        if (!drawing.visible) continue;
        drawOne(ctx, drawing, args);
    }

    // Leaving a reduced alpha set would dim whatever is drawn next.
    ctx.globalAlpha = 1;

    const selected = drawings.find((drawing) => drawing.id === selectedId);
    // Skip handles for a locked drawing — there's nothing to grab.
    if (selected !== undefined && selected.visible && !selected.locked) {
        drawHandles(ctx, selected, args);
    }
    const highlighted = drawings.find(
        (drawing) => drawing.id === highlightedId && drawing.id !== selectedId,
    );
    if (highlighted !== undefined && highlighted.visible) drawHandles(ctx, highlighted, args);

    ctx.restore();
}
