import type { DailyTimeframe } from '@merix/market';
import {
    buyPrice,
    checkInput,
    lastClose,
    openingOf,
    paid,
    received,
    sellPrice,
    type Rules,
    type TestBar,
} from './rules.js';
import type { Simulation, Trade } from './simulate.js';

/** `null` là chưa có nghĩa, khác với 0. */
export interface Report {
    /** Chỉ lệnh đã đóng. */
    readonly trades: number;
    /** Lãi lỗ sau mọi chi phí (nghìn đồng) của lệnh còn mở ở cuối khoảng. */
    readonly openProfit: number | null;
    /** Tỉ lệ trên vốn ban đầu, sau mọi chi phí, gồm cả lệnh còn mở. */
    readonly totalReturn: number;
    /**
     * Mua ở nến sớm nhất mua được từ `from + 1` và giữ tới nến cuối, cùng mức chi phí; không tính
     * lô và `size`.
     */
    readonly holdReturn: number | null;
    /** Chỉ lệnh đã đóng; lệnh hoà vốn không phải lệnh lãi. */
    readonly winRate: number | null;
    /** `null` khi chưa có lệnh lỗ. */
    readonly profitFactor: number | null;
    /** Tỉ lệ giảm sâu nhất từ đỉnh, theo giá đóng cửa. */
    readonly maxDrawdown: number;
    /** `cagr` và `sharpe` là `null` khi khoảng ngắn hơn một năm. */
    readonly cagr: number | null;
    readonly sharpe: number | null;
    readonly missed: Simulation['missed'];
    readonly filledOpens: number;
}

const YEAR_MS = 365 * 86_400_000;
const BARS_PER_YEAR: Record<DailyTimeframe, number> = { '1D': 250, '1W': 52, '1M': 12 };

function maxDrawdown(equity: readonly number[], capital: number): number {
    let peak = capital;
    let worst = 0;
    for (const value of equity) {
        peak = Math.max(peak, value);
        worst = Math.max(worst, (peak - value) / peak);
    }
    return worst;
}

function sharpe(equity: readonly number[], barsPerYear: number): number | null {
    const returns: number[] = [];
    for (let index = 1; index < equity.length; index += 1) {
        const previous = equity[index - 1]!;
        if (previous > 0) returns.push(equity[index]! / previous - 1);
    }
    if (returns.length < 2) return null;

    const mean = returns.reduce((sum, value) => sum + value, 0) / returns.length;
    const variance =
        returns.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (returns.length - 1);
    const deviation = Math.sqrt(variance);
    // Đường vốn đều tăm tắp chỉ còn sai số làm tròn; chia cho nó ra số khổng lồ vô nghĩa.
    if (deviation < 1e-12) return null;
    return (mean / deviation) * Math.sqrt(barsPerYear);
}

function holdReturn(
    bars: readonly TestBar[],
    rules: Rules,
    from: number,
    to: number,
): number | null {
    // Cùng nến sớm nhất mà chiến lược mua được.
    for (let index = from + 1; index <= to; index += 1) {
        const opening = openingOf(bars, index, 'buy', rules);
        if ('blocked' in opening) continue;
        const cost = paid(buyPrice(opening.price, rules), rules);
        const last = lastClose(bars, to, index) ?? opening.price;
        return received(sellPrice(last, rules), rules) / cost - 1;
    }
    return null;
}

/** Lãi lỗ dưới một phần tỉ tiền hàng là sai số nhị phân. */
function realProfit({ profit, quantity, entryPrice }: Trade): number {
    return Math.abs(profit) < 1e-9 * quantity * entryPrice ? 0 : profit;
}

export function report(
    sim: Simulation,
    bars: readonly TestBar[],
    rules: Rules,
    timeframe: DailyTimeframe,
    from: number,
    to: number,
): Report {
    const { equity } = sim;
    checkInput(bars, rules, from, to);
    if (equity.length !== to - from + 1)
        throw new RangeError('from and to must be the range that was simulated');
    const growth = (equity.at(-1) ?? rules.capital) / rules.capital;
    const profits = sim.trades.filter((trade) => !trade.open).map(realProfit);
    const wins = profits.filter((profit) => profit > 0);
    const gain = wins.reduce((sum, profit) => sum + profit, 0);
    const loss = profits.reduce((sum, profit) => sum + Math.max(0, -profit), 0);
    const years = from > to ? 0 : (bars[to]!.time - bars[from]!.time) / YEAR_MS;

    return {
        trades: profits.length,
        openProfit: sim.trades.find((trade) => trade.open)?.profit ?? null,
        totalReturn: growth - 1,
        holdReturn: holdReturn(bars, rules, from, to),
        winRate: profits.length === 0 ? null : wins.length / profits.length,
        profitFactor: loss === 0 ? null : gain / loss,
        maxDrawdown: maxDrawdown(equity, rules.capital),
        cagr: sim.trades.length === 0 || years < 1 ? null : growth ** (1 / years) - 1,
        sharpe: years < 1 ? null : sharpe(equity, BARS_PER_YEAR[timeframe]),
        missed: sim.missed,
        filledOpens: sim.filledOpens,
    };
}
