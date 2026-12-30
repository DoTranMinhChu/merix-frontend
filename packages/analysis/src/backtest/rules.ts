import { isDailyTimeframe, type DailyTimeframe, type GroupedBar } from '@merix/market';

/**
 * Nến ngày, hoặc nến gộp của `aggregateBars` kèm phiên đầu của nó. `ohlcFilled`: phiên thiếu giá
 * mở, cao hoặc thấp, API lấp bằng giá đóng cửa.
 */
export type TestBar = GroupedBar & { readonly ohlcFilled?: boolean };

/** Tiền tính bằng nghìn đồng, cùng đơn vị với giá trên biểu đồ; các mức phí là tỉ lệ (0,0015 = 0,15%). */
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
    /** Luật cho nến gộp (`1W`, `1M`): mọi nến phải có `first` và `sessions`; nến ngày thì không. */
    readonly grouped: boolean;
}

/** Cổ phiếu mua phiên T về trong ngày T+2, sau giờ mở cửa: sớm nhất bán ở giá mở cửa T+3. */
export const SETTLE_SESSIONS = 3;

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
export function rulesFor(
    timeframe: DailyTimeframe,
    input: Omit<Rules, 'lot' | 'settle' | 'grouped'>,
): Rules {
    const { capital, size, fee, tax, slippage } = input;
    if (!isDailyTimeframe(timeframe)) throw new RangeError('timeframe must be 1D, 1W or 1M');
    // `Number.isFinite` chặn cả `null` và chuỗi: ô nhập bị xoá thành `null` trong JSON, và
    // `null >= 0` là đúng, nên thiếu nó thì mọi lệnh được miễn phí.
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
 * Khoảng `from`…`to` phải nằm trong các nến (`to = from − 1` là khoảng rỗng), và nến phải đúng loại
 * của bộ luật. Nến gộp mất `first` hay `sessions` trên đường đi vẫn chạy được, nhưng mua được cả
 * tuần mở cửa trần cứng và bán trước khi hàng về: kết quả trông bình thường mà đẹp hơn sự thật.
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

/** Số dương hữu hạn; giá trong dữ liệu nguồn có thể là 0 hay NaN. */
function isPrice(value: number): boolean {
    return Number.isFinite(value) && value > 0;
}

/** Giá đóng cửa dùng được gần nhất, tính từ `index` lùi về trước, không quá nến `oldest`. */
export function lastClose(bars: readonly TestBar[], index: number, oldest = 0): number | null {
    for (let i = index; i >= oldest; i -= 1) if (isPrice(bars[i]!.close)) return bars[i]!.close;
    return null;
}

export type Opening =
    | { readonly price: number; readonly filled: boolean }
    | { readonly blocked: 'locked' | 'noTrading' };

/**
 * Giá khớp lúc mở cửa (chưa trượt giá), hoặc lý do nến này không khớp được. Mở cửa của một tuần
 * hay tháng là mở cửa của phiên đầu, nên xét trần, sàn và khối lượng của riêng phiên ấy: cả tuần
 * có biên độ và khối lượng thì vẫn có thể không ai mua được lúc nó mở.
 *
 * Cả phiên khớp chưa đủ một lô thì không lô nào đổi chủ. Lệnh lớn hơn khối lượng của phiên vẫn khớp đủ:
 * khớp một phần không nằm trong mô phỏng, và bảng nói rõ điều đó.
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
    // Không biết khối lượng cũng coi là không khớp: đoán là khớp được thì kết quả đẹp hơn sự thật.
    if (!((bar.volume ?? 0) >= lot) || !isPrice(price)) return { blocked: 'noTrading' };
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
