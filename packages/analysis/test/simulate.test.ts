import { describe, expect, it } from 'vitest';
import { aggregateBars, sessionTime } from '@merix/market';
import {
    report,
    rulesFor,
    simulate,
    type Rules,
    type Simulation,
    type TestBar,
} from '../src/index.js';

const DAY = 86_400_000;

type Row = readonly [open: number, high: number, low: number, close: number, volume?: number];

function barsOf(rows: readonly Row[]): TestBar[] {
    return rows.map(([open, high, low, close, volume = 1_000], index) => ({
        time: index * DAY,
        open,
        high,
        low,
        close,
        volume,
        isClosed: true,
    }));
}

/** Nến mở và đóng cùng giá, có biên độ để không bị coi là phiên một giá. */
function flat(prices: readonly number[]): TestBar[] {
    return barsOf(prices.map((p) => [p, p + 0.5, p - 0.5, p]));
}

/** Phiên chỉ có một mức giá. */
const single = (price: number): Row => [price, price, price, price];

/** `B` mua, `S` bán, `X` cả hai, `.` không có gì. */
function signals(pattern: string): { buy: boolean[]; sell: boolean[] } {
    return {
        buy: [...pattern].map((mark) => mark === 'B' || mark === 'X'),
        sell: [...pattern].map((mark) => mark === 'S' || mark === 'X'),
    };
}

const FREE: Rules = {
    capital: 10_000,
    size: 1,
    fee: 0,
    tax: 0,
    slippage: 0,
    lot: 100,
    settle: 1,
    grouped: false,
};
const REAL = rulesFor('1D', {
    capital: 10_000,
    size: 1,
    fee: 0.0015,
    tax: 0.001,
    slippage: 0.001,
});

function run(
    bars: readonly TestBar[],
    pattern: string,
    rules: Rules = FREE,
    from = 0,
    to = bars.length - 1,
): Simulation {
    const { buy, sell } = signals(pattern);
    return simulate(bars, buy, sell, rules, from, to);
}

const profitOf = (result: Simulation) => result.trades.reduce((sum, t) => sum + t.profit, 0);

/** Dãy số giả ngẫu nhiên cố định, để test nào hỏng cũng dựng lại được. */
function random(seed: number): () => number {
    let state = seed;
    return () => (state = (state * 48_271) % 2_147_483_647) / 2_147_483_647;
}

/** Thị trường giả có đủ thứ khó: trần sàn cứng, ngừng giao dịch, thiếu giá mở cửa. */
function market(
    seed: number,
    length: number,
): { bars: TestBar[]; buy: boolean[]; sell: boolean[] } {
    const next = random(seed);
    let close = 10 + next() * 40;
    const bars = Array.from({ length }, (_, index): TestBar => {
        const kind = next();
        const before = close;
        close = before * (0.93 + next() * 0.14);
        const base = { time: index * DAY, close, isClosed: true, volume: 1_000 };
        if (kind < 0.1) return { ...base, open: close, high: close, low: close };
        if (kind < 0.2) return { ...base, open: close, high: close, low: close, ohlcFilled: true };
        const open = before * (0.97 + next() * 0.06);
        return {
            ...base,
            open,
            high: Math.max(open, close) * 1.01,
            low: Math.min(open, close) * 0.99,
            volume: kind < 0.3 ? 0 : 1_000,
        };
    });
    return { bars, buy: bars.map(() => next() < 0.25), sell: bars.map(() => next() < 0.25) };
}

describe('a worked example', () => {
    // Vốn 10.000 nghìn đồng, phí 0,15%, thuế bán 0,1%, trượt giá 0,1%, lô 100, T+3 mới bán được.
    const bars = barsOf([
        [20, 20.5, 19.5, 20], //      0: trước khoảng chọn, có tín hiệu mua
        [20, 20.4, 19.8, 20.2], //    1: nến đầu khoảng, có tín hiệu mua
        [20.5, 20.6, 19.9, 20], //    2: mua; có tín hiệu bán
        [20, 20.1, 19.4, 19.5], //    3
        [19.5, 19.6, 18.9, 19], //    4
        single(17.7), //              5: sàn cứng
        [17, 17.5, 16.8, 17.2], //    6: bán được; có tín hiệu mua
        [17.5, 18.2, 17.4, 18], //    7: mua
        [18.1, 18.8, 18, 18.6], //    8: nến cuối, lệnh còn mở
    ]);
    const result = run(bars, 'BBS...B..', REAL, 1, 8);

    // Lệnh 1, mua nến 2: giá 20,5 × 1,001 = 20,5205. Một cổ có phí: 20,5205 × 1,0015 = 20,55128…
    //   10.000 / 20,55128… = 486,6 → 400 cổ. Tiền hàng 400 × 20,5205 = 8.208,2; phí 12,3123.
    //   Chi 8.220,5123; tiền còn 1.779,4877.
    // Tín hiệu bán ở nến 2; sớm nhất bán ở nến 5. Nến 5 một giá 17,7 < 19 (sàn cứng) nên trượt.
    // Bán nến 6: giá 17 × 0,999 = 16,983. Tiền hàng 6.793,2; phí 10,1898; thuế 6,7932.
    //   Thu 6.776,217; tiền 8.555,7047; lỗ 6.776,217 − 8.220,5123 = −1.444,2953.
    // Lệnh 2, mua nến 7: giá 17,5 × 1,001 = 17,5175. Một cổ có phí 17,54377…
    //   8.555,7047 / 17,54377… = 487,7 → 400 cổ. Tiền hàng 7.007; phí 10,5105.
    //   Chi 7.017,5105; tiền còn 1.538,1942.
    // Hết khoảng ở nến 8: giá 18,6 × 0,999 = 18,5814. Tiền hàng 7.432,56; phí 11,14884; thuế 7,43256.
    //   Thu 7.413,9786; lãi 396,4681; vốn cuối 8.952,1728 = 10.000 − 1.444,2953 + 396,4681.
    it('has the trades computed by hand', () => {
        expect(result.trades).toHaveLength(2);
        const [lost, open] = result.trades;
        expect(lost).toMatchObject({
            entryTime: 2 * DAY,
            exitTime: 6 * DAY,
            quantity: 400,
            open: false,
        });
        expect(lost!.entryPrice).toBeCloseTo(20.5205, 9);
        expect(lost!.exitPrice).toBeCloseTo(16.983, 9);
        expect(lost!.profit).toBeCloseTo(-1444.2953, 7);
        expect(open).toMatchObject({
            entryTime: 7 * DAY,
            exitTime: 8 * DAY,
            quantity: 400,
            open: true,
        });
        expect(open!.entryPrice).toBeCloseTo(17.5175, 9);
        expect(open!.exitPrice).toBeCloseTo(18.5814, 9);
        expect(open!.profit).toBeCloseTo(396.4681, 7);
        expect(result.missed).toEqual({ locked: 1, noTrading: 0, tooSmall: 0 });
        expect(result.filledOpens).toBe(0);
    });

    it('has the equity computed by hand on every bar', () => {
        const byHand = [
            10_000, //       1: chưa mua gì
            9_779.4877, //   2: 1.779,4877 + 400 × 20
            9_579.4877, //   3: 1.779,4877 + 400 × 19,5
            9_379.4877, //   4: 1.779,4877 + 400 × 19
            8_859.4877, //   5: 1.779,4877 + 400 × 17,7
            8_555.7047, //   6: đã bán hết
            8_738.1942, //   7: 1.538,1942 + 400 × 18
            8_952.1728, //   8: coi như bán hết, đủ phí
        ];
        expect(result.equity).toHaveLength(byHand.length);
        byHand.forEach((value, index) => expect(result.equity[index]).toBeCloseTo(value, 7));
    });

    it('has the report computed by hand', () => {
        const stats = report(result, bars, REAL, '1D', 1, 8);
        expect(stats.totalReturn).toBeCloseTo(-0.10478272, 10);
        // Mua ở nến 2, nến sớm nhất chiến lược mua được: 20,5 × 1,001 × 1,0015 = 20,55128075;
        // bán 18,6 × 0,999 × 0,9975 = 18,5349465.
        expect(stats.holdReturn).toBeCloseTo(18.5349465 / 20.55128075 - 1, 10);
        // Đỉnh 10.000, đáy 8.555,7047.
        expect(stats.maxDrawdown).toBeCloseTo(0.14442953, 10);
        expect(stats.openProfit).toBeCloseTo(396.4681, 7);
        // Tám phiên không đủ để quy ra năm.
        expect(stats).toMatchObject({
            trades: 1,
            winRate: 0,
            profitFactor: 0,
            cagr: null,
            sharpe: null,
        });
    });
});

describe('when an order fills', () => {
    it('a signal fills at the next open, never on its own bar', () => {
        const bars = barsOf([
            [10, 11, 9, 10],
            [12, 13, 11, 12.5],
            [14, 15, 13, 14.5],
            [16, 17, 15, 16.5],
        ]);
        const { trades } = run(bars, 'B.S.');
        expect(trades).toEqual([
            {
                entryTime: DAY,
                entryPrice: 12,
                exitTime: 3 * DAY,
                exitPrice: 16,
                quantity: 800,
                profit: 3_200,
                open: false,
            },
        ]);
    });

    it('a signal on the last bar does nothing', () => {
        expect(run(flat([10, 10, 10]), '..B').trades).toEqual([]);
        const held = run(flat([10, 10, 10]), 'B.S');
        expect(held.trades).toHaveLength(1);
        expect(held.trades[0]!.open).toBe(true);
    });

    it('the future never changes a past trade', () => {
        for (let seed = 1; seed <= 20; seed += 1) {
            const { bars, buy, sell } = market(seed, 200);
            const whole = simulate(bars, buy, sell, REAL, 0, 199);
            for (const end of [60, 120, 180]) {
                // Đổi hẳn phần sau `end`: chỉ cắt bớt thì không bắt được chỗ đọc nến tương lai.
                const changed = bars.map((bar, index) =>
                    index <= end ? bar : { ...bar, open: 1, high: 2, low: 0.5, close: 1.5 },
                );
                const past = (s: Simulation) =>
                    s.trades.filter((t) => !t.open && t.exitTime <= end * DAY);
                const known = (list: readonly unknown[]) => list.slice(0, end + 1);
                const part = simulate(
                    known(bars) as TestBar[],
                    known(buy) as boolean[],
                    known(sell) as boolean[],
                    REAL,
                    0,
                    end,
                );
                const other = simulate(changed, buy, sell, REAL, 0, 199);
                expect(past(part)).toEqual(past(whole));
                expect(past(other)).toEqual(past(whole));
                // Điểm cuối của phần cắt đã trừ phí bán hết nên không so.
                expect(part.equity.slice(0, end)).toEqual(whole.equity.slice(0, end));
            }
        }
    });

    it('nothing before the chosen range is traded, and its last signal is not filled inside it', () => {
        const bars = flat([10, 10, 10, 10, 10, 10]);
        expect(run(bars, 'BBB...', FREE, 3).trades).toEqual([]);
        const later = run(bars, 'BBBB..', FREE, 3);
        expect(later.trades.map((t) => t.entryTime)).toEqual([4 * DAY]);
        expect(later.equity).toHaveLength(3);
    });

    it('nothing after the chosen range is read', () => {
        const bars = flat([10, 10, 12, 50, 90]);
        const result = run(bars, 'B...S', FREE, 0, 2);
        expect(result.trades).toHaveLength(1);
        expect(result.trades[0]).toMatchObject({ exitTime: 2 * DAY, exitPrice: 12, open: true });
        expect(result.equity).toHaveLength(3);
    });

    it('ignores a buy while holding and a sell while flat', () => {
        const { trades } = run(flat([10, 10, 10, 10, 10]), 'SBB.S');
        expect(trades).toHaveLength(1);
        expect(trades[0]!.entryTime).toBe(2 * DAY);
    });

    it('sells and does not buy back at the same open when both signals are set', () => {
        const { trades } = run(flat([10, 11, 12, 13, 14]), 'B.X..');
        expect(trades).toHaveLength(1);
        expect(trades[0]).toMatchObject({ entryTime: DAY, exitTime: 3 * DAY, open: false });
    });

    it('a sell signal is used up by its sale', () => {
        const { trades } = run(flat([10, 10, 10, 10, 10, 10, 10]), 'B.SB...');
        expect(trades.map((t) => [t.entryTime, t.open])).toEqual([
            [DAY, false],
            [4 * DAY, true],
        ]);
    });

    it('a sell signal older than the purchase is not kept', () => {
        const { trades } = run(flat([10, 11, 12, 13]), 'X...');
        expect(trades).toHaveLength(1);
        expect(trades[0]).toMatchObject({ entryTime: DAY, open: true });
    });

    it('does nothing without bars or signals', () => {
        expect(simulate([], [], [], FREE, 0, -1)).toMatchObject({ trades: [], equity: [] });
        expect(run(flat([10, 11]), '..').trades).toEqual([]);
    });

    it('refuses a range that is not inside the bars', () => {
        const bars = flat([10, 11]);
        for (const [from, to] of [
            [0, 2],
            [-1, 1],
            [NaN, 1],
            [0, NaN],
            [0.5, 1],
            [0, 0.5],
            [2, 0],
        ] as const) {
            expect(() => run(bars, 'B.', FREE, from, to)).toThrow(RangeError);
            const sim = run(bars, 'B.');
            expect(() => report(sim, bars, FREE, '1D', from, to)).toThrow(RangeError);
        }
    });

    it('refuses signals that do not line up with the bars', () => {
        const bars = flat([10, 11, 12]);
        const three = [true, false, false];
        for (const wrong of [[], [true], [...three, true]]) {
            expect(() => simulate(bars, wrong, three, FREE, 0, 2)).toThrow(RangeError);
            expect(() => simulate(bars, three, wrong, FREE, 0, 2)).toThrow(RangeError);
        }
    });
});

describe('money', () => {
    it('equity ends at capital plus every profit', () => {
        let open = 0;
        for (let seed = 1; seed <= 100; seed += 1) {
            const { bars, buy, sell } = market(seed, 150);
            const result = simulate(bars, buy, sell, REAL, 0, 149);
            expect(result.trades.length).toBeGreaterThan(0);
            if (result.trades.at(-1)!.open) open += 1;
            expect(result.equity.at(-1)).toBeCloseTo(REAL.capital + profitOf(result), 6);

            // Báo cáo tách lệnh còn mở ra mà không làm mất đồng nào.
            const stats = report(result, bars, REAL, '1D', 0, 149);
            const closed = profitOf({ ...result, trades: result.trades.filter((t) => !t.open) });
            expect(stats.openProfit === null).toBe(!result.trades.at(-1)!.open);
            expect(closed + (stats.openProfit ?? 0)).toBeCloseTo(
                stats.totalReturn * REAL.capital,
                6,
            );
        }
        // Phải có cả hai trường hợp thì test mới có nghĩa.
        expect(open).toBeGreaterThan(10);
        expect(open).toBeLessThan(100);
    });

    it('never spends more than the cash it has', () => {
        for (let seed = 1; seed <= 100; seed += 1) {
            const { bars, buy, sell } = market(seed, 150);
            let cash = REAL.capital;
            for (const t of simulate(bars, buy, sell, REAL, 0, 149).trades) {
                expect(t.quantity * t.entryPrice * (1 + REAL.fee)).toBeLessThanOrEqual(cash + 1e-9);
                cash += t.profit;
            }
        }
    });

    it('fees, tax and slippage hit the bar they are paid on', () => {
        const bars = flat([10, 10, 10, 10]);
        // Mua 900 cổ ở 10,1 cộng phí 1% là 9.180,9; bán ở 9,9 trừ phí 1% và thuế 2% là 8.642,7.
        const rules = { ...FREE, fee: 0.01, tax: 0.02, slippage: 0.01 };
        const { equity } = run(bars, 'B.S.', rules);
        expect(equity[0]).toBe(10_000);
        expect(equity[1]).toBeCloseTo(10_000 - 9_180.9 + 9_000, 8);
        expect(equity[2]).toBeCloseTo(9_819.1, 8);
        expect(equity[3]).toBeCloseTo(10_000 - 9_180.9 + 8_642.7, 8);
    });

    it('buying on the last bar already costs the way out', () => {
        const rules = { ...FREE, fee: 0.01, tax: 0.02, slippage: 0.01 };
        const { equity, trades } = run(flat([10, 10]), 'B.', rules);
        expect(trades[0]).toMatchObject({ entryTime: DAY, exitTime: DAY, open: true });
        expect(equity.at(-1)).toBeCloseTo(9_461.8, 8);
    });

    it('whole lots of 100 only', () => {
        // 10.000 / 11 = 909 cổ → 900.
        expect(run(flat([11, 11]), 'B.').trades[0]!.quantity).toBe(900);
        // Đúng 1.000 cổ khi không phí; thêm phí 0,15% thì chỉ còn 900.
        expect(run(flat([10, 10]), 'B.').trades[0]!.quantity).toBe(1_000);
        expect(run(flat([10, 10]), 'B.', { ...FREE, fee: 0.0015 }).trades[0]!.quantity).toBe(900);
        expect(run(flat([10, 10]), 'B.', { ...FREE, slippage: 0.001 }).trades[0]!.quantity).toBe(
            900,
        );
        // Nửa vốn: 5.000 / 11 = 454 → 400.
        expect(run(flat([11, 11]), 'B.', { ...FREE, size: 0.5 }).trades[0]!.quantity).toBe(400);
    });

    it('buying and selling at one price without costs is exactly even', () => {
        const next = random(7);
        for (let i = 0; i < 2_000; i += 1) {
            const price = 1 + next() * 90;
            const { trades } = run(flat([price, price, price, price]), 'B.S.');
            expect(trades[0]!.profit).toBe(0);
        }
    });

    it('rounding never spends a hair more than the cash', () => {
        // 37.500 × 1,36 trong số thực là 51.000,00000000001: hơn tiền đang có, nên bớt một lô.
        const bars = flat([1.36, 1.36, 1.36]);
        const { trades } = run(bars, 'B..', { ...FREE, capital: 51_000 });
        expect(37_500 * 1.36).toBeGreaterThan(51_000);
        expect(trades[0]!.quantity).toBe(37_400);
    });

    it('sizes the next trade from the cash left after a loss', () => {
        const bars = barsOf([
            [10, 10.5, 9.5, 10],
            [10, 10.5, 9.5, 10],
            [10, 10.5, 9.5, 10],
            [5, 5.5, 4.5, 5],
            [10, 10.5, 9.5, 10],
        ]);
        // Mua 1.000 ở 10, bán ở 5 còn 5.000; mua lại ở 10 chỉ được 500.
        const { trades } = run(bars, 'B.SB.');
        expect(trades.map((t) => t.quantity)).toEqual([1_000, 500]);
    });

    it('too little money buys nothing and is counted', () => {
        const result = run(flat([101, 101, 101]), 'BB.');
        expect(result.trades).toEqual([]);
        expect(result.missed).toEqual({ locked: 0, noTrading: 0, tooSmall: 2 });
        expect(result.equity).toEqual([10_000, 10_000, 10_000]);
    });
});

describe('Vietnamese settlement', () => {
    const daily: Rules = { ...FREE, settle: REAL.settle };

    it('shares bought today cannot be sold for three sessions', () => {
        const { trades } = run(flat([10, 10, 11, 12, 13, 14]), 'BSSSSS', daily);
        expect(trades[0]).toMatchObject({ entryTime: DAY, exitTime: 4 * DAY, exitPrice: 13 });
    });

    it('an early sell signal waits', () => {
        // Chỉ có đúng một tín hiệu, ngay ở nến mua.
        const result = run(flat([10, 10, 11, 12, 13, 14]), 'BS....', daily);
        expect(result.trades[0]).toMatchObject({ exitTime: 4 * DAY, open: false });
        // Chờ hàng về không phải lệnh hụt.
        expect(result.missed).toEqual({ locked: 0, noTrading: 0, tooSmall: 0 });
    });

    it('weekly bars sell from the next bar', () => {
        for (const timeframe of ['1W', '1M'] as const) {
            const { trades } = run(flat([10, 10, 11, 12]), 'BS..', {
                ...FREE,
                settle: rulesFor(timeframe, REAL).settle,
            });
            expect(trades[0]).toMatchObject({ entryTime: DAY, exitTime: 2 * DAY });
        }
    });
});

describe('grouped bars follow their first session', () => {
    const weekly: Rules = { ...FREE, settle: 1, grouped: true };
    type Session = readonly [date: string, open: number, more?: Partial<TestBar>];
    /** Nến tuần gộp thật từ các phiên; giá đóng cửa bằng giá mở cửa, có biên độ. */
    const weeksOf = (sessions: readonly Session[]): TestBar[] =>
        aggregateBars(
            sessions.map(([date, open, more]) => ({
                time: sessionTime(date),
                open,
                high: open + 0.5,
                low: open - 0.5,
                close: open,
                volume: 1_000,
                isClosed: true,
                ...more,
            })),
            '1W',
        );
    const one = (price: number): Partial<TestBar> => ({ high: price, low: price });
    /** Hai tuần đủ phiên, tuần sau mở đầu bằng `monday`. */
    const after = (monday: Session): TestBar[] =>
        weeksOf([
            ['2026-06-01', 10],
            ['2026-06-02', 10],
            ['2026-06-03', 10],
            monday,
            ['2026-06-09', 11],
            ['2026-06-10', 11],
        ]);

    it('a week opening with a locked, halted or filled session is judged by that session', () => {
        const locked = run(after(['2026-06-08', 10.7, one(10.7)]), 'B.', weekly);
        expect(locked.trades).toEqual([]);
        expect(locked.missed).toEqual({ locked: 1, noTrading: 0, tooSmall: 0 });

        const halted = run(after(['2026-06-08', 10, { volume: 0 }]), 'B.', weekly);
        expect(halted.trades).toEqual([]);
        expect(halted.missed).toEqual({ locked: 0, noTrading: 1, tooSmall: 0 });

        const filled = run(
            after(['2026-06-08', 10.7, { ...one(10.7), ohlcFilled: true }]),
            'B.',
            weekly,
        );
        expect(filled.trades[0]).toMatchObject({ entryPrice: 10.7 });
        expect(filled.filledOpens).toBe(1);

        // Phiên bị lấp khớp ở giá đóng cửa của chính phiên ấy, không phải của cả tuần.
        const close = run(
            after(['2026-06-08', 10, { open: 10.4, ohlcFilled: true }]),
            'B.',
            weekly,
        );
        expect(close.trades[0]).toMatchObject({ entryPrice: 10 });
    });

    it('a locked first session down keeps the position until the next week', () => {
        const bars = weeksOf([
            ['2026-06-01', 10],
            ...['2026-06-08', '2026-06-09', '2026-06-10'].map((date): Session => [date, 10]),
            ['2026-06-15', 9.3, one(9.3)],
            ['2026-06-16', 9],
            ['2026-06-22', 8.8],
        ]);
        const result = run(bars, 'BS..', weekly);
        expect(result.missed.locked).toBe(1);
        expect(result.trades[0]).toMatchObject({
            exitTime: sessionTime('2026-06-22'),
            exitPrice: 8.8,
        });
    });

    it('shares bought in a short week wait for three sessions', () => {
        const short = (sessions: number) =>
            weeksOf([
                ['2026-02-02', 10],
                ...['2026-02-09', '2026-02-10', '2026-02-11']
                    .slice(0, sessions)
                    .map((date): Session => [date, 10]),
                ['2026-02-23', 11],
                ['2026-02-24', 11],
                ['2026-03-02', 12],
            ]);
        const exit = (sessions: number) => run(short(sessions), 'BS..', weekly).trades[0]!.exitTime;
        expect(exit(3)).toBe(sessionTime('2026-02-23'));
        expect(exit(2)).toBe(sessionTime('2026-03-02'));
        expect(exit(1)).toBe(sessionTime('2026-03-02'));
    });

    /** Chạy cả mô phỏng lẫn báo cáo: hai nơi luật gặp nến. */
    const both = (bars: readonly TestBar[], rules: Rules, message: RegExp) => {
        const equity = bars.map(() => rules.capital);
        const missed = { locked: 0, noTrading: 0, tooSmall: 0 };
        const last = bars.length - 1;
        expect(() => run(bars, 'B.', rules)).toThrow(RangeError);
        expect(() => run(bars, 'B.', rules)).toThrow(message);
        const sim: Simulation = { trades: [], equity, missed, filledOpens: 0 };
        expect(() => report(sim, bars, rules, '1W', 0, last)).toThrow(RangeError);
        expect(() => report(sim, bars, rules, '1W', 0, last)).toThrow(message);
    };

    it('grouped rules refuse a bar that lost its first session or session count', () => {
        const bars = after(['2026-06-08', 10.7, one(10.7)]);
        // Chỉ một nến thiếu, và là nến cuối, cũng đủ để từ chối.
        const without = (...fields: ('first' | 'sessions')[]) =>
            bars.map((bar, index) =>
                index === 1
                    ? (Object.fromEntries(
                          Object.entries(bar).filter(([key]) => !fields.includes(key as 'first')),
                      ) as unknown as TestBar)
                    : bar,
            );
        both(without('first', 'sessions'), weekly, /bar 1 .*lacks first, sessions/);
        both(without('first'), weekly, /bar 1 .*lacks first$/);
        both(without('sessions'), weekly, /bar 1 .*lacks sessions$/);
        // JSON đổi trường hỏng thành `null`: vẫn là thiếu.
        const nulls = bars.map((bar) => ({ ...bar, sessions: null }) as unknown as TestBar);
        both(nulls, weekly, /bar 0 .*lacks sessions$/);
    });

    it('daily rules refuse a grouped bar', () => {
        const bars = after(['2026-06-08', 10]);
        both(bars, { ...FREE, settle: 3 }, /bar 0 .*has first, sessions/);
        const { first: _, ...counted } = bars[1]!;
        both([flat([10])[0]!, counted], FREE, /bar 1 .*has sessions$/);
    });

    it('a second purchase counts its own sessions', () => {
        const bars = weeksOf([
            ...['2026-01-05', '2026-01-12', '2026-01-13', '2026-01-14'].map((date): Session => [
                date,
                10,
            ]),
            ['2026-01-19', 10],
            ['2026-01-20', 10],
            ['2026-01-26', 10],
            ['2026-02-02', 10],
            ['2026-02-09', 10],
            ['2026-02-23', 10],
        ]);
        // Tuần: 1 | 3 | 2 | 1 | 1 | 1 | 1 phiên. Mua tuần 2, bán tuần 3; mua tuần 4, đủ 3 phiên ở tuần 7.
        const { trades } = run(bars, 'BSBS...', weekly);
        expect(trades.map((t) => [t.entryTime, t.exitTime])).toEqual([
            [sessionTime('2026-01-12'), sessionTime('2026-01-19')],
            [sessionTime('2026-01-26'), sessionTime('2026-02-23')],
        ]);
    });
});

describe('sessions nobody could trade', () => {
    it('a session with less than one lot traded fills nothing', () => {
        const day = (volume: number): Row => [10, 10.5, 9.5, 10, volume];
        const bought = (volume: number) => run(barsOf([day(1_000), day(volume)]), 'B.');
        expect(bought(99)).toMatchObject({ trades: [], missed: { noTrading: 1 } });
        expect(bought(100).trades).toHaveLength(1);
        // Bán thì thử lại ở phiên sau.
        const sold = run(barsOf([1_000, 1_000, 1_000, 3, 100].map(day)), 'B.S..');
        expect(sold.trades[0]).toMatchObject({ exitTime: 4 * DAY, open: false });
        expect(sold.missed.noTrading).toBe(1);
    });

    it('a one-price session up cannot be bought, down cannot be sold and is retried', () => {
        const up = run(barsOf([[10, 10.5, 9.5, 10], single(10.7), [11, 11.5, 10.5, 11]]), 'B..');
        expect(up.trades).toEqual([]);
        expect(up.missed.locked).toBe(1);

        const down = run(
            barsOf([
                [10, 10.5, 9.5, 10],
                [10, 10.5, 9.5, 10],
                [10, 10.5, 9.5, 10],
                single(9.3),
                single(8.7),
                [8.5, 9, 8, 8.8],
            ]),
            'B.S...',
        );
        expect(down.missed.locked).toBe(2);
        expect(down.trades[0]).toMatchObject({ exitTime: 5 * DAY, exitPrice: 8.5, open: false });
    });

    it('a one-price session only blocks the crowded side', () => {
        const ceilingSale = run(
            barsOf([[10, 10.5, 9.5, 10], [10, 10.5, 9.5, 10], [10, 10.5, 9.5, 10], single(10.7)]),
            'B.S.',
        );
        expect(ceilingSale.trades[0]).toMatchObject({ exitPrice: 10.7, open: false });
        const floorBuy = run(barsOf([[10, 10.5, 9.5, 10], single(9.3)]), 'B.');
        expect(floorBuy.trades[0]).toMatchObject({ entryPrice: 9.3 });
    });

    it('a one-price session at an unchanged price trades both ways', () => {
        const quiet = barsOf([single(10), single(10), single(10), single(10)]);
        const result = run(quiet, 'B.S.');
        expect(result.trades).toHaveLength(1);
        expect(result.trades[0]!.open).toBe(false);
        expect(result.missed.locked).toBe(0);
    });

    it('compares with the last known close, also before the chosen range', () => {
        // Nến 1 không có giá: phiên trần ở nến 2 phải so với 10 của nến 0.
        const gap = barsOf([[10, 10.5, 9.5, 10], [NaN, NaN, NaN, NaN, 0], single(10.7)]);
        expect(run(gap, '.B.').missed.locked).toBe(1);
    });

    it('a locked session still marks the position down', () => {
        const bars = barsOf([
            [10, 10.5, 9.5, 10],
            [10, 10.5, 9.5, 10],
            [10, 10.5, 9.5, 10],
            single(9.3),
        ]);
        const result = run(bars, 'B.S.');
        expect(result.trades[0]).toMatchObject({ open: true, exitPrice: 9.3 });
        expect(result.equity.at(-1)).toBeCloseTo(9_300, 8);
    });

    it('a session with a filled open is not a locked one', () => {
        const bars: TestBar[] = [
            ...barsOf([[10, 10.5, 9.5, 10]]),
            { ...barsOf([single(10.7)])[0]!, time: DAY, ohlcFilled: true },
        ];
        const result = run(bars, 'B.');
        expect(result.trades[0]).toMatchObject({ entryPrice: 10.7 });
        expect(result.filledOpens).toBe(1);
        expect(result.missed.locked).toBe(0);
    });

    it('a missing open uses the close of that session and is counted', () => {
        for (const open of [NaN, 0]) {
            const result = run(
                barsOf([
                    [10, 10.5, 9.5, 10],
                    [open, 12, 9, 11],
                ]),
                'B.',
            );
            expect(result.trades[0]).toMatchObject({ entryPrice: 11 });
            expect(result.filledOpens).toBe(1);
        }
    });

    it('a sale at a filled open is counted too, an order that does not fill is not', () => {
        const day = (index: number, more: Partial<TestBar>): TestBar => ({
            ...flat([10, 10, 10, 10, 10])[index]!,
            ...more,
        });
        const filled = { open: 9, high: 9, low: 9, close: 9, ohlcFilled: true };
        const bars = [day(0, {}), day(1, {}), day(2, {}), day(3, filled), day(4, {})];
        const sold = run(bars, 'B.S..');
        expect(sold.trades[0]).toMatchObject({ exitTime: 3 * DAY, exitPrice: 9, open: false });
        expect(sold.filledOpens).toBe(1);

        const halted = run(
            [...bars.slice(0, 3), day(3, { ...filled, volume: 0 }), bars[4]!],
            'B.S..',
        );
        expect(halted.filledOpens).toBe(0);
        const small = run([day(0, {}), day(1, { ...filled, open: 200, close: 200 })], 'B.');
        expect(small).toMatchObject({ filledOpens: 0, missed: { tooSmall: 1 } });
    });

    it('a position is never valued at a price from before it was bought', () => {
        const bars = barsOf([
            [20, 20.5, 19.5, 20],
            [10, 10.5, 9.5, NaN],
            [10, 10.5, 9.5, NaN],
        ]);
        const result = run(bars, 'B..');
        expect(result.equity).toEqual([10_000, 10_000, 10_000]);
        expect(result.trades[0]).toMatchObject({ exitPrice: 10, profit: 0, open: true });
        expect(report(result, bars, FREE, '1D', 0, 2).holdReturn).toBe(0);
        // Giá để định giá là giá thị trường lúc mua, chưa cộng trượt giá.
        const slipped = run(bars, 'B..', { ...FREE, slippage: 0.01 });
        expect(slipped.equity[1]).toBeCloseTo(10_000 - 900 * 0.1, 8);
    });

    it('no volume means no fill', () => {
        const { volume: _, ...unknown } = barsOf([[10, 10.5, 9.5, 10]])[0]!;
        const zero = barsOf([[10, 10.5, 9.5, 10, 0]])[0]!;
        const traded = flat([10, 10, 10, 10, 10]);
        for (const halted of [zero, unknown]) {
            const at = (...indexes: number[]) =>
                traded.map((bar, i) => (indexes.includes(i) ? { ...halted, time: bar.time } : bar));
            const buying = run(at(1), 'B....');
            // Mua hụt thì bỏ, không dời sang phiên sau.
            expect(buying.trades).toEqual([]);
            expect(buying.missed.noTrading).toBe(1);
            const selling = run(at(3), 'B.S..');
            expect(selling.trades[0]).toMatchObject({ exitTime: 4 * DAY, open: false });
            expect(selling.missed.noTrading).toBe(1);
        }
    });

    it('a bar without any price fills nothing and keeps the last value', () => {
        const bars = barsOf([
            [10, 10.5, 9.5, 10],
            [10, 10.5, 9.5, 10],
            [0, 0, 0, 0],
            [NaN, NaN, NaN, NaN],
        ]);
        const result = run(bars, 'BS..');
        expect(result.missed.noTrading).toBe(2);
        expect(result.equity).toEqual([10_000, 10_000, 10_000, 10_000]);
        expect(result.trades[0]).toMatchObject({ exitPrice: 10, open: true });
    });
});

describe('rulesFor', () => {
    const input = { capital: 100_000, size: 1, fee: 0.0015, tax: 0.001, slippage: 0.001 };

    it('adds the lot and the settlement of the timeframe', () => {
        expect(rulesFor('1D', input)).toEqual({ ...input, lot: 100, settle: 3, grouped: false });
        for (const timeframe of ['1W', '1M'] as const)
            expect(rulesFor(timeframe, input)).toMatchObject({ settle: 1, grouped: true });
    });

    it('refuses costs and sizes that make no sense instead of changing them', () => {
        for (const bad of [
            { fee: -0.001 },
            { tax: 0.0501 },
            { slippage: NaN },
            { size: 0 },
            { size: 1.1 },
            { capital: 0 },
            { capital: Infinity },
        ])
            expect(() => rulesFor('1D', { ...input, ...bad })).toThrow(RangeError);
        expect(rulesFor('1D', { ...input, fee: 0, tax: 0.05 })).toMatchObject({
            fee: 0,
            tax: 0.05,
        });
    });

    it('refuses what JSON and form fields can bring: null, text, a custom timeframe', () => {
        for (const name of ['capital', 'size', 'fee', 'tax', 'slippage'] as const)
            for (const bad of [null, undefined, '0.001', true])
                expect(() =>
                    rulesFor('1D', { ...input, [name]: bad } as unknown as typeof input),
                ).toThrow(RangeError);
        for (const timeframe of ['3D', '2W', '', null])
            expect(() => rulesFor(timeframe as '1D', input)).toThrow(RangeError);
    });
});
