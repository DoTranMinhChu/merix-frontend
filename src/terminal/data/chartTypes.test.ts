// Dựa trên broker_intelligence `frontend/test/chart-types.test.ts` (`750b1eb`); đã sửa: đổi import,
// thêm ca của `transformBars` và `KEEPS_TIME`. Giữ đủ 46 ca của BI (không có ca `liveStep`/`applyDrawn`).
// Extended chart types: Heikin Ashi, Renko, Point & Figure, Kagi, and Line
// Break, each a pure transformation of the bars already on the chart.
import { describe, expect, it } from 'vitest';
import type { Bar } from '@merix/chart';
import { DEFAULT_CHART_TYPE_PARAMS } from '../workspace/storage';
import {
    KEEPS_TIME,
    MAX_DRAWN_BARS,
    TOO_FINE,
    KagiStream,
    PointAndFigureStream,
    RenkoStream,
    averageTrueRange,
    heikinAshi,
    kagi,
    lineBreak,
    pointAndFigure,
    renko,
    resolveSize,
    transformBars,
} from './chartTypes';

const DAY = 86_400_000;

function bar(time: number, open: number, high: number, low: number, close: number): Bar {
    return { time, open, high, low, close, isClosed: true };
}

function series(closes: readonly number[]): Bar[] {
    return closes.map((close, i) =>
        bar(i * DAY, close, close + 1, close - 1, close + (i % 2 === 0 ? 0.5 : -0.5)),
    );
}

describe('Heikin Ashi', () => {
    it('gives one bar per bar, never more or fewer', () => {
        expect(heikinAshi(series([10, 11, 12]))).toHaveLength(3);
    });

    it('opens the first bar at the midpoint of its own open and close', () => {
        const bars = series([10]);
        expect(heikinAshi(bars)[0]!.open).toBeCloseTo((bars[0]!.open + bars[0]!.close) / 2, 6);
    });

    it('opens every later bar at the midpoint of the previous HA bar', () => {
        const [first, second] = heikinAshi(series([10, 12]));
        expect(second!.open).toBeCloseTo((first!.open + first!.close) / 2, 6);
    });

    it('closes each bar at the average of its own OHLC', () => {
        const raw = bar(0, 10, 14, 8, 12);
        const [ha] = heikinAshi([raw]);
        expect(ha!.close).toBeCloseTo((10 + 14 + 8 + 12) / 4, 6);
    });

    it('never reports a high below its own open or close', () => {
        for (const ha of heikinAshi(series([10, 30, 5, 40, 2]))) {
            expect(ha.high).toBeGreaterThanOrEqual(Math.max(ha.open, ha.close));
        }
    });

    it('never reports a low above its own open or close', () => {
        for (const ha of heikinAshi(series([10, 30, 5, 40, 2]))) {
            expect(ha.low).toBeLessThanOrEqual(Math.min(ha.open, ha.close));
        }
    });

    it('keeps the original time and volume', () => {
        const raw = [{ ...bar(1_000, 10, 11, 9, 10.5), volume: 500 }];
        const [ha] = heikinAshi(raw);
        expect(ha!.time).toBe(1_000);
        expect(ha!.volume).toBe(500);
    });

    it('gives nothing for nothing', () => {
        expect(heikinAshi([])).toEqual([]);
    });
});

describe('Renko', () => {
    it('refuses a box size of zero or less rather than looping forever', () => {
        expect(renko(series([10, 20, 30]), 0)).toEqual([]);
        expect(renko(series([10, 20, 30]), -5)).toEqual([]);
    });

    it('draws nothing for a move smaller than one box', () => {
        expect(renko(series([100, 100.1, 100.2]), 10)).toEqual([]);
    });

    it('draws one brick per box the price actually crossed', () => {
        // 100 to 130 in boxes of 10 is exactly three bricks.
        const bricks = renko([bar(0, 100, 100, 100, 100), bar(1, 130, 130, 130, 130)], 10);
        expect(bricks).toHaveLength(3);
    });

    it('every brick is exactly one box tall', () => {
        const bricks = renko([bar(0, 100, 100, 100, 100), bar(1, 145, 145, 145, 145)], 10);
        for (const brick of bricks) {
            expect(Math.abs(brick.close - brick.open)).toBeCloseTo(10, 6);
        }
    });

    it('bricks run up when price rises and down when it falls', () => {
        const up = renko([bar(0, 100, 100, 100, 100), bar(1, 130, 130, 130, 130)], 10);
        expect(up.every((brick) => brick.close > brick.open)).toBe(true);

        const down = renko([bar(0, 100, 100, 100, 100), bar(1, 70, 70, 70, 70)], 10);
        expect(down.every((brick) => brick.close < brick.open)).toBe(true);
    });

    it('chains bricks from where the last one left off', () => {
        const bricks = renko([bar(0, 100, 100, 100, 100), bar(1, 125, 125, 125, 125)], 10);
        for (let i = 1; i < bricks.length; i += 1) {
            expect(bricks[i]!.open).toBeCloseTo(bricks[i - 1]!.close, 6);
        }
    });

    it('gives every brick its own strictly later time, even several from one source bar', () => {
        // 100 to 130 in one bar is three bricks that would otherwise all carry
        // that one bar's own timestamp — a series store that requires strictly
        // increasing times would refuse the second and third outright.
        const bricks = renko([bar(0, 100, 100, 100, 100), bar(1, 130, 130, 130, 130)], 10);
        expect(bricks).toHaveLength(3);
        for (let i = 1; i < bricks.length; i += 1) {
            expect(bricks[i]!.time).toBeGreaterThan(bricks[i - 1]!.time);
        }
    });
});

describe('Kagi', () => {
    it('refuses a reversal of zero or less', () => {
        expect(kagi(series([10, 20, 30]), 0)).toEqual([]);
    });

    it('draws one line for a run that never reverses by enough', () => {
        const line = kagi(
            [bar(0, 100, 100, 100, 100), bar(1, 105, 105, 105, 105), bar(2, 110, 110, 110, 110)],
            20,
        );
        expect(line).toHaveLength(1);
    });

    it('draws a new line once price reverses past the threshold', () => {
        const lines = kagi(
            [bar(0, 100, 100, 100, 100), bar(1, 130, 130, 130, 130), bar(2, 90, 90, 90, 90)],
            20,
        );
        expect(lines.length).toBeGreaterThan(1);
        // The last line turned down from the peak.
        expect(lines.at(-1)!.close).toBeLessThan(lines.at(-1)!.open);
    });

    it('does not reverse on a move smaller than the threshold', () => {
        const lines = kagi(
            [bar(0, 100, 100, 100, 100), bar(1, 130, 130, 130, 130), bar(2, 120, 120, 120, 120)],
            20,
        );
        // A pullback of 10 against a 20-point threshold is still the one line.
        expect(lines).toHaveLength(1);
    });
});

describe('Point and Figure', () => {
    it('refuses a box size of zero or less', () => {
        expect(pointAndFigure(series([10, 20]), 0, 3)).toEqual([]);
    });

    it('draws nothing for a move smaller than one box', () => {
        expect(pointAndFigure(series([100, 100.1]), 10, 3)).toEqual([]);
    });

    it('starts a new column only after the reversal count is met', () => {
        // Up 3 boxes, back down 2: not yet a 3-box reversal, so still one column.
        const columns = pointAndFigure(
            [bar(0, 100, 100, 100, 100), bar(1, 130, 130, 130, 130), bar(2, 110, 110, 110, 110)],
            10,
            3,
        );
        expect(columns).toHaveLength(1);
    });

    it('starts a new column once the reversal count is met', () => {
        const columns = pointAndFigure(
            [bar(0, 100, 100, 100, 100), bar(1, 130, 130, 130, 130), bar(2, 90, 90, 90, 90)],
            10,
            3,
        );
        expect(columns.length).toBeGreaterThan(1);
    });

    it('marks an X column rising and an O column falling', () => {
        const columns = pointAndFigure(
            [bar(0, 100, 100, 100, 100), bar(1, 130, 130, 130, 130), bar(2, 90, 90, 90, 90)],
            10,
            3,
        );
        expect(columns[0]!.close).toBeGreaterThan(columns[0]!.open);
        expect(columns.at(-1)!.close).toBeLessThan(columns.at(-1)!.open);
    });
});

describe('Line Break', () => {
    /** A bar that opens just under its close, so the first one draws an up line. */
    const up = (time: number, close: number): Bar =>
        bar(time, close - 0.5, close, close - 0.5, close);
    const at = (time: number, close: number): Bar => bar(time, close, close, close, close);

    it('refuses a line count of zero or less', () => {
        expect(lineBreak(series([10, 20, 30]), 0)).toEqual([]);
    });

    it('draws a new line of the same colour for every close beyond the last line', () => {
        const lines = lineBreak([up(0, 100), up(1, 101), up(2, 102), up(3, 103), up(4, 104)], 3);
        expect(lines).toHaveLength(5);
        expect(lines.every((line) => line.close > line.open)).toBe(true);
        // Each starts where the one before ended.
        for (let i = 1; i < lines.length; i += 1) expect(lines[i]!.open).toBe(lines[i - 1]!.close);
    });

    it('draws nothing for a close that neither extends nor breaks', () => {
        const lines = lineBreak([up(0, 100), at(1, 103), at(2, 101)], 3);
        expect(lines).toHaveLength(2);
    });

    it('reverses only when the close breaks the extreme of the last three lines', () => {
        // Lines 99.5→100, 100→101, 101→102, 102→103: the last three span 100..103.
        const rising = [up(0, 100), at(1, 101), at(2, 102), at(3, 103)];
        expect(lineBreak([...rising, at(4, 100.5)], 3)).toHaveLength(4);
        expect(lineBreak([...rising, at(4, 100)], 3)).toHaveLength(4);
        const broken = lineBreak([...rising, at(4, 99.9)], 3);
        expect(broken).toHaveLength(5);
        // Down, from where the latest line began.
        expect(broken.at(-1)!.open).toBe(102);
        expect(broken.at(-1)!.close).toBe(99.9);
    });

    it('with fewer lines than N, a reversal breaks all there are', () => {
        const lines = lineBreak([up(0, 100), at(1, 101), at(2, 99.4)], 3);
        expect(lines).toHaveLength(3);
        expect(lines.at(-1)!.close).toBeLessThan(lines.at(-1)!.open);
    });

    it("gives every line its own bar's time", () => {
        const lines = lineBreak([up(0, 100), at(5, 101), at(9, 102)], 3);
        expect(lines.map((line) => line.time)).toEqual([0, 5, 9]);
    });
});

describe('box and reversal sizes', () => {
    it("ATR(14) is Wilder's average of the true range", () => {
        // Every bar spans 2 and closes where it opened: the true range is always 2.
        const flat = Array.from({ length: 30 }, (_, i) => bar(i, 10, 11, 9, 10));
        expect(averageTrueRange(flat, 14)).toBeCloseTo(2, 6);
    });

    it('has no ATR without enough bars', () => {
        expect(averageTrueRange(series([10, 11]), 14)).toBeNull();
    });

    it('sizes by ATR, by a percent of the latest close, or by a fixed amount', () => {
        const flat = Array.from({ length: 30 }, (_, i) => bar(i, 50, 51, 49, 50));
        expect(resolveSize({ kind: 'atr', value: 14 }, flat)).toBeCloseTo(2, 6);
        expect(resolveSize({ kind: 'percent', value: 1 }, flat)).toBeCloseTo(0.5, 6);
        expect(resolveSize({ kind: 'fixed', value: 3 }, flat)).toBe(3);
    });

    it('an ATR box gives a Renko a brick count that does not depend on the price level', () => {
        const walk = (scale: number): Bar[] =>
            Array.from({ length: 250 }, (_, i) => {
                const close = scale * (100 + 10 * Math.sin(i / 7));
                return bar(i, close, close * 1.01, close * 0.99, close);
            });
        const cheap = walk(1);
        const dear = walk(40);
        const bricks = (bars: Bar[]): number =>
            renko(bars, resolveSize({ kind: 'atr', value: 14 }, bars)).length;
        expect(bricks(cheap)).toBeGreaterThanOrEqual(20);
        expect(bricks(dear)).toBe(bricks(cheap));
    });
});

describe('RenkoStream', () => {
    it('emits nothing until a close has actually moved a full box', () => {
        const stream = new RenkoStream([], 10);
        expect(stream.next(bar(0, 100, 100, 100, 100))).toEqual([]);
        expect(stream.next(bar(1, 100.5, 100.5, 100.5, 100.5))).toEqual([]);
    });

    it('emits every brick a single revision crosses, matching the batch transform', () => {
        const stream = new RenkoStream([], 10);
        stream.next(bar(0, 100, 100, 100, 100));
        const bricks = stream.next(bar(1, 130, 130, 130, 130));
        expect(bricks).toEqual(renko([bar(0, 100, 100, 100, 100), bar(1, 130, 130, 130, 130)], 10));
    });

    it('seeded from history, continues from where the batch transform would be', () => {
        const history = [bar(0, 100, 100, 100, 100), bar(1, 115, 115, 115, 115)];
        const stream = new RenkoStream(history, 10);
        // History alone is one brick (100 -> 110); five more upward crosses one
        // more box, from 110 to 120.
        const bricks = stream.next(bar(2, 120, 120, 120, 120));
        expect(bricks).toHaveLength(1);
        expect(bricks[0]!.open).toBeCloseTo(110, 6);
        expect(bricks[0]!.close).toBeCloseTo(120, 6);
    });
});

describe('KagiStream', () => {
    it('the very first bar starts a line to append, not update', () => {
        const stream = new KagiStream([], 20);
        const step = stream.next(bar(0, 100, 100, 100, 100));
        expect(step.action).toBe('append');
    });

    it('extends the same line in place while price keeps making new extremes', () => {
        const stream = new KagiStream([], 20);
        stream.next(bar(0, 100, 100, 100, 100));
        const step = stream.next(bar(1, 110, 110, 110, 110));
        expect(step.action).toBe('update');
        expect(step.bar.close).toBeCloseTo(110, 6);
    });

    it('starts a new line to append once price reverses past the threshold', () => {
        const stream = new KagiStream([], 20);
        stream.next(bar(0, 100, 100, 100, 100));
        stream.next(bar(1, 130, 130, 130, 130));
        const step = stream.next(bar(2, 90, 90, 90, 90));
        expect(step.action).toBe('append');
        expect(step.bar.open).toBeCloseTo(130, 6);
        expect(step.bar.close).toBeCloseTo(90, 6);
    });

    it("a line's own time stays fixed at the bar that started it, across every update", () => {
        const stream = new KagiStream([], 20);
        stream.next(bar(5 * DAY, 100, 100, 100, 100));
        const first = stream.next(bar(6 * DAY, 110, 110, 110, 110));
        const second = stream.next(bar(7 * DAY, 120, 120, 120, 120));
        expect(first.bar.time).toBe(5 * DAY);
        expect(second.bar.time).toBe(5 * DAY);
    });

    it('seeded from history, reverses from the state the batch transform would be in', () => {
        const history = [bar(0, 100, 100, 100, 100), bar(1, 130, 130, 130, 130)];
        const stream = new KagiStream(history, 20);
        const step = stream.next(bar(2, 90, 90, 90, 90));
        expect(step.action).toBe('append');
        expect(step.bar.open).toBeCloseTo(130, 6);
    });
});

describe('PointAndFigureStream', () => {
    it('shows nothing until the price has moved a full box', () => {
        const stream = new PointAndFigureStream([], 10, 3);
        expect(stream.next(bar(0, 100, 100, 100, 100))).toBeNull();
        expect(stream.next(bar(1, 102, 102, 102, 102))).toBeNull();
    });

    it('appends the first column the moment a box is crossed', () => {
        const stream = new PointAndFigureStream([], 10, 3);
        stream.next(bar(0, 100, 100, 100, 100));
        const step = stream.next(bar(1, 112, 112, 112, 112));
        expect(step).not.toBeNull();
        expect(step!.action).toBe('append');
    });

    it('updates the same column while it keeps extending in one direction', () => {
        const stream = new PointAndFigureStream([], 10, 3);
        stream.next(bar(0, 100, 100, 100, 100));
        stream.next(bar(1, 112, 112, 112, 112));
        const step = stream.next(bar(2, 125, 125, 125, 125));
        expect(step!.action).toBe('update');
    });

    it('appends a new column once the reversal box count is met', () => {
        const stream = new PointAndFigureStream([], 10, 3);
        stream.next(bar(0, 100, 100, 100, 100));
        stream.next(bar(1, 130, 130, 130, 130));
        const step = stream.next(bar(2, 90, 90, 90, 90));
        expect(step!.action).toBe('append');
        expect(step!.bar.close).toBeLessThan(step!.bar.open);
    });
});

describe('transformBars', () => {
    it('a box far too fine for the moves builds nothing and says so instead of hanging', () => {
        const bars = Array.from({ length: 2000 }, (_, i) =>
            bar(i * DAY, 100, 112, 88, 100 + 10 * Math.sin(i / 5)),
        );
        const fine = {
            ...DEFAULT_CHART_TYPE_PARAMS,
            renkoBox: { kind: 'fixed' as const, value: 1e-9 },
        };
        expect(transformBars(bars, 'renko', fine)).toBe(TOO_FINE);
    });

    it('allows up to MAX_DRAWN_BARS bricks and refuses one more', () => {
        expect(MAX_DRAWN_BARS).toBe(20_000);
        const bars = [bar(0, 0, 0, 0, 0), bar(DAY, 20_000, 20_000, 20_000, 20_000)];
        const box = (value: number) => ({
            ...DEFAULT_CHART_TYPE_PARAMS,
            renkoBox: { kind: 'fixed' as const, value },
        });
        expect(transformBars(bars, 'renko', box(1))).toHaveLength(20_000);
        expect(transformBars(bars, 'renko', box(0.999))).toBe(TOO_FINE);
    });

    it('dispatches each type with its own parameters', () => {
        const bars = series([10, 14, 9, 16, 8, 18, 7, 20, 6, 22, 5, 24, 4, 26, 3, 28]);
        const p = DEFAULT_CHART_TYPE_PARAMS;
        expect(transformBars(bars, 'heikinAshi', p)).toEqual(heikinAshi(bars));
        expect(transformBars(bars, 'renko', p)).toEqual(renko(bars, resolveSize(p.renkoBox, bars)));
        expect(transformBars(bars, 'kagi', p)).toEqual(
            kagi(bars, resolveSize(p.kagiReversal, bars)),
        );
        expect(transformBars(bars, 'pointAndFigure', { ...p, pnfReversal: 2 })).toEqual(
            pointAndFigure(bars, resolveSize(p.pnfBox, bars), 2),
        );
        expect(transformBars(bars, 'lineBreak', { ...p, lineBreakLines: 2 })).toEqual(
            lineBreak(bars, 2),
        );
    });

    it('an ATR box on too short a history draws nothing rather than a zero box', () => {
        expect(transformBars(series([10, 30]), 'renko', DEFAULT_CHART_TYPE_PARAMS)).toEqual([]);
    });

    it("only the plain tape and Heikin Ashi keep their bars' times", () => {
        expect([...KEEPS_TIME].sort()).toEqual(['heikinAshi', 'regular']);
    });
});
