import { describe, expect, it } from 'vitest';
import { gridOf, LIMITS, rankCells, splitIndex, type Cell, type Report } from '../src/index.js';

/** Các giá trị một trục đi qua, hoặc mã lỗi. */
function values(from: number, to: number, step: number, max = LIMITS.browserCells) {
    const grid = gridOf([{ name: 'x', from, to, step }], max);
    return 'problem' in grid ? grid.problem : grid.cells.map((cell) => cell['x']);
}

describe('the values an axis visits', () => {
    it('both ends are visited', () => {
        expect(values(0.1, 0.3, 0.1)).toEqual([0.1, 0.2, 0.3]);
        expect(values(0.1, 0.7, 0.1)).toEqual([0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7]);
        expect(values(-0.3, 0.3, 0.1)).toEqual([-0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3]);
        expect(values(10, 20, 5)).toEqual([10, 15, 20]);
        expect(values(1e9, 1e9 + 200, 100)).toEqual([1e9, 1e9 + 100, 1e9 + 200]);
    });

    it('every hundredth from 0 to 5 is the number a reader would type', () => {
        expect(values(0, 4.99, 0.01)).toEqual(
            Array.from({ length: 500 }, (_, i) => Number((i / 100).toFixed(2))),
        );
    });

    it('never goes past the end', () => {
        expect(values(10, 20, 7)).toEqual([10, 17]);
        expect(values(1, 2, 5)).toEqual([1]);
    });

    it('counts down when asked to', () => {
        expect(values(20, 10, 5)).toEqual([20, 15, 10]);
        expect(values(0.3, 0.1, 0.1)).toEqual([0.3, 0.2, 0.1]);
    });

    it('gives one value when both ends are the same', () => {
        expect(values(5, 5, 1)).toEqual([5]);
        expect(values(5, 5, 0)).toEqual([5]);
    });

    it('a zero, negative or vanishing step is refused', () => {
        for (const step of [0, -1, NaN, Infinity, 1e-20, 1e-300])
            expect(values(1, 10, step)).toBe('STEP_INVALID');
        expect(values(1e15, 1e15 + 10, 0.01)).toBe('STEP_INVALID');
        expect(values(NaN, 10, 1)).toBe('STEP_INVALID');
        expect(values(1, Infinity, 1)).toBe('STEP_INVALID');
    });
});

describe('the grid', () => {
    it('runs every pairing, not just the diagonal', () => {
        const grid = gridOf(
            [
                { name: 'a', from: 1, to: 2, step: 1 },
                { name: 'b', from: 5, to: 6, step: 1 },
            ],
            500,
        );
        expect(grid).toEqual({
            cells: [
                { a: 1, b: 5 },
                { a: 1, b: 6 },
                { a: 2, b: 5 },
                { a: 2, b: 6 },
            ],
        });
    });

    it('a sweep without axes is refused', () => {
        expect(gridOf([], 500)).toEqual({ problem: 'NO_AXES' });
    });

    it('exactly the limit is allowed, one more is not', () => {
        expect(values(1, 500, 1)).toHaveLength(500);
        expect(values(1, 501, 1)).toBe('TOO_MANY_COMBINATIONS');
    });

    it('a huge range is refused without being built', () => {
        const axis = { from: 0, to: 1e9, step: 1 };
        const start = performance.now();
        const grid = gridOf(
            [
                { name: 'a', ...axis },
                { name: 'b', ...axis },
                { name: 'c', ...axis },
            ],
            500,
        );
        expect(performance.now() - start).toBeLessThan(5);
        expect(grid).toEqual({ problem: 'TOO_MANY_COMBINATIONS' });
    });
});

describe('splitIndex', () => {
    it('is the first bar of the last 30%', () => {
        expect(splitIndex(0, 9)).toBe(7);
        expect(splitIndex(100, 199)).toBe(170);
        expect(splitIndex(0, 10)).toBe(7);
        expect(splitIndex(5, 5)).toBe(5);
    });
});

function reported(totalReturn: number, trades = 20): Report {
    return {
        trades,
        totalReturn,
        holdReturn: null,
        winRate: null,
        profitFactor: null,
        maxDrawdown: 0,
        cagr: null,
        sharpe: null,
        missed: { locked: 0, noTrading: 0, tooSmall: 0 },
        filledOpens: 0,
    };
}

function cell(x: number, train: Report | null, check: Report | null = null): Cell {
    return { params: { x }, train, check, failure: train === null ? 'TIMEOUT' : null };
}

const order = (cells: readonly Cell[]) => rankCells(cells).map((c) => c.params['x']);

describe('rankCells', () => {
    it('ranks by the return after costs', () => {
        expect(
            order([cell(1, reported(0.1)), cell(2, reported(0.3)), cell(3, reported(-1))]),
        ).toEqual([2, 1, 3]);
    });

    it('the check part never affects the ranking', () => {
        const trains = [0.1, 0.3, 0.2, 0.2].map((value) => reported(value));
        const plain = trains.map((train, i) => cell(i, train));
        const checked = trains.map((train, i) => cell(i, train, reported(i * 100, i)));
        expect(order(checked)).toEqual(order(plain));
        // Phần kiểm lại hỏng cũng không đổi thứ hạng.
        const failed = checked.map((c) => ({ ...c, check: null, failure: 'TIMEOUT' }));
        expect(order(failed)).toEqual(order(plain));
    });

    it('few trades rank last', () => {
        expect(
            order([
                cell(1, reported(9, LIMITS.fewTrades - 1)),
                cell(2, reported(-0.5, LIMITS.fewTrades)),
                cell(3, reported(12, 1)),
            ]),
        ).toEqual([2, 3, 1]);
    });

    it('a failed cell is not a cell without trades', () => {
        const cells = [cell(1, null), cell(2, reported(0, 0)), cell(3, reported(-0.2, 3))];
        expect(order(cells)).toEqual([2, 3, 1]);
        expect(rankCells(cells).at(-1)).toMatchObject({ train: null, failure: 'TIMEOUT' });
    });

    it('leaves the given list alone', () => {
        const cells = [cell(1, reported(0.1)), cell(2, reported(0.3))];
        rankCells(cells);
        expect(cells.map((c) => c.params['x'])).toEqual([1, 2]);
    });
});
