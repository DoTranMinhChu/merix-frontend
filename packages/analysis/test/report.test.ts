import { describe, expect, it } from 'vitest';
import {
    report,
    simulate,
    type Rules,
    type Simulation,
    type TestBar,
    type Trade,
} from '../src/index.js';

const DAY = 86_400_000;
const RULES: Rules = {
    capital: 1_000,
    size: 1,
    fee: 0,
    tax: 0,
    slippage: 0,
    lot: 100,
    settle: 3,
    grouped: false,
};

function barsOf(prices: readonly number[], spacing = DAY): TestBar[] {
    return prices.map((price, index) => ({
        time: index * spacing,
        open: price,
        high: price + 1,
        low: price - 1,
        close: price,
        volume: 1_000,
        isClosed: true,
    }));
}

function trade(profit: number, open = false): Trade {
    return {
        entryTime: 0,
        entryPrice: 10,
        exitTime: DAY,
        exitPrice: 10,
        quantity: 100,
        profit,
        open,
    };
}

function sim(equity: readonly number[], trades: readonly Trade[]): Simulation {
    return {
        trades,
        equity,
        missed: { locked: 1, noTrading: 2, tooSmall: 3 },
        filledOpens: 4,
    };
}

/** Báo cáo của một đường vốn, trên nến cách nhau `spacing`. */
function of(
    equity: readonly number[],
    trades: readonly Trade[] = [trade(1)],
    spacing = DAY,
    timeframe: '1D' | '1W' | '1M' = '1D',
) {
    const bars = barsOf(
        equity.map(() => 10),
        spacing,
    );
    return report(sim(equity, trades), bars, RULES, timeframe, 0, bars.length - 1);
}

describe('report', () => {
    it('counts only closed trades', () => {
        const stats = of([1_000, 1_100], [trade(300), trade(-100), trade(-50), trade(0)]);
        expect(stats.trades).toBe(4);
        expect(stats.winRate).toBe(0.25);
        expect(stats.profitFactor).toBe(2);
        expect(stats.missed).toEqual({ locked: 1, noTrading: 2, tooSmall: 3 });
        expect(stats.filledOpens).toBe(4);
    });

    it('an open trade is not a win', () => {
        const one = of([1_000, 1_500], [trade(-100), trade(600, true)]);
        expect(one).toMatchObject({ trades: 1, winRate: 0, profitFactor: 0 });
        // Khoản đang lãi vẫn nằm trong tổng lãi.
        expect(one.totalReturn).toBeCloseTo(0.5, 12);
        expect(of([1_000, 1_500], [trade(500, true)])).toMatchObject({ trades: 0, winRate: null });
    });

    it('the open trade is reported on its own, zero is not the same as none', () => {
        expect(of([1_000, 700], [trade(100), trade(-400, true)]).openProfit).toBe(-400);
        expect(of([1_000, 1_000], [trade(0, true)]).openProfit).toBe(0);
        expect(of([1_000, 1_100], [trade(100)]).openProfit).toBeNull();
        expect(of([1_000, 1_000], []).openProfit).toBeNull();
    });

    it('a break-even trade is neither a win nor a loss', () => {
        // Sai số nhị phân trên 1.000 nghìn đồng tiền hàng cỡ 1e-13; 0,1 đồng là 1e-4.
        const even = of([1_000, 1_000], [trade(1e-12), trade(-1e-12)]);
        expect(even).toMatchObject({ trades: 2, winRate: 0, profitFactor: null });
        const real = of([1_000, 1_000], [trade(1e-4), trade(-1e-4)]);
        expect(real).toMatchObject({ trades: 2, winRate: 0.5, profitFactor: 1 });
    });

    it('no trades gives no win rate, not zero', () => {
        const stats = of([1_000, 1_000, 1_000], [], 400 * DAY);
        expect(stats).toMatchObject({
            trades: 0,
            totalReturn: 0,
            winRate: null,
            profitFactor: null,
            maxDrawdown: 0,
            cagr: null,
            sharpe: null,
        });
    });

    it('no losing trade gives no profit factor', () => {
        expect(of([1_000, 1_100], [trade(100)]).profitFactor).toBeNull();
    });

    it('measures the deepest fall from a peak', () => {
        // Từ đỉnh 1.200 xuống 900 là 25%; lần sau từ 1.500 xuống 1.200 chỉ 20%.
        expect(of([1_000, 1_200, 900, 1_500, 1_200]).maxDrawdown).toBeCloseTo(0.25, 12);
        expect(of([1_000, 1_100, 1_200]).maxDrawdown).toBe(0);
        // Đỉnh đầu tiên là vốn, kể cả khi điểm đầu của đường vốn đã thấp hơn.
        expect(of([900, 950]).maxDrawdown).toBeCloseTo(0.1, 12);
    });

    it('sharpe is annualised per timeframe', () => {
        // Lãi từng nến 10%, -10%, 20%: trung bình 1/15, độ lệch chuẩn mẫu √(7/300).
        const equity = [1_000, 1_100, 990, 1_188];
        const perBar = 1 / 15 / Math.sqrt(7 / 300);
        const years = { '1D': 250, '1W': 52, '1M': 12 } as const;
        for (const timeframe of ['1D', '1W', '1M'] as const)
            // Nến giả cách nhau 130 ngày để bốn nến dài hơn một năm.
            expect(of(equity, [trade(1)], 130 * DAY, timeframe).sharpe).toBeCloseTo(
                perBar * Math.sqrt(years[timeframe]),
                9,
            );
    });

    it('no sharpe under one year', () => {
        const equity = [1_000, 1_100, 990, 1_188];
        expect(of(equity, [trade(1)], 121 * DAY).sharpe).toBeNull();
        expect(of(equity, [trade(1)], 122 * DAY).sharpe).not.toBeNull();
    });

    it('a perfectly even curve has no sharpe', () => {
        // Cùng 1% mỗi nến: độ lệch chỉ còn sai số làm tròn, chia vào thì ra số khổng lồ.
        const even = Array.from({ length: 20 }, (_, i) => 1_000 * 1.01 ** i);
        expect(of(even, [trade(1)], 30 * DAY).sharpe).toBeNull();
        expect(of([1_000, 1_100], [trade(1)], 400 * DAY).sharpe).toBeNull();
    });

    it('no yearly return under one year', () => {
        expect(of([1_000, 1_200], [trade(200)], 364 * DAY).cagr).toBeNull();
        expect(of([1_000, 1_200], [trade(200)], 365 * DAY).cagr).toBeCloseTo(0.2, 12);
        expect(of([1_000, 1_210], [trade(210)], 730 * DAY).cagr).toBeCloseTo(0.1, 12);
        expect(of([1_000, 0], [trade(-1_000)], 730 * DAY).cagr).toBe(-1);
    });

    it('holding the stock pays the same costs', () => {
        const bars = barsOf([5, 10, 12, 15, 99]);
        const rules = { ...RULES, fee: 0.01, tax: 0.02, slippage: 0.03 };
        const stats = report(sim([1_000, 1_000, 1_000], []), bars, rules, '1D', 1, 3);
        // Mua ở nến 2: 12 × 1,03 × 1,01; bán 15 × 0,97 × (1 − 0,01 − 0,02).
        expect(stats.holdReturn).toBeCloseTo((15 * 0.97 * 0.97) / (12 * 1.03 * 1.01) - 1, 12);
    });

    it('holding starts where the strategy could first buy', () => {
        const bars = barsOf([10, 11, 12, 13, 15]);
        /** Mua và giữ từ nến 1, với vài nến bị sửa. */
        const hold = (changes: Record<number, Partial<TestBar>>, to = 4) => {
            const changed = bars.map((bar, index) => ({ ...bar, ...changes[index] }));
            const equity = Array.from({ length: to }, () => 1_000);
            return report(sim(equity, []), changed, RULES, '1D', 1, to).holdReturn;
        };
        const halted = { volume: 0 };
        expect(hold({})).toBeCloseTo(15 / 12 - 1, 12);
        for (const blocked of [halted, { high: 12, low: 12 }, { open: NaN, close: NaN }])
            expect(hold({ 2: blocked })).toBeCloseTo(15 / 13 - 1, 12);
        expect(hold({ 2: halted, 3: halted, 4: halted })).toBeNull();
        // Khoảng một nến: chiến lược không mua được gì, giữ cũng vậy.
        expect(hold({}, 1)).toBeNull();
    });

    it('a strategy that is always in the market equals holding', () => {
        // Vốn mua được chẵn lô ở mọi giá thử, để phần chênh không phải do tiền lẻ.
        const rules = { ...RULES, capital: 12_000 };
        const always = (bars: TestBar[]) => {
            const last = bars.length - 1;
            const buy = bars.map(() => true);
            const sold = simulate(
                bars,
                buy,
                buy.map(() => false),
                rules,
                0,
                last,
            );
            return report(sold, bars, rules, '1D', 0, last);
        };
        const open = always(barsOf([20, 12, 9, 15]));
        expect(open.totalReturn).toBeCloseTo(15 / 12 - 1, 12);
        expect(open.holdReturn).toBeCloseTo(open.totalReturn, 12);
        // Mua và giữ cũng không khớp ở phiên chưa đủ một lô.
        for (const volume of [0, 99]) {
            const halted = always(
                barsOf([20, 12, 10, 15]).map((b, i) => (i === 1 ? { ...b, volume } : b)),
            );
            expect(halted.totalReturn).toBeCloseTo(0.5, 12);
            expect(halted.holdReturn).toBeCloseTo(0.5, 12);
        }
    });

    it('an empty range reports nothing', () => {
        expect(report(sim([], []), [], RULES, '1D', 0, -1)).toMatchObject({
            trades: 0,
            totalReturn: 0,
            holdReturn: null,
            maxDrawdown: 0,
            cagr: null,
            sharpe: null,
            openProfit: null,
        });
    });

    it('refuses a range that is not the one simulated', () => {
        const bars = barsOf([10, 11, 12]);
        // Sai độ dài, rồi đúng độ dài nhưng nằm ngoài các nến.
        for (const [from, to] of [
            [0, 2],
            [2, 3],
            [-1, 0],
        ] as const)
            expect(() => report(sim([1_000, 1_000], []), bars, RULES, '1D', from, to)).toThrow(
                RangeError,
            );
    });
});
