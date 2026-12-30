import { STALE_LAG_DAYS } from './types';
import type {
    AssetLevel,
    PredictionStatus,
    ValidationStatus,
    AbstainReason,
    SkillInterval,
    TargetDefinition,
} from './types';
export interface PricePoint {
    date: string;
    open: number | null;
    high: number | null;
    low: number | null;
    close: number;
    volume: number | null;
}
export interface SnapshotForecast {
    /** Snapshot chi bao muc tieu tuyet doi; truong nay de giao dien kiem lai chu khong gia dinh. */
    targetDefinition: TargetDefinition;
    probabilityUp: number | null;
    probabilityNotUp: number | null;
    predictionStatus: PredictionStatus;
    validationStatus: ValidationStatus;
    abstainReason: AbstainReason | null;
    dataThrough: string;
    asOf: string;
    modelVersion: string;
    /**
     * Hai bien de suy dai "khong co tin hieu" cua chinh o nay.
     *
     * Snapshot khong mang ca khoi bang chung (duong hieu chinh, nhom ma da do) — chung o
     * `/api/v1/forecasts`. Nhung dai thi moi cho in mot xac suat deu can, neu khong o gon se phai
     * doan. `null` nghia la chua do duoc: o gon noi "chua co co so", khong roi ve dai mac dinh.
     */
    evidence?: SkillInterval | null;
}
export interface MarketAsset {
    assetId: number;
    symbol: string;
    name: string;
    level: AssetLevel;
    exchange: string | null;
    sector: string | null;
    currency: string;
    prices: PricePoint[];
    forecast: SnapshotForecast | null;
}
export interface MarketSnapshot {
    items: MarketAsset[];
    nextCursor: string | null;
    horizonSessions: number;
    disclaimer: string;
}
export interface MarketSeries {
    symbol: string;
    level: AssetLevel;
    currency: string;
    prices: PricePoint[];
}
export function stale(date: string | null | undefined, now = Date.now()): boolean {
    if (!date) return true;
    const time = Date.parse(date);
    return !Number.isFinite(time) || now - time > STALE_LAG_DAYS * 86400000;
}
export function escapeHtml(value: unknown): string {
    return String(value ?? '').replace(
        /[&<>"']/g,
        (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
    );
}
