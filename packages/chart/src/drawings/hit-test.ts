import type { DrawingProjection } from './projection.js';
import {
    ARC_SAGITTA_RATIO,
    FIB_TIME_ZONE_COUNT,
    fibonacciSequence,
    gannRatios,
    handleIndices,
    STROKE_KINDS,
    type Drawing,
    type DrawingAnchor,
    type DrawingStyle,
} from './types.js';
import type { Rect } from '../types.js';

/** Pointer distance, in pixels, that still counts as touching a drawing. */
export const HIT_TOLERANCE = 6;

/** How far right of its entry a position tool stays grabbable. */
const POSITION_HIT_WIDTH = 160;

/** How far above its anchor an annotation stands. */
export const ANNOTATION_HEIGHT = 24;

/** Annotations drawn on a stem above their anchor rather than at it. */
export const STANDS_ABOVE_ANCHOR: ReadonlySet<string> = new Set(['note', 'signpost', 'flag']);

/** Radius of a selection handle as drawn for a mouse, in pixels. */
export const HANDLE_RADIUS = 5;

/** Drawn bigger under a finger, so the target can be seen around the fingertip. */
export const TOUCH_HANDLE_RADIUS = 7;

/** How near counts as touching: the body of a drawing, and one of its handles. */
export interface HitTolerance {
    /** Distance from a line or edge, in pixels. */
    readonly line: number;
    /** Distance from an anchor's centre that grabs its handle, in pixels. */
    readonly handle: number;
    /**
     * How far a press may wander and still be a click: below it a press on a
     * drawing selects without moving it, and a press with a tool armed places
     * a point rather than dragging out a shape.
     */
    readonly slop: number;
}

/** A mouse is precise to the pixel; a wide target would steal clicks meant for the bars. */
export const MOUSE_TOLERANCE: HitTolerance = {
    line: HIT_TOLERANCE,
    handle: HANDLE_RADIUS + HIT_TOLERANCE / 2,
    slop: 3,
};

/**
 * A fingertip covers ~40px and hides what it is on, so a finger 15px off a
 * handle is on it as far as its owner can tell (K-20).
 */
export const TOUCH_TOLERANCE: HitTolerance = { line: 22, handle: 20, slop: 6 };

export interface HitResult {
    readonly drawingId: string;
    /** Index of the anchor under the pointer, or null when only the body was hit. */
    readonly handle: number | null;
}

export interface Point {
    readonly x: number;
    readonly y: number;
}

export const DEFAULT_FONT_FAMILY = 'system-ui, -apple-system, sans-serif';

/** How wide a run of text is in a CSS font, as a canvas measures it. */
export type TextMeasure = (text: string, font: string) => number;

/** The font a drawing's text is written in: one string for the renderer and the measure. */
export function noteFont(style: DrawingStyle, family: string = DEFAULT_FONT_FAMILY): string {
    return `${style.italic === true ? 'italic ' : ''}${style.bold === true ? 'bold ' : ''}${style.fontSize}px ${family}`;
}

/**
 * Roughly how wide text is with nothing to measure it with: a CJK glyph is
 * a whole em, anything else about 0.6 (review M-3).
 */
function estimateWidth(text: string, size: number): number {
    let ems = 0;
    for (const char of text) ems += char.codePointAt(0)! >= 0x2e80 ? 1 : 0.6;
    return ems * size;
}

/**
 * Where a note's words lie, as two corners, from the point they hang off
 * (`first`: a text's anchor, a callout's box corner); null for every kind
 * that writes none. The renderer lays them out the same way (render.ts).
 * Measured with the chart's canvas when it gives a `measure`; estimated
 * otherwise.
 */
export function textExtent(
    drawing: Drawing,
    first: Point,
    measure?: TextMeasure,
): readonly [Point, Point] | null {
    const text =
        drawing.kind === 'priceNote' ? (drawing.text ?? '000000.00') : (drawing.text ?? '');
    if (text === '') return null;
    const size = drawing.style.fontSize;
    const width =
        measure === undefined ? estimateWidth(text, size) : measure(text, noteFont(drawing.style));
    switch (drawing.kind) {
        case 'text':
            return [
                { x: first.x, y: first.y - size },
                { x: first.x + width, y: first.y },
            ];
        case 'note':
        case 'signpost':
            return [
                { x: first.x, y: first.y - NOTE_TEXT_RISE - size / 2 },
                { x: first.x + 4 + width, y: first.y },
            ];
        case 'priceNote':
            return [
                { x: first.x, y: first.y - 8 - size / 2 },
                { x: first.x + 4 + width, y: first.y },
            ];
        case 'callout':
            return [
                { x: first.x, y: first.y - size / 2 - 6 },
                { x: first.x + width + 12, y: first.y + size / 2 + 6 },
            ];
        default:
            return null;
    }
}

/** How far above its anchor a note's text is written (the renderer's stem). */
export const NOTE_TEXT_RISE = 18;

function toPixels(anchor: DrawingAnchor, projection: DrawingProjection): Point {
    return { x: projection.timeToX(anchor.time), y: projection.priceToY(anchor.price) };
}

function distanceToSegment(point: Point, a: Point, b: Point): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;

    if (lengthSquared === 0) return Math.hypot(point.x - a.x, point.y - a.y);

    // Project onto the segment and clamp, so the distance is to the segment
    // rather than to the infinite line it lies on.
    const t = Math.max(
        0,
        Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared),
    );
    return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

/**
 * The segment a trend-family line covers: its two anchors, with an end run
 * on past the pane where `extendLeft`/`extendRight` asks (K-84). Left and
 * right are the screen's. Shared by drawing and hit-testing so what is drawn
 * is what can be grabbed.
 */
export function trendSegment(
    a: Point,
    b: Point,
    style: Pick<DrawingStyle, 'extendLeft' | 'extendRight'>,
    rect: Rect,
): [Point, Point] {
    const aIsLeft = a.x <= b.x;
    const out = (end: Point, other: Point, extend: boolean | undefined): Point => {
        const dx = end.x - other.x;
        const dy = end.y - other.y;
        const length = Math.hypot(dx, dy);
        if (extend !== true || length === 0) return end;
        const reach = reachOutOf(other, rect);
        return { x: other.x + (dx / length) * reach, y: other.y + (dy / length) * reach };
    };
    return [
        out(a, b, aIsLeft ? style.extendLeft : style.extendRight),
        out(b, a, aIsLeft ? style.extendRight : style.extendLeft),
    ];
}

/**
 * How far along any direction from `from` is sure to have left the pane:
 * its diagonal twice over, plus however far `from` already is from the
 * pane's centre. Zoomed in, an anchor sits thousands of pixels off screen,
 * and a reach of two diagonals from there ended short of the pane (I-1).
 */
export function reachOutOf(from: Point, rect: Rect): number {
    const centre = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    return (
        Math.hypot(rect.width, rect.height) * 2 + Math.hypot(from.x - centre.x, from.y - centre.y)
    );
}

/** Distance to an infinite line through two points. */
function distanceToLine(point: Point, a: Point, b: Point): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) return Math.hypot(point.x - a.x, point.y - a.y);

    const t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
    return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

/** Whether a point falls inside the box two corners describe, with tolerance. */
function withinBox(point: Point, a: Point, b: Point, reach: number): boolean {
    return (
        point.x >= Math.min(a.x, b.x) - reach &&
        point.x <= Math.max(a.x, b.x) + reach &&
        point.y >= Math.min(a.y, b.y) - reach &&
        point.y <= Math.max(a.y, b.y) + reach
    );
}

/**
 * Whether a point lies inside a closed polygon — ray casting, so it works
 * for any shape with straight sides rather than only a box.
 */
function pointInPolygon(point: Point, vertices: readonly Point[]): boolean {
    let inside = false;

    for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i, i += 1) {
        const a = vertices[i]!;
        const b = vertices[j]!;
        const crosses = a.y > point.y !== b.y > point.y;
        if (!crosses) continue;

        const atX = ((b.x - a.x) * (point.y - a.y)) / (b.y - a.y) + a.x;
        if (point.x < atX) inside = !inside;
    }

    return inside;
}

/** Distance to a ray: clamped at the origin, unbounded in the other direction. */
function distanceToRay(point: Point, origin: Point, through: Point): number {
    const dx = through.x - origin.x;
    const dy = through.y - origin.y;
    const lengthSquared = dx * dx + dy * dy;

    if (lengthSquared === 0) return Math.hypot(point.x - origin.x, point.y - origin.y);

    const t = Math.max(0, ((point.x - origin.x) * dx + (point.y - origin.y) * dy) / lengthSquared);
    return Math.hypot(point.x - (origin.x + t * dx), point.y - (origin.y + t * dy));
}

/** A circle's radius on screen: from its centre (first point) to its edge point. */
export function circleRadius(points: readonly Point[]): number {
    return Math.hypot(points[1]!.x - points[0]!.x, points[1]!.y - points[0]!.y);
}

/**
 * Where a triangle pattern's two sides meet, A through C and B through D,
 * when they meet ahead of both C and D; null when they run parallel or open
 * up (or met behind it), and the sides then end at C and D.
 */
export function triangleApex(points: readonly Point[]): Point | null {
    const [a, b, c, d] = points as [Point, Point, Point, Point];
    const r = { x: c.x - a.x, y: c.y - a.y };
    const s = { x: d.x - b.x, y: d.y - b.y };
    const cross = r.x * s.y - r.y * s.x;
    if (cross === 0) return null;
    const t = ((b.x - a.x) * s.y - (b.y - a.y) * s.x) / cross;
    const u = ((b.x - a.x) * r.y - (b.y - a.y) * r.x) / cross;
    if (!(t > 1 && u > 1)) return null;
    return { x: a.x + t * r.x, y: a.y + t * r.y };
}

/** A triangle pattern's two sides: from A and B to the apex, or to C and D. */
export function triangleSides(points: readonly Point[]): [[Point, Point], [Point, Point]] {
    const apex = triangleApex(points);
    return [
        [points[0]!, apex ?? points[2]!],
        [points[1]!, apex ?? points[3]!],
    ];
}

/** How many points a curve is sampled at for hit-testing. */
const CURVE_SAMPLES = 24;

function quadraticAt(p0: Point, control: Point, p1: Point, t: number): Point {
    const u = 1 - t;
    return {
        x: u * u * p0.x + 2 * u * t * control.x + t * t * p1.x,
        y: u * u * p0.y + 2 * u * t * control.y + t * t * p1.y,
    };
}

function cubicAt(p0: Point, c1: Point, c2: Point, p1: Point, t: number): Point {
    const u = 1 - t;
    return {
        x: u * u * u * p0.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * p1.x,
        y: u * u * u * p0.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * p1.y,
    };
}

/** Distance to a curve, sampled as a chain of straight segments. */
function distanceToCurve(point: Point, samples: readonly Point[]): number {
    let nearest = Infinity;
    for (let i = 1; i < samples.length; i += 1) {
        nearest = Math.min(nearest, distanceToSegment(point, samples[i - 1]!, samples[i]!));
    }
    return nearest;
}

function sample(curveAt: (t: number) => Point): Point[] {
    return Array.from({ length: CURVE_SAMPLES + 1 }, (_value, i) => curveAt(i / CURVE_SAMPLES));
}

function hitsBody(
    point: Point,
    drawing: Drawing,
    projection: DrawingProjection,
    rect: Rect,
    reach: number,
    measure?: TextMeasure,
): boolean {
    const points = drawing.anchors.map((anchor) => toPixels(anchor, projection));
    const first = points[0]!;

    switch (drawing.kind) {
        case 'horizontal':
            return Math.abs(point.y - first.y) <= reach;

        case 'horizontalRay':
            // Forward of its anchor only: it marks a level from a date onwards.
            return point.x >= first.x - reach && Math.abs(point.y - first.y) <= reach;

        case 'vertical':
            return Math.abs(point.x - first.x) <= reach;

        case 'trendline':
        case 'trendAngle':
        case 'infoLine':
            return (
                distanceToSegment(point, ...trendSegment(first, points[1]!, drawing.style, rect)) <=
                reach
            );

        case 'ray':
        case 'arrow':
            return distanceToRay(point, first, points[1]!) <= reach;

        case 'extended':
            return distanceToLine(point, first, points[1]!) <= reach;

        case 'parallelChannel': {
            const [a, b2, c] = points as [Point, Point, Point];
            const offsetX = c.x - b2.x;
            const offsetY = c.y - b2.y;
            const shifted = (p: Point): Point => ({ x: p.x + offsetX, y: p.y + offsetY });
            return (
                distanceToSegment(point, a, b2) <= reach ||
                distanceToSegment(point, shifted(a), shifted(b2)) <= reach
            );
        }

        case 'disjointChannel': {
            const [a, b2, c, d] = points as [Point, Point, Point, Point];
            return (
                distanceToSegment(point, a, b2) <= reach || distanceToSegment(point, c, d) <= reach
            );
        }

        // Either arm: the tool marks a moment and a level, and a reader
        // reaching for it aims at whichever line is nearer.
        case 'crossLine':
            return Math.abs(point.y - first.y) <= reach || Math.abs(point.x - first.x) <= reach;

        // Any segment. A tool that tested only the first and last anchors would
        // miss everything a reader actually drew.
        case 'path':
        case 'freehand':
        case 'elliottImpulse':
        case 'elliottCorrection':
        case 'elliottTriangle':
        case 'elliottCombination':
        case 'harmonicABCD':
        case 'harmonicXABCD':
        case 'harmonicThreeDrives': {
            for (let index = 1; index < points.length; index += 1) {
                if (distanceToSegment(point, points[index - 1]!, points[index]!) <= reach) {
                    return true;
                }
            }
            return false;
        }

        // Anywhere on the band it paints: a highlighter is grabbed by its ink.
        case 'highlighter': {
            const ink = reach + drawing.style.lineWidth / 2;
            for (let index = 1; index < points.length; index += 1) {
                if (distanceToSegment(point, points[index - 1]!, points[index]!) <= ink)
                    return true;
            }
            return false;
        }

        // Its legs, or anywhere in either of its two tinted triangles.
        case 'cypherPattern': {
            for (let index = 1; index < points.length; index += 1) {
                if (distanceToSegment(point, points[index - 1]!, points[index]!) <= reach)
                    return true;
            }
            return (
                pointInPolygon(point, points.slice(0, 3)) || pointInPolygon(point, points.slice(2))
            );
        }

        // Its zigzag, or either side out to the apex.
        case 'trianglePattern': {
            for (let index = 1; index < points.length; index += 1) {
                if (distanceToSegment(point, points[index - 1]!, points[index]!) <= reach)
                    return true;
            }
            return triangleSides(points).some(
                ([from, to]) => distanceToSegment(point, from, to) <= reach,
            );
        }

        // The same path as every other harmonic tool, plus the neckline between
        // points 2 and 6.
        case 'harmonicHeadShoulders': {
            for (let index = 1; index < points.length; index += 1) {
                if (distanceToSegment(point, points[index - 1]!, points[index]!) <= reach) {
                    return true;
                }
            }
            return distanceToSegment(point, points[1]!, points[5]!) <= reach;
        }

        case 'horizontalChannel': {
            const [a, b2, c] = points as [Point, Point, Point];
            const left = Math.min(a.x, b2.x) - reach;
            const right = Math.max(a.x, b2.x) + reach;
            if (point.x < left || point.x > right) return false;
            return Math.abs(point.y - a.y) <= reach || Math.abs(point.y - c.y) <= reach;
        }

        case 'longPosition':
        case 'shortPosition': {
            // The bands are the tool: an analyst grabs the block, not the one-pixel
            // entry line through the middle of it.
            const top = Math.min(points[0]!.y, points[1]!.y, points[2]!.y) - reach;
            const bottom = Math.max(points[0]!.y, points[1]!.y, points[2]!.y) + reach;
            return (
                point.x >= first.x - reach &&
                point.x <= first.x + POSITION_HIT_WIDTH &&
                point.y >= top &&
                point.y <= bottom
            );
        }

        case 'note':
        case 'signpost':
        case 'flag':
            return (
                Math.abs(point.x - first.x) <= reach * 2 &&
                point.y <= first.y + reach &&
                point.y >= first.y - ANNOTATION_HEIGHT
            );

        // Centred on the bar rather than floating above it, so the hit area is a
        // circle around the glyph rather than a box above the anchor.
        case 'stamp':
            return Math.hypot(point.x - first.x, point.y - first.y) <= ANNOTATION_HEIGHT / 2;

        case 'priceNote':
            return Math.abs(point.y - first.y) <= reach;

        case 'priceRange':
        case 'dateRange':
        case 'dateAndPriceRange':
        case 'rectangle':
        case 'ellipse':
            // The whole body is grabbable. Demanding a hit on a one-pixel outline is
            // precise and unusable.
            return withinBox(point, first, points[1]!, reach);

        // The whole disc, as an ellipse's whole box is grabbable.
        case 'circle':
            return Math.hypot(point.x - first.x, point.y - first.y) <= circleRadius(points) + reach;

        case 'callout': {
            const box = textExtent(drawing, points[1]!, measure);
            return (
                distanceToSegment(point, first, points[1]!) <= reach ||
                withinBox(
                    point,
                    points[1]!,
                    { x: points[1]!.x + 120, y: points[1]!.y + 20 },
                    reach,
                ) ||
                (box !== null && withinBox(point, box[0], box[1], reach))
            );
        }

        case 'text': {
            // The words themselves are grabbable, not only the corner they start at.
            const box = textExtent(drawing, first, measure);
            return (
                (Math.abs(point.x - first.x) <= reach * 2 &&
                    Math.abs(point.y - first.y) <= reach * 2) ||
                (box !== null && withinBox(point, box[0], box[1], reach))
            );
        }

        case 'fibExtension':
        case 'fib': {
            // The whole band between the two anchors is grabbable: the levels are
            // thin, and demanding a hit on one of seven hairlines is unusable.
            const second = points[1]!;
            const top = Math.min(first.y, second.y) - reach;
            const bottom = Math.max(first.y, second.y) + reach;
            const left = Math.min(first.x, second.x) - reach;
            const right = Math.max(first.x, second.x) + reach;
            return point.x >= left && point.x <= right && point.y >= top && point.y <= bottom;
        }

        case 'fibChannel': {
            // The whole band the two sides and their offset span, for the same
            // reason a plain fib's band is grabbable rather than its hairlines.
            const [a, b2, c] = points as [Point, Point, Point];
            const offsetX = c.x - b2.x;
            const offsetY = c.y - b2.y;
            const corners = [
                a,
                b2,
                { x: a.x + offsetX, y: a.y + offsetY },
                { x: b2.x + offsetX, y: b2.y + offsetY },
            ];
            const left = Math.min(...corners.map((p) => p.x)) - reach;
            const right = Math.max(...corners.map((p) => p.x)) + reach;
            const top = Math.min(...corners.map((p) => p.y)) - reach;
            const bottom = Math.max(...corners.map((p) => p.y)) + reach;
            return point.x >= left && point.x <= right && point.y >= top && point.y <= bottom;
        }

        case 'fibTimeZone': {
            const [a, b2] = points as [Point, Point];
            const unit = b2.x - a.x;
            return fibonacciSequence(FIB_TIME_ZONE_COUNT).some(
                (multiple) => Math.abs(point.x - (a.x + unit * multiple)) <= reach,
            );
        }

        case 'fibSpeedFan': {
            // The bounding box the two anchors span: the arcs and the fan both
            // live inside it, and a reader reaching for either lands somewhere in
            // the same rectangle.
            const [a, b2] = points as [Point, Point];
            const left = Math.min(a.x, b2.x) - reach;
            const right = Math.max(a.x, b2.x) + reach;
            const top = Math.min(a.y, b2.y) - reach;
            const bottom = Math.max(a.y, b2.y) + reach;
            return point.x >= left && point.x <= right && point.y >= top && point.y <= bottom;
        }

        case 'pitchfork': {
            const [p0, p1, p2] = points as [Point, Point, Point];
            const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
            const dir = { x: mid.x - p0.x, y: mid.y - p0.y };
            return (
                distanceToRay(point, p0, mid) <= reach ||
                distanceToRay(point, p1, { x: p1.x + dir.x, y: p1.y + dir.y }) <= reach ||
                distanceToRay(point, p2, { x: p2.x + dir.x, y: p2.y + dir.y }) <= reach
            );
        }

        // Same median-and-teeth shape as a plain pitchfork, read with a
        // different origin and target.
        case 'pitchforkSchiff':
        case 'pitchforkModifiedSchiff':
        case 'pitchforkInside': {
            const [a0, a1, a2] = points as [Point, Point, Point];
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
            return (
                distanceToRay(point, origin, target) <= reach ||
                distanceToRay(point, a1, { x: a1.x + dir.x, y: a1.y + dir.y }) <= reach ||
                distanceToRay(point, a2, { x: a2.x + dir.x, y: a2.y + dir.y }) <= reach
            );
        }

        // The whole body is grabbable, same as a plain rectangle or ellipse: a
        // one-pixel outline is precise and unusable.
        case 'triangle':
            return pointInPolygon(point, points);

        case 'rotatedRectangle': {
            const [p0, p1, p2] = points as [Point, Point, Point];
            const edge = { x: p1.x - p0.x, y: p1.y - p0.y };
            const edgeLength = Math.hypot(edge.x, edge.y) || 1;
            const perpUnit = { x: -edge.y / edgeLength, y: edge.x / edgeLength };
            const toThird = { x: p2.x - p1.x, y: p2.y - p1.y };
            const width = toThird.x * perpUnit.x + toThird.y * perpUnit.y;
            const perp = { x: perpUnit.x * width, y: perpUnit.y * width };

            return pointInPolygon(point, [
                p0,
                p1,
                { x: p1.x + perp.x, y: p1.y + perp.y },
                { x: p0.x + perp.x, y: p0.y + perp.y },
            ]);
        }

        // The same bulged quadratic `drawOne` renders, sampled as a chain of
        // segments since Canvas has no "distance to this curve" of its own.
        case 'arc': {
            const [p0, p1] = points as [Point, Point];
            const dx = p1.x - p0.x;
            const dy = p1.y - p0.y;
            const length = Math.hypot(dx, dy) || 1;
            const perp = { x: -dy / length, y: dx / length };
            const bulge = length * ARC_SAGITTA_RATIO;
            const mid = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
            const peak = { x: mid.x + perp.x * bulge, y: mid.y + perp.y * bulge };
            const control = { x: 2 * peak.x - mid.x, y: 2 * peak.y - mid.y };
            return (
                distanceToCurve(
                    point,
                    sample((t) => quadraticAt(p0, control, p1, t)),
                ) <= reach
            );
        }

        case 'curve': {
            const [p0, control, p1] = points as [Point, Point, Point];
            return (
                distanceToCurve(
                    point,
                    sample((t) => quadraticAt(p0, control, p1, t)),
                ) <= reach
            );
        }

        case 'doubleCurve': {
            const [p0, c1, c2, p1] = points as [Point, Point, Point, Point];
            return (
                distanceToCurve(
                    point,
                    sample((t) => cubicAt(p0, c1, c2, p1, t)),
                ) <= reach
            );
        }

        // Hit on the straight line between the two anchors rather than the
        // fitted price at each pixel: the engine's hit-testing has no access to
        // bars, and a reader's click lands close enough to the fit that this
        // line is indistinguishable from it in practice.
        case 'gannFan': {
            const [a, b] = points as [Point, Point];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            return gannRatios(drawing).some(
                (ratio) => distanceToRay(point, a, { x: a.x + dx, y: a.y + dy * ratio }) <= reach,
            );
        }

        // The whole rectangle is grabbable, same as a plain rectangle: a reader
        // reaching for a grid of hairlines wants the shape, not one of them.
        // A fixed-range profile is grabbed by the box between its anchors, which
        // the renderer draws: the histogram follows the bars, which hit-testing
        // never reads.
        case 'gannBox':
        case 'gannSquare':
        case 'fixedRangeVolumeProfile':
        case 'barsPattern':
            return withinBox(point, first, points[1]!, reach);

        // Any one of the mirrored rays, read the same way a Gann fan's are.
        case 'gannAngles': {
            const [a] = points as [Point];
            return gannRatios(drawing).some(
                (ratio) =>
                    distanceToRay(point, a, { x: a.x + 1, y: a.y + ratio }) <= reach ||
                    distanceToRay(point, a, { x: a.x + 1, y: a.y - ratio }) <= reach,
            );
        }

        case 'regressionTrend':
        case 'forecast':
            return distanceToSegment(point, first, points[1]!) <= reach;

        case 'projection': {
            const [p0, p1, p2] = points as [Point, Point, Point];
            const move = { x: p1.x - p0.x, y: p1.y - p0.y };
            return (
                distanceToSegment(point, p0, p1) <= reach ||
                distanceToSegment(point, p2, { x: p2.x + move.x, y: p2.y + move.y }) <= reach
            );
        }

        default:
            void rect;
            return false;
    }
}

/**
 * Whether a brush or highlighter is so short that its two end handles
 * cover every sample: a press anywhere on it would reshape it and it could
 * never be moved. Such a stroke is grabbed whole (a finger's 20px handles
 * on a 30px stroke); a mouse's small handles leave its middle free.
 */
function endsCoverStroke(drawing: Drawing, projection: DrawingProjection, reach: number): boolean {
    if (!STROKE_KINDS.has(drawing.kind)) return false;
    const points = drawing.anchors.map((anchor) => toPixels(anchor, projection));
    const first = points[0]!;
    const last = points.at(-1)!;
    return points.every(
        (point) =>
            Math.hypot(point.x - first.x, point.y - first.y) <= reach ||
            Math.hypot(point.x - last.x, point.y - last.y) <= reach,
    );
}

/**
 * Find the drawing under the pointer.
 *
 * Walks back to front, so the drawing a user sees on top is the one their
 * click selects. Cost is proportional to the number of drawings, never to the
 * number of bars — this runs on every pointer move.
 */
export function hitTest(
    point: Point,
    drawings: readonly Drawing[],
    projection: DrawingProjection,
    rect: Rect,
    tolerance: HitTolerance = MOUSE_TOLERANCE,
    measure?: TextMeasure,
): HitResult | null {
    if (
        point.x < rect.x ||
        point.x > rect.x + rect.width ||
        point.y < rect.y ||
        point.y > rect.y + rect.height
    ) {
        return null;
    }

    for (let i = drawings.length - 1; i >= 0; i -= 1) {
        const drawing = drawings[i]!;
        if (!drawing.visible) continue;

        // Handles first: at an anchor the pointer is over both, and the user who
        // clicked there wants to reshape, not to drag the whole thing.
        if (!drawing.locked && !endsCoverStroke(drawing, projection, tolerance.handle)) {
            for (const index of handleIndices(drawing)) {
                const pixel = toPixels(drawing.anchors[index]!, projection);
                if (Math.hypot(point.x - pixel.x, point.y - pixel.y) <= tolerance.handle) {
                    return { drawingId: drawing.id, handle: index };
                }
            }
        }

        if (hitsBody(point, drawing, projection, rect, tolerance.line, measure)) {
            return { drawingId: drawing.id, handle: null };
        }
    }

    return null;
}
