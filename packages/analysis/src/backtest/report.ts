import type { DailyTimeframe } from '@merix/market';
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
import type { Simulation } from './simulate.js';

/**
 * Các con số sau một lần kiểm thử. `null` là chưa có nghĩa, khác với 0: chiến lược không có lệnh
 * nào thì không có tỉ lệ thắng, ghi 0% là nói nó thua mọi lệnh nó chưa từng đặt.
 */
export interface Report {
    /** Số lệnh đã đóng. Lệnh còn mở có `open` trong `Simulation.trades`. */
    readonly trades: number;
    /** Lãi sau mọi chi phí trên vốn ban đầu, gồm cả lệnh còn mở. */
    readonly totalReturn: number;
    /** Lãi của chính cổ phiếu khi mua ở nến đầu và giữ tới nến cuối, cùng mức chi phí. */
    readonly holdReturn: number | null;
    readonly winRate: number | null;
    /** Tổng lãi trên tổng lỗ của các lệnh đã đóng; `null` khi chưa có lệnh lỗ. */
    readonly profitFactor: number | null;
    /** Mức giảm sâu nhất từ đỉnh, theo giá đóng cửa. */
    readonly maxDrawdown: number;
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
    // Đường vốn đều tăm tắp chỉ còn sai số làm tròn; chia vào đó ra một con số khổng lồ vô nghĩa.
    if (deviation < 1e-12) return null;
    return (mean / deviation) * Math.sqrt(barsPerYear);
}

function holdReturn(
    bars: readonly TestBar[],
    rules: Rules,
    from: number,
    to: number,
): number | null {
    if (from > to) return null;
    const opening = openingOf(bars, from, 'buy');
    const last = lastClose(bars, to);
    if ('blocked' in opening || last === null) return null;
    const cost = paid(buyPrice(opening.price, rules), rules);
    return received(sellPrice(last, rules), rules) / cost - 1;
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
    const growth = (equity.at(-1) ?? rules.capital) / rules.capital;
    // Lệnh còn mở không phải lệnh thắng hay thua: đếm nó thì tỉ lệ thắng nhảy theo ngày xem.
    const closed = sim.trades.filter((trade) => !trade.open);
    const won = closed.filter((trade) => trade.profit > 0);
    const gain = won.reduce((sum, trade) => sum + trade.profit, 0);
    const loss = closed.reduce((sum, trade) => sum + Math.max(0, -trade.profit), 0);
    const years = from > to ? 0 : (bars[to]!.time - bars[from]!.time) / YEAR_MS;

    return {
        trades: closed.length,
        totalReturn: growth - 1,
        holdReturn: holdReturn(bars, rules, from, to),
        winRate: closed.length === 0 ? null : won.length / closed.length,
        profitFactor: loss === 0 ? null : gain / loss,
        maxDrawdown: maxDrawdown(equity, rules.capital),
        // Dưới một năm mà quy ra cả năm thì 20% trong một tháng thành khoảng 800%.
        cagr: sim.trades.length === 0 || years < 1 ? null : growth ** (1 / years) - 1,
        sharpe: sharpe(equity, BARS_PER_YEAR[timeframe]),
        missed: sim.missed,
        filledOpens: sim.filledOpens,
    };
}
