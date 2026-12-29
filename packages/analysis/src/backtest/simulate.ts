import {
    buyPrice,
    lastClose,
    openingOf,
    paid,
    received,
    sellPrice,
    type Rules,
    type TestBar,
} from './rules.js';

export interface Trade {
    readonly entryTime: number;
    /** Giá khớp, đã gồm trượt giá; phí và thuế chỉ nằm trong `profit`. */
    readonly entryPrice: number;
    readonly exitTime: number;
    readonly exitPrice: number;
    readonly quantity: number;
    /** Lãi lỗ sau mọi chi phí. */
    readonly profit: number;
    /** Còn giữ khi hết khoảng: tính như bán ở giá đóng cửa nến cuối, đủ chi phí. */
    readonly open: boolean;
}

export interface Simulation {
    readonly trades: readonly Trade[];
    /** Một điểm mỗi nến của khoảng, ghi sau khi khớp lệnh của nến đó; điểm cuối là sau khi bán hết. */
    readonly equity: readonly number[];
    /** Số lần đặt mà không khớp; lệnh bán thử lại mỗi phiên được đếm mỗi phiên. */
    readonly missed: {
        readonly locked: number;
        readonly noTrading: number;
        readonly tooSmall: number;
    };
    /** Số lần khớp ở giá đóng cửa vì phiên thiếu giá mở cửa. */
    readonly filledOpens: number;
}

/**
 * Mua bán theo tín hiệu trên các nến `from`…`to` (chỉ số, gồm cả hai đầu).
 *
 * Tín hiệu chỉ biết khi nến đã đóng nên khớp ở giá mở cửa nến sau. Tín hiệu của nến trước `from`
 * không được dùng, để phần kiểm lại không nhận lệnh của phần dò. Mỗi nến khớp nhiều nhất một
 * lệnh; đang giữ thì bỏ qua tín hiệu mua, đang không giữ thì bỏ qua tín hiệu bán.
 */
export function simulate(
    bars: readonly TestBar[],
    buy: readonly boolean[],
    sell: readonly boolean[],
    rules: Rules,
    from: number,
    to: number,
): Simulation {
    if (from < 0 || to >= bars.length) throw new RangeError('from and to must be inside the bars');

    const trades: Trade[] = [];
    const equity: number[] = [];
    const missed = { locked: 0, noTrading: 0, tooSmall: 0 };
    let filledOpens = 0;

    let cash = rules.capital;
    let quantity = 0;
    let cost = 0;
    let entryIndex = -1;
    let entryPrice = 0;
    /** Đã có tín hiệu bán nhưng chưa bán được: hàng chưa về, sàn cứng hoặc ngừng giao dịch. */
    let leaving = false;

    const close = (index: number, price: number, open: boolean): void => {
        const proceeds = quantity * received(price, rules);
        cash += proceeds;
        trades.push({
            entryTime: bars[entryIndex]!.time,
            entryPrice,
            exitTime: bars[index]!.time,
            exitPrice: price,
            quantity,
            profit: proceeds - cost,
            open,
        });
        quantity = 0;
        leaving = false;
    };

    for (let index = from; index <= to; index += 1) {
        if (quantity > 0) {
            leaving ||= sell[index - 1] === true;
            if (leaving && index >= entryIndex + rules.settle) {
                const opening = openingOf(bars, index, 'sell');
                if ('blocked' in opening) missed[opening.blocked] += 1;
                else {
                    if (opening.filled) filledOpens += 1;
                    close(index, sellPrice(opening.price, rules), false);
                }
            }
        } else if (index > from && buy[index - 1] === true) {
            const opening = openingOf(bars, index, 'buy');
            if ('blocked' in opening) missed[opening.blocked] += 1;
            else {
                const price = buyPrice(opening.price, rules);
                const lotCost = rules.lot * paid(price, rules);
                const budget = cash * rules.size;
                let lots = Math.floor(budget / lotCost);
                // Phép chia có thể làm tròn lên đúng một lô; tiền mặt không bao giờ được âm.
                if (lots * lotCost > budget) lots -= 1;
                if (lots <= 0) missed.tooSmall += 1;
                else {
                    if (opening.filled) filledOpens += 1;
                    quantity = lots * rules.lot;
                    cost = lots * lotCost;
                    cash -= cost;
                    entryIndex = index;
                    entryPrice = price;
                }
            }
        }

        if (quantity > 0) {
            const mark = lastClose(bars, index) ?? entryPrice;
            if (index === to) close(index, sellPrice(mark, rules), true);
            else {
                equity.push(cash + quantity * mark);
                continue;
            }
        }
        equity.push(cash);
    }

    return { trades, equity, missed, filledOpens };
}
