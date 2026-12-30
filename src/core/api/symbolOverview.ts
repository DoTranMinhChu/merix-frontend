/**
 * Tổng quan một mã: `GET /api/v1/symbol-overview/{symbol}`, 404 khi mã không có.
 * Kiểu viết tay theo hợp đồng ở kế hoạch 2026-12-31, vì `contracts/` chưa có địa chỉ này.
 */
import type { SessionTone } from './marketBoard';
import type { AssetLevel } from './types';

export interface SymbolQuote {
    tradingDate: string;
    /** Giá thật của phiên: đồng (cổ phiếu) hay điểm (chỉ số). */
    close: number;
    reference: number;
    /** Chỉ số và ngành không có trần, sàn. */
    ceiling: number | null;
    floor: number | null;
    tone: SessionTone;
    /** Điểm phần trăm: 1.23 là +1.23%. */
    changePct: number;
    volume: number | null;
    valueVnd: number | null;
    foreignNetVnd: number | null;
    /** Phiên của `foreignNetVnd`; chậm hơn `tradingDate` tới khoảng 22:00 mỗi ngày. */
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
    /** Mã ngành ICB. */
    sector: string | null;
    /** `null` khi mã chưa có giá nào. */
    quote: SymbolQuote | null;
    /** Mới trước, tối đa 126 phiên, gồm cả phiên mới nhất. */
    sessions: SymbolSession[];
    /** Mới trước, tối đa 20 tin trong 12 tháng. */
    news: SymbolNews[];
}
