/** Giá cổ phiếu tính bằng đồng; chỉ khi hiển thị mới chia 1.000 (`formatBoardPrice`). */
import type { MarketAsset } from './market';

export type Exchange = 'HSX' | 'HNX' | 'UPCOM';

const BAND: Record<Exchange, number> = { HSX: 0.07, HNX: 0.1, UPCOM: 0.15 };
const EPS = 1e-9;

function isExchange(x: string | null): x is Exchange {
    return x === 'HSX' || x === 'HNX' || x === 'UPCOM';
}

export function tickSize(price: number, exchange: Exchange): number {
    if (exchange !== 'HSX') return 100;
    if (price < 10_000) return 10;
    return price < 50_000 ? 50 : 100;
}

export function priceLimits(
    ref: number,
    exchange: string | null,
): { ceil: number; floor: number } | null {
    if (!isExchange(exchange) || !(ref > 0)) return null;
    const hi = ref * (1 + BAND[exchange]);
    const lo = ref * (1 - BAND[exchange]);
    const th = tickSize(hi, exchange);
    const tl = tickSize(lo, exchange);
    return {
        ceil: Math.floor(hi / th + EPS) * th,
        floor: Math.ceil(lo / tl - EPS) * tl,
    };
}

export type PriceTone = 'ceil' | 'floor' | 'up' | 'down' | 'ref';

export function priceTone(
    price: number,
    ref: number,
    limits: { ceil: number; floor: number } | null,
): PriceTone {
    if (limits && price >= limits.ceil) return 'ceil';
    if (limits && price <= limits.floor) return 'floor';
    if (price > ref) return 'up';
    return price < ref ? 'down' : 'ref';
}

export interface BoardQuote {
    price: number | null;
    ref: number | null;
    change: number | null;
    /** Tỷ lệ (0.0147 = 1,47%), không phải phần trăm. */
    changePct: number | null;
    volume: number | null;
    tone: PriceTone | null;
    limits: { ceil: number; floor: number } | null;
}

export function boardQuote(asset: Pick<MarketAsset, 'level' | 'exchange' | 'prices'>): BoardQuote {
    const last = asset.prices.at(-1);
    const prev = asset.prices.length >= 2 ? asset.prices[asset.prices.length - 2] : undefined;
    const price = last?.close ?? null;
    const ref = prev?.close ?? null;
    const limits =
        asset.level === 'STOCK' && ref !== null ? priceLimits(ref, asset.exchange) : null;
    const known = price !== null && ref !== null;
    return {
        price,
        ref,
        change: known ? price - ref : null,
        changePct: known && ref !== 0 ? (price - ref) / ref : null,
        volume: last?.volume ?? null,
        tone: known ? priceTone(price, ref, limits) : null,
        limits,
    };
}

export function exchangeLabel(exchange: string | null): string {
    if (exchange === 'HSX') return 'HOSE';
    if (exchange === 'UPCOM') return 'UPCoM';
    return exchange === 'HNX' ? 'HNX' : '';
}
