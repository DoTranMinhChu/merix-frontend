import type { DrawingProjection } from './projection.js';
import type { DrawingAnchor, DrawingKind } from './types.js';
import type { BarSource } from '../renderer/volume-profile.js';
import { numberFormat } from '../renderer/intl.js';

/** Số nến giữa hai neo, theo phép chiếu. */
export function barsBetween(
    from: DrawingAnchor,
    to: DrawingAnchor,
    projection: DrawingProjection,
): number {
    return Math.abs(projection.timeToIndex(to.time) - projection.timeToIndex(from.time));
}

/** Null khi `from` là 0. */
export function percentBetween(from: number, to: number): number | null {
    if (from === 0) return null;
    return ((to - from) / Math.abs(from)) * 100;
}

export const MEASURE_KINDS: ReadonlySet<DrawingKind> = new Set([
    'priceRange',
    'dateRange',
    'dateAndPriceRange',
]);

export interface Measurement {
    readonly kind: DrawingKind;
    readonly move: number;
    readonly percent: number | null;
    readonly bars: number;
}

export function measurement(
    kind: DrawingKind,
    from: DrawingAnchor,
    to: DrawingAnchor,
    projection: DrawingProjection,
): Measurement {
    return {
        kind,
        move: to.price - from.price,
        percent: percentBetween(from.price, to.price),
        bars: Math.round(barsBetween(from, to, projection)),
    };
}

function format(value: number, locale: string, decimals = 2): string {
    return numberFormat(locale, {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
    }).format(value);
}

export function infoLineReadout(
    from: DrawingAnchor,
    to: DrawingAnchor,
    projection: DrawingProjection,
    locale: string,
): string {
    const move = to.price - from.price;
    const bars = Math.round(barsBetween(from, to, projection));
    const percent = percentBetween(from.price, to.price);

    const parts = [
        `${move >= 0 ? '+' : ''}${format(move, locale)}`,
        percent === null ? null : `${percent >= 0 ? '+' : ''}${format(percent, locale)}%`,
        `${bars}`,
    ];

    return parts.filter((part) => part !== null).join('  ');
}

export interface PositionReadout {
    readonly risk: number;
    readonly reward: number;
    /** Null khi rủi ro là 0. */
    readonly ratio: number | null;
}

/** Rủi ro và lời đều là khoảng cách, nên luôn dương ở cả hai chiều. */
export function positionReadout(
    entry: DrawingAnchor,
    stop: DrawingAnchor,
    target: DrawingAnchor,
): PositionReadout {
    const risk = Math.abs(entry.price - stop.price);
    const reward = Math.abs(target.price - entry.price);

    return {
        risk,
        reward,
        // Cắt lỗ ngay giá vào: hình chưa vẽ xong, không phải lời vô hạn.
        ratio: risk === 0 ? null : reward / risk,
    };
}

export function rangeReadout(
    kind: DrawingKind,
    from: DrawingAnchor,
    to: DrawingAnchor,
    projection: DrawingProjection,
    locale: string,
): string {
    const bars = Math.round(barsBetween(from, to, projection));
    const move = to.price - from.price;
    const percent = percentBetween(from.price, to.price);

    const price =
        percent === null
            ? `${move >= 0 ? '+' : ''}${format(move, locale)}`
            : `${move >= 0 ? '+' : ''}${format(move, locale)}  ${percent >= 0 ? '+' : ''}${format(percent, locale)}%`;

    if (kind === 'priceRange') return price;
    if (kind === 'dateRange') return `${bars}`;
    return `${price}  ${bars}`;
}

/**
 * Độ, tính từ px trên màn hình nên đổi theo mức phóng. Đổi dấu vì y màn hình tăng xuống: đường đi
 * lên có góc dương.
 */
export function angleDegrees(from: { x: number; y: number }, to: { x: number; y: number }): number {
    return Math.round((Math.atan2(from.y - to.y, to.x - from.x) * 180) / Math.PI);
}

export interface CypherRatios {
    /** Hồi của XA (0.382 tới 0.618). */
    readonly ab: number | null;
    /** Theo bội số của XA (1.272 tới 1.414). */
    readonly xc: number | null;
    /** Hồi của XC (0.786). */
    readonly cd: number | null;
}

export function cypherRatios(anchors: readonly DrawingAnchor[]): CypherRatios {
    const [x, a, b, c, d] = anchors.map((anchor) => anchor.price) as [
        number,
        number,
        number,
        number,
        number,
    ];
    const ratio = (part: number, whole: number): number | null =>
        whole === 0 ? null : Math.abs(part) / Math.abs(whole);
    return { ab: ratio(b - a, a - x), xc: ratio(c - x, a - x), cd: ratio(d - c, c - x) };
}

/** Đích ở nến muộn hơn và khác giá nguồn. */
export function isForecast(
    source: DrawingAnchor,
    target: DrawingAnchor,
    projection: DrawingProjection,
): boolean {
    return (
        Math.round(projection.timeToIndex(target.time)) >
            Math.round(projection.timeToIndex(source.time)) && target.price !== source.price
    );
}

export type ForecastOutcome = 'success' | 'failure' | 'pending';

/**
 * Đạt khi giá chạm mức đích sau nến nguồn và không muộn hơn nến đích. Chỉ hỏng khi nến đích đã đóng
 * mà chưa chạm; nến đích chưa có hay đang chạy thì còn chờ.
 */
export function forecastOutcome(
    source: DrawingAnchor,
    target: DrawingAnchor,
    bars: BarSource,
    projection: Pick<DrawingProjection, 'timeToIndex'>,
): ForecastOutcome {
    const from = Math.round(projection.timeToIndex(source.time));
    const to = Math.round(projection.timeToIndex(target.time));
    // Hình lưu trước khi có `isForecast` có thể không hợp lệ.
    if (!(to > from) || target.price === source.price) return 'pending';
    const up = target.price >= source.price;
    const last = Math.min(to, bars.length - 1);
    for (let index = Math.max(0, from + 1); index <= last; index += 1) {
        const bar = bars.at(index)!;
        if (up ? bar.high >= target.price : bar.low <= target.price) return 'success';
    }
    return to < bars.length && bars.at(to)!.isClosed ? 'failure' : 'pending';
}
