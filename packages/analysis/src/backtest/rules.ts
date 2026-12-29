import type { Bar } from '@merix/chart';
import type { DailyTimeframe } from '@merix/market';

/** `ohlcFilled`: phiên thiếu giá mở, cao hoặc thấp, API lấp bằng giá đóng cửa. */
export type TestBar = Bar & { readonly ohlcFilled?: boolean };

/** Tiền tính bằng nghìn đồng, cùng đơn vị với giá trên biểu đồ; các mức phí là tỉ lệ (0,0015 = 0,15%). */
export interface Rules {
    readonly capital: number;
    /** Phần tiền mặt đang có đặt vào mỗi lệnh; 1 là tất cả. */
    readonly size: number;
    readonly fee: number;
    readonly tax: number;
    readonly slippage: number;
    readonly lot: number;
    /** Số nến ít nhất từ lúc mua tới lúc bán được. */
    readonly settle: number;
}

export const LIMITS = {
    /** Mức trần của phí, thuế và trượt giá, mỗi khoản. */
    cost: 0.05,
    browserCells: 500,
    serverCells: 36,
    axes: 3,
    /** Dưới ngần này lệnh đã đóng thì tổ hợp xếp cuối. */
    fewTrades: 10,
} as const;

/**
 * Bộ luật cho một khung. Số sai thì báo `RangeError`, không tự kéo về giới hạn: người dùng sẽ đọc
 * kết quả của một mức phí họ không hề đặt.
 */
export function rulesFor(timeframe: DailyTimeframe, input: Omit<Rules, 'lot' | 'settle'>): Rules {
    const { capital, size, fee, tax, slippage } = input;
    if (!isPrice(capital)) throw new RangeError('capital must be a positive number');
    if (!(size > 0 && size <= 1)) throw new RangeError('size must be above 0 and at most 1');
    for (const [name, cost] of Object.entries({ fee, tax, slippage }))
        if (!(cost >= 0 && cost <= LIMITS.cost))
            throw new RangeError(`${name} must be between 0 and ${LIMITS.cost}`);
    // Cổ phiếu mua phiên T về trong ngày T+2, sau giờ mở cửa: sớm nhất bán ở giá mở cửa T+3.
    const settle = timeframe === '1D' ? 3 : 1;
    return { capital, size, fee, tax, slippage, lot: 100, settle };
}

/** Giá dùng được; dữ liệu nguồn có thể là 0 hay NaN. */
function isPrice(value: number): boolean {
    return Number.isFinite(value) && value > 0;
}

/** Giá đóng cửa dùng được gần nhất, tính từ `index` lùi về trước. */
export function lastClose(bars: readonly TestBar[], index: number): number | null {
    for (let i = index; i >= 0; i -= 1) if (isPrice(bars[i]!.close)) return bars[i]!.close;
    return null;
}

export type Opening =
    | { readonly price: number; readonly filled: boolean }
    | { readonly blocked: 'locked' | 'noTrading' };

/** Giá khớp lúc mở cửa (chưa trượt giá), hoặc lý do phiên này không khớp được. */
export function openingOf(bars: readonly TestBar[], index: number, side: 'buy' | 'sell'): Opening {
    const bar = bars[index]!;
    const filled = bar.ohlcFilled === true || !isPrice(bar.open);
    const price = filled ? bar.close : bar.open;
    // Không biết khối lượng cũng coi là không khớp: đoán là khớp được thì kết quả đẹp hơn sự thật.
    if (!((bar.volume ?? 0) > 0) || !isPrice(price)) return { blocked: 'noTrading' };
    // Phiên bị lấp giá luôn "một giá", không nói lên điều gì về trần hay sàn.
    if (!filled && bar.high === bar.low) {
        const before = lastClose(bars, index - 1);
        if (before !== null && (side === 'buy' ? price > before : price < before))
            return { blocked: 'locked' };
    }
    return { price, filled };
}

/** Giá mua sau trượt giá. */
export function buyPrice(opening: number, rules: Rules): number {
    return opening * (1 + rules.slippage);
}

/** Giá bán sau trượt giá. */
export function sellPrice(market: number, rules: Rules): number {
    return market * (1 - rules.slippage);
}

/** Tiền phải trả cho một cổ phiếu mua ở `price`, gồm phí. */
export function paid(price: number, rules: Rules): number {
    return price * (1 + rules.fee);
}

/** Tiền nhận được từ một cổ phiếu bán ở `price`, đã trừ phí và thuế. */
export function received(price: number, rules: Rules): number {
    return price * (1 - rules.fee - rules.tax);
}
