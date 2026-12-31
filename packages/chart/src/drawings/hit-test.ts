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

export const HIT_TOLERANCE = 6;

const POSITION_HIT_WIDTH = 160;

export const ANNOTATION_HEIGHT = 24;

export const STANDS_ABOVE_ANCHOR: ReadonlySet<string> = new Set(['note', 'signpost', 'flag']);

/** Px. */
export const HANDLE_RADIUS = 5;

/** To hơn để thấy quanh đầu ngón tay. */
export const TOUCH_HANDLE_RADIUS = 7;

export interface HitTolerance {
    readonly line: number;
    /** Px, tính từ tâm neo. */
    readonly handle: number;
    /** Px. Ấn mà xê dịch ít hơn mức này vẫn là bấm: chọn hình không dời, hay đặt một điểm. */
    readonly slop: number;
}

/** Hẹp, để không lấy mất cú bấm vào nến. */
export const MOUSE_TOLERANCE: HitTolerance = {
    line: HIT_TOLERANCE,
    handle: HANDLE_RADIUS + HIT_TOLERANCE / 2,
    slop: 3,
};

/** Rộng, vì đầu ngón tay che mất chỗ nó chạm. */
export const TOUCH_TOLERANCE: HitTolerance = { line: 22, handle: 20, slop: 6 };

export interface HitResult {
    readonly drawingId: string;
    readonly handle: number | null;
}

export interface Point {
    readonly x: number;
    readonly y: number;
}

export const DEFAULT_FONT_FAMILY = 'system-ui, -apple-system, sans-serif';

/** Bề rộng px của chữ theo phông CSS. */
export type TextMeasure = (text: string, font: string) => number;

/** Một chuỗi phông chung cho phần vẽ và phần đo. */
export function noteFont(style: DrawingStyle, family: string = DEFAULT_FONT_FAMILY): string {
    return `${style.italic === true ? 'italic ' : ''}${style.bold === true ? 'bold ' : ''}${style.fontSize}px ${family}`;
}

/** Ước lượng khi không có canvas: chữ CJK rộng một em, còn lại khoảng 0.6. */
function estimateWidth(text: string, size: number): number {
    let ems = 0;
    for (const char of text) ems += char.codePointAt(0)! >= 0x2e80 ? 1 : 0.6;
    return ems * size;
}

/**
 * Hai góc của vùng chữ, tính từ điểm nó treo (neo của chữ, góc hộp của chú thích); null khi loại
 * hình không có chữ. Phải khớp cách `render.ts` xếp chữ.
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

/** Px từ neo lên chữ. */
export const NOTE_TEXT_RISE = 18;

function toPixels(anchor: DrawingAnchor, projection: DrawingProjection): Point {
    return { x: projection.timeToX(anchor.time), y: projection.priceToY(anchor.price) };
}

function distanceToSegment(point: Point, a: Point, b: Point): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;

    if (lengthSquared === 0) return Math.hypot(point.x - a.x, point.y - a.y);

    // Kẹp vào đoạn, để đo tới đoạn chứ không tới đường thẳng vô hạn.
    const t = Math.max(
        0,
        Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared),
    );
    return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

/**
 * Đoạn nối hai neo, kéo quá khung khi có `extendLeft`/`extendRight` (trái, phải theo màn hình).
 * Phần vẽ và phần bấm dùng chung.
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
 * Đủ dài để chắc chắn ra khỏi khung theo mọi hướng: hai lần đường chéo, cộng khoảng cách từ `from`
 * tới tâm khung, vì phóng to thì neo nằm rất xa ngoài màn hình.
 */
export function reachOutOf(from: Point, rect: Rect): number {
    const centre = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
    return (
        Math.hypot(rect.width, rect.height) * 2 + Math.hypot(from.x - centre.x, from.y - centre.y)
    );
}

/** Đường vô hạn qua hai điểm. */
function distanceToLine(point: Point, a: Point, b: Point): number {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) return Math.hypot(point.x - a.x, point.y - a.y);

    const t = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
    return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

function withinBox(point: Point, a: Point, b: Point, reach: number): boolean {
    return (
        point.x >= Math.min(a.x, b.x) - reach &&
        point.x <= Math.max(a.x, b.x) + reach &&
        point.y >= Math.min(a.y, b.y) - reach &&
        point.y <= Math.max(a.y, b.y) + reach
    );
}

/** Dò tia. */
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

/** Kẹp ở gốc, vô hạn ở đầu kia. */
function distanceToRay(point: Point, origin: Point, through: Point): number {
    const dx = through.x - origin.x;
    const dy = through.y - origin.y;
    const lengthSquared = dx * dx + dy * dy;

    if (lengthSquared === 0) return Math.hypot(point.x - origin.x, point.y - origin.y);

    const t = Math.max(0, ((point.x - origin.x) * dx + (point.y - origin.y) * dy) / lengthSquared);
    return Math.hypot(point.x - (origin.x + t * dx), point.y - (origin.y + t * dy));
}

export function circleRadius(points: readonly Point[]): number {
    return Math.hypot(points[1]!.x - points[0]!.x, points[1]!.y - points[0]!.y);
}

/**
 * Giao của A-C và B-D khi nó nằm trước cả C và D; null khi song song hay mở ra, lúc ấy hai cạnh
 * dừng ở C và D.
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

export function triangleSides(points: readonly Point[]): [[Point, Point], [Point, Point]] {
    const apex = triangleApex(points);
    return [
        [points[0]!, apex ?? points[2]!],
        [points[1]!, apex ?? points[3]!],
    ];
}

/** Số điểm lấy mẫu trên một đường cong. */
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
            // Chỉ từ neo về sau.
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

        // Trúng một trong hai đường.
        case 'crossLine':
            return Math.abs(point.y - first.y) <= reach || Math.abs(point.x - first.x) <= reach;

        // Trúng bất kỳ đoạn nào.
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

        // Trúng bất kỳ đâu trên dải mực.
        case 'highlighter': {
            const ink = reach + drawing.style.lineWidth / 2;
            for (let index = 1; index < points.length; index += 1) {
                if (distanceToSegment(point, points[index - 1]!, points[index]!) <= ink)
                    return true;
            }
            return false;
        }

        // Trúng các cạnh, hay bên trong hai tam giác.
        case 'cypherPattern': {
            for (let index = 1; index < points.length; index += 1) {
                if (distanceToSegment(point, points[index - 1]!, points[index]!) <= reach)
                    return true;
            }
            return (
                pointInPolygon(point, points.slice(0, 3)) || pointInPolygon(point, points.slice(2))
            );
        }

        // Trúng đường gấp khúc, hay hai cạnh kéo tới đỉnh.
        case 'trianglePattern': {
            for (let index = 1; index < points.length; index += 1) {
                if (distanceToSegment(point, points[index - 1]!, points[index]!) <= reach)
                    return true;
            }
            return triangleSides(points).some(
                ([from, to]) => distanceToSegment(point, from, to) <= reach,
            );
        }

        // Đường gấp khúc, cộng đường cổ giữa điểm 2 và 6.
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
            // Trúng cả khối, không chỉ đường vào lệnh.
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

        // Tâm ở nến, nên vùng bấm là hình tròn quanh ký hiệu.
        case 'stamp':
            return Math.hypot(point.x - first.x, point.y - first.y) <= ANNOTATION_HEIGHT / 2;

        case 'priceNote':
            return Math.abs(point.y - first.y) <= reach;

        case 'priceRange':
        case 'dateRange':
        case 'dateAndPriceRange':
        case 'rectangle':
        case 'ellipse':
            // Trúng cả bên trong: viền một px quá khó bấm.
            return withinBox(point, first, points[1]!, reach);

        // Trúng cả bên trong.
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
            // Trúng cả vùng chữ.
            const box = textExtent(drawing, first, measure);
            return (
                (Math.abs(point.x - first.x) <= reach * 2 &&
                    Math.abs(point.y - first.y) <= reach * 2) ||
                (box !== null && withinBox(point, box[0], box[1], reach))
            );
        }

        case 'fibExtension':
        case 'fib': {
            // Trúng cả dải giữa hai neo.
            const second = points[1]!;
            const top = Math.min(first.y, second.y) - reach;
            const bottom = Math.max(first.y, second.y) + reach;
            const left = Math.min(first.x, second.x) - reach;
            const right = Math.max(first.x, second.x) + reach;
            return point.x >= left && point.x <= right && point.y >= top && point.y <= bottom;
        }

        case 'fibChannel': {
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
            // Hộp bao hai neo: cung và quạt đều nằm trong.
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

        // Trúng cả bên trong.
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

        // Cùng đường cong bậc hai với `drawOne`, lấy mẫu thành các đoạn thẳng.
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

        case 'gannFan': {
            const [a, b] = points as [Point, Point];
            const dx = b.x - a.x;
            const dy = b.y - a.y;
            return gannRatios(drawing).some(
                (ratio) => distanceToRay(point, a, { x: a.x + dx, y: a.y + dy * ratio }) <= reach,
            );
        }

        // Trúng cả hình chữ nhật. Biểu đồ khối lượng theo giá thì theo hộp giữa hai neo, vì phần
        // bấm không đọc nến.
        case 'gannBox':
        case 'gannSquare':
        case 'fixedRangeVolumeProfile':
        case 'barsPattern':
            return withinBox(point, first, points[1]!, reach);

        // Trúng bất kỳ tia nào.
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
 * Nét ngắn tới mức hai tay nắm che hết: bấm đâu cũng thành sửa hình, không dời được. Nét như vậy
 * được cầm cả nét.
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

/** Duyệt từ trên xuống, để trúng hình đang thấy ở trên. Chi phí theo số hình, không theo số nến. */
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

        // Tay nắm trước thân hình: ở neo, con trỏ nằm trên cả hai.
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
