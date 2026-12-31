import { isDailyTimeframe, type DailyTimeframe, type GroupedBar } from '@merix/market';

/** `ohlcFilled`: phiên thiếu giá mở, cao hoặc thấp, API lấp bằng giá đóng cửa. */
export type TestBar = GroupedBar & { readonly ohlcFilled?: boolean };

/**
 * Tiền tính bằng nghìn đồng, cùng đơn vị với giá; `fee`, `tax`, `slippage` là tỉ lệ (0,0015 =
 * 0,15%).
 */
export interface Rules {
    readonly capital: number;
    /** Phần tiền mặt đang có đặt vào mỗi lệnh; 1 là tất cả. */
    readonly size: number;
    readonly fee: number;
    readonly tax: number;
    readonly slippage: number;
    readonly lot: number;
    /** Số nến ít nhất từ lúc mua tới lúc bán được; nến gộp còn phải đủ `SETTLE_SESSIONS` phiên. */
    readonly settle: number;
    /** Nến `1W`, `1M`: mọi nến phải có `first` và `sessions`; nến ngày thì không. */
    readonly grouped: boolean;
}

/** Số phiên từ phiên mua tới phiên sớm nhất bán được ở giá mở cửa. */
export const SETTLE_SESSIONS = 3;

export const LIMITS = {
    /** Trần của phí, thuế và trượt giá, mỗi khoản. */
    cost: 0.05,
    browserCells: 500,
    serverCells: 36,
    axes: 3,
    fewTrades: 10,
} as const;

/** Số ngoài giới hạn thì báo `RangeError`, không kéo về giới hạn. */
export function rulesFor(
    timeframe: DailyTimeframe,
    input: Omit<Rules, 'lot' | 'settle' | 'grouped'>,
): Rules {
    const { capital, size, fee, tax, slippage } = input;
    if (!isDailyTimeframe(timeframe)) throw new RangeError('timeframe must be 1D, 1W or 1M');
    // `Number.isFinite` chặn cả `null` từ JSON: `null >= 0` là đúng.
    if (!isPrice(capital)) throw new RangeError('capital must be a positive number');
    if (!isPrice(size) || size > 1) throw new RangeError('size must be above 0 and at most 1');
    for (const [name, cost] of Object.entries({ fee, tax, slippage }))
        if (!Number.isFinite(cost) || cost < 0 || cost > LIMITS.cost)
            throw new RangeError(`${name} must be between 0 and ${LIMITS.cost}`);
    const grouped = timeframe !== '1D';
    const settle = grouped ? 1 : SETTLE_SESSIONS;
    return { capital, size, fee, tax, slippage, lot: 100, settle, grouped };
}

/**
 * `to = from − 1` là khoảng rỗng. Nến gộp thiếu `first` hay `sessions` vẫn chạy được nhưng ra kết
 * quả sai, nên phải chặn ở đây.
 */
export function checkInput(bars: readonly TestBar[], rules: Rules, from: number, to: number): void {
    const whole = Number.isInteger(from) && Number.isInteger(to);
    if (!whole || from < 0 || to < from - 1 || to >= bars.length)
        throw new RangeError('from and to must be whole numbers inside the bars');
    bars.forEach((bar, index) => {
        const wrong = (['first', 'sessions'] as const).filter(
            (field) => (bar[field] != null) !== rules.grouped,
        );
        if (wrong.length === 0) return;
        const why = rules.grouped ? 'grouped rules: it lacks' : 'daily rules: it has';
        throw new RangeError(`bar ${index} cannot be used with ${why} ${wrong.join(', ')}`);
    });
}

function isPrice(value: number): boolean {
    return Number.isFinite(value) && value > 0;
}

/** Giá đóng cửa dùng được gần nhất, từ `index` lùi về trước, không quá nến `oldest`. */
export function lastClose(bars: readonly TestBar[], index: number, oldest = 0): number | null {
    for (let i = index; i >= oldest; i -= 1) if (isPrice(bars[i]!.close)) return bars[i]!.close;
    return null;
}

export type Opening =
    | { readonly price: number; readonly filled: boolean }
    | { readonly blocked: 'locked' | 'noTrading' };

/**
 * Giá khớp lúc mở cửa, chưa trượt giá. Nến gộp mở cửa trong phiên đầu, nên xét khối lượng và biên
 * độ của riêng phiên ấy. Lệnh lớn hơn khối lượng của phiên vẫn khớp đủ.
 */
export function openingOf(
    bars: readonly TestBar[],
    index: number,
    side: 'buy' | 'sell',
    { lot }: Pick<Rules, 'lot'>,
): Opening {
    const bar: TestBar = bars[index]!.first ?? bars[index]!;
    const filled = bar.ohlcFilled === true || !isPrice(bar.open);
    const price = filled ? bar.close : bar.open;
    if (!((bar.volume ?? 0) >= lot) || !isPrice(price)) return { blocked: 'noTrading' };
    // Phiên bị lấp giá luôn có cao bằng thấp, không nói lên trần hay sàn.
    if (!filled && bar.high === bar.low) {
        const before = lastClose(bars, index - 1);
        if (before !== null && (side === 'buy' ? price > before : price < before))
            return { blocked: 'locked' };
    }
    return { price, filled };
}

export function buyPrice(opening: number, rules: Rules): number {
    return opening * (1 + rules.slippage);
}

export function sellPrice(market: number, rules: Rules): number {
    return market * (1 - rules.slippage);
}

/** Tiền phải trả cho một cổ phiếu, gồm phí. */
export function paid(price: number, rules: Rules): number {
    return price * (1 + rules.fee);
}

/** Tiền nhận được từ một cổ phiếu, đã trừ phí và thuế. */
export function received(price: number, rules: Rules): number {
    return price * (1 - rules.fee - rules.tax);
}
