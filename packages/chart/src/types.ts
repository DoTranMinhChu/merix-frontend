/** Mili giây UTC. */
export type EpochMs = number;

/** `isClosed` false: nến còn đang chạy. */
export interface Bar {
    readonly time: EpochMs;
    readonly open: number;
    readonly high: number;
    readonly low: number;
    readonly close: number;
    readonly volume?: number;
    readonly isClosed: boolean;
}

/** Theo chỉ số nến, không theo thời gian; số lẻ là vị trí giữa hai nến. */
export interface LogicalRange {
    readonly from: number;
    readonly to: number;
}

/** `null` là khoảng trống, không phải 0. */
export interface DataPoint {
    readonly time: EpochMs;
    readonly value: number | null;
}

export interface PriceRange {
    readonly min: number;
    readonly max: number;
}

export type ChartSeriesType = 'candlestick' | 'bar' | 'line' | 'area';

/** Px CSS, tính từ góc trên trái của khung chứa. */
export interface Rect {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}
