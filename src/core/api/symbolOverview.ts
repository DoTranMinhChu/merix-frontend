import type { SessionTone } from './marketBoard';
import type { AssetLevel } from './types';

export interface SymbolQuote {
    tradingDate: string;
    /** Giá thật của phiên: đồng (cổ phiếu) hay điểm (chỉ số). */
    close: number;
    reference: number;
    ceiling: number | null;
    floor: number | null;
    tone: SessionTone;
    /** Điểm phần trăm: 1.23 là +1.23%. */
    changePct: number;
    volume: number | null;
    valueVnd: number | null;
    foreignNetVnd: number | null;
    /** Phiên của `foreignNetVnd`; có thể chậm hơn `tradingDate`. */
    foreignDate: string | null;
    yearLow: number;
    yearHigh: number;
}

export interface SymbolSession {
    date: string;
    close: number;
    changePct: number | null;
    tone: SessionTone;
    volume: number | null;
    valueVnd: number | null;
    foreignNetVnd: number | null;
    propNetVnd: number | null;
}

export interface SymbolNews {
    title: string;
    url: string;
    publishedAt: string | null;
    /** `false`: nguồn chỉ cho ngày, giờ trong `publishedAt` không có nghĩa. */
    timeKnown: boolean;
    source: string;
}

export interface SymbolOverview {
    symbol: string;
    name: string;
    level: AssetLevel;
    exchange: string | null;
    sector: string | null;
    quote: SymbolQuote | null;
    /** Mới trước, gồm cả phiên mới nhất. */
    sessions: SymbolSession[];
    /** Mới trước. */
    news: SymbolNews[];
}
