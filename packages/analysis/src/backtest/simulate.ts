import {
    buyPrice,
    checkInput,
    lastClose,
    openingOf,
    paid,
    received,
    sellPrice,
    SETTLE_SESSIONS,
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
 *
 * `buy` và `sell` phải dài bằng `bars`: mảng lệch độ dài thường là tín hiệu lệch nến.
 */
export function simulate(
    bars: readonly TestBar[],
    buy: readonly boolean[],
    sell: readonly boolean[],
    rules: Rules,
    from: number,
    to: number,
): Simulation {
    checkInput(bars, rules, from, to);
    if (buy.length !== bars.length || sell.length !== bars.length)
        throw new RangeError('buy and sell must have one signal per bar');

    const trades: Trade[] = [];
    const equity: number[] = [];
    const missed = { locked: 0, noTrading: 0, tooSmall: 0 };
    let filledOpens = 0;

    let cash = rules.capital;
    let quantity = 0;
    let cost = 0;
    let entryIndex = -1;
    let entryPrice = 0;
    /** Giá thị trường lúc mua, chưa trượt giá: dùng khi từ đó chưa có giá đóng cửa nào. */
    let entryMark = 0;
    /** Số phiên từ phiên mua tới trước nến đang xét. */
    let held = 0;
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
            // Tuần nghỉ lễ có thể chỉ có một, hai phiên: sang tuần sau hàng vẫn chưa về. Nến không
            // ghi số phiên (nến ngày) thì chỉ theo `settle`.
            held += bars[index - 1]!.sessions ?? SETTLE_SESSIONS;
            const settled = index >= entryIndex + rules.settle && held >= SETTLE_SESSIONS;
            if (leaving && settled) {
                const opening = openingOf(bars, index, 'sell', rules);
                if ('blocked' in opening) missed[opening.blocked] += 1;
                else {
                    if (opening.filled) filledOpens += 1;
                    close(index, sellPrice(opening.price, rules), false);
                }
            }
        } else if (index > from && buy[index - 1] === true) {
            const opening = openingOf(bars, index, 'buy', rules);
            if ('blocked' in opening) missed[opening.blocked] += 1;
            else {
                const price = buyPrice(opening.price, rules);
                const each = paid(price, rules);
                const budget = cash * rules.size;
                let shares = Math.floor(budget / (rules.lot * each)) * rules.lot;
                // Phép chia có thể làm tròn lên đúng một lô; tiền mặt không bao giờ được âm.
                if (shares * each > budget) shares -= rules.lot;
                if (shares <= 0) missed.tooSmall += 1;
                else {
                    if (opening.filled) filledOpens += 1;
                    quantity = shares;
                    // Cùng dạng `số cổ × giá` với tiền bán, để lệnh hoà vốn ra đúng 0.
                    cost = shares * each;
                    cash -= cost;
                    entryIndex = index;
                    entryPrice = price;
                    entryMark = opening.price;
                    held = 0;
                }
            }
        }

        if (quantity > 0) {
            const mark = lastClose(bars, index, entryIndex) ?? entryMark;
            // Phiên cuối trần, sàn cứng hay ngừng giao dịch vẫn tính theo giá cuối, dù thật ra chưa
            // bán được: lệnh được ghi là còn mở và `Report.openProfit` cho thấy khoản này.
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
