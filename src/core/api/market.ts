import { STALE_LAG_DAYS } from './types';
import type { AssetLevel } from './types';
export interface PricePoint {
    date: string;
    open: number | null;
    high: number | null;
    low: number | null;
    close: number;
    volume: number | null;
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
}
export interface MarketSnapshot {
    items: MarketAsset[];
    nextCursor: string | null;
    horizonSessions: number;
    disclaimer: string;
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
