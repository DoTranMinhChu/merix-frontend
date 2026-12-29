import { describe, expect, it } from 'vitest';
import { report, type Rules, type Simulation, type TestBar, type Trade } from '../src/index.js';

const DAY = 86_400_000;
const RULES: Rules = {
    capital: 1_000,
    size: 1,
    fee: 0,
    tax: 0,
    slippage: 0,
    lot: 100,
    settle: 3,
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
        expect(of(equity).sharpe).toBeCloseTo(perBar * Math.sqrt(250), 9);
        expect(of(equity, [trade(1)], 7 * DAY, '1W').sharpe).toBeCloseTo(perBar * Math.sqrt(52), 9);
        expect(of(equity, [trade(1)], 30 * DAY, '1M').sharpe).toBeCloseTo(
            perBar * Math.sqrt(12),
            9,
        );
    });

    it('a perfectly even curve has no sharpe', () => {
        // Cùng 1% mỗi nến: độ lệch chỉ còn sai số làm tròn, chia vào thì ra số khổng lồ.
        expect(of(Array.from({ length: 20 }, (_, i) => 1_000 * 1.01 ** i)).sharpe).toBeNull();
        expect(of([1_000, 1_100]).sharpe).toBeNull();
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
        // Mua 10 × 1,03 × 1,01; bán 15 × 0,97 × (1 − 0,01 − 0,02).
        expect(stats.holdReturn).toBeCloseTo((15 * 0.97 * 0.97) / (10 * 1.03 * 1.01) - 1, 12);
    });

    it('has no holding return when the first bar could not be bought', () => {
        const bars = barsOf([10, 11, 12]);
        const from = (first: Partial<TestBar>) =>
            report(
                sim([1_000, 1_000], []),
                bars.map((bar, index) => (index === 1 ? { ...bar, ...first } : bar)),
                RULES,
                '1D',
                1,
                2,
            ).holdReturn;
        expect(from({})).toBeCloseTo(12 / 11 - 1, 12);
        expect(from({ volume: 0 })).toBeNull();
        expect(from({ high: 11, low: 11 })).toBeNull();
        expect(from({ open: NaN, close: NaN })).toBeNull();
    });

    it('an empty range reports nothing', () => {
        expect(report(sim([], []), [], RULES, '1D', 0, -1)).toMatchObject({
            trades: 0,
            totalReturn: 0,
            holdReturn: null,
            maxDrawdown: 0,
            cagr: null,
            sharpe: null,
        });
    });
});
