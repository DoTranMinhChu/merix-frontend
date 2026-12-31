/**
 * Bảng giá tính sẵn: `GET /api/v1/market-board`. `contract.test.ts` đối chiếu với hợp đồng.
 */
import type { M0State } from './m0';

export type SessionTone = 'UP' | 'DOWN' | 'FLAT' | 'CEILING' | 'FLOOR';

export interface BoardItem {
    symbol: string;
    name: string;
    exchange: string;
    /** Mã ngành ICB. */
    sector: string | null;
    tradingDate: string;
    /** Giá thật của phiên, bằng đồng. */
    close: number;
    reference: number;
    ceiling: number | null;
    floor: number | null;
    tone: SessionTone;
    /** Điểm phần trăm: 1.23 là +1.23%. */
    changePct: number;
    /** 5 và 21 phiên, trên giá đã điều chỉnh. */
    weekPct: number | null;
    monthPct: number | null;
    volume: number | null;
    /** So với trung bình 20 phiên trước. */
    volumeRatio: number | null;
    valueVnd: number | null;
    foreignNetVnd: number | null;
    /** Tối đa 63 giá đóng cửa đã điều chỉnh, cũ trước. */
    spark: number[];
    rsi14: number | null;
    sma20GapPct: number | null;
    sma20Cross: 'UP' | 'DOWN' | null;
    atYearHigh: boolean;
    atYearLow: boolean;
    /** 0..1, từ giá mở cửa sau `forecastOriginSession` tới hết 5 phiên; null khi không có dự báo. */
    probabilityUp: number | null;
    forecastState: M0State | null;
}

export interface BoardSector {
    code: string;
    name: string;
    changePct: number | null;
    monthPct: number | null;
    valueVnd: number;
}

export interface MarketBoard {
    tradingDate: string | null;
    /** Phiên của mọi `foreignNetVnd`; chậm hơn `tradingDate` tới khoảng 22:00 mỗi ngày. */
    foreignDate: string | null;
    /** Phiên gốc của mọi `probabilityUp`; null khi chưa có lượt phát nào. */
    forecastOriginSession: string | null;
    /** Như ở `M0Forecasts`; null cùng lúc với phiên gốc. */
    forecastSession: string | null;
    staleFrom: string | null;
    refreshedAt: string | null;
    /** Số mã có giá ở `tradingDate`. */
    totalAssets: number;
    market: {
        valueVnd: number | null;
        foreignNetVnd: number | null;
        advancers: number;
        decliners: number;
        unchanged: number;
    };
    /** `valueVnd` giảm dần. */
    sectors: BoardSector[];
    /** `valueVnd` giảm dần, mặc định 250 mã. */
    items: BoardItem[];
    disclaimer: string;
}
