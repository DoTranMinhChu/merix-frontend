import { describe, expect, it } from 'vitest';
import {
    NA,
    add,
    constantSeries,
    createSeries,
    divide,
    equal,
    fromBars,
    fromBoolean,
    greater,
    isNA,
    less,
    logicalAnd,
    logicalNot,
    logicalOr,
    modulo,
    multiply,
    negate,
    normalize,
    notEqual,
    nz,
    subtract,
    toBoolean,
} from '../src/runtime/values.js';
import { Budget, BudgetExceeded, DEFAULT_LIMITS } from '../src/runtime/budget.js';
import { DIAGNOSTIC_CODES } from '../src/diagnostics.js';

describe('what counts as no value', () => {
    it('treats the absence marker as absent', () => {
        expect(isNA(NA)).toBe(true);
    });

    it('treats infinity as absent, because there is no bar where the price is infinite', () => {
        expect(isNA(Number.POSITIVE_INFINITY)).toBe(true);
        expect(isNA(Number.NEGATIVE_INFINITY)).toBe(true);
    });

    it('treats zero as a value, which it is', () => {
        expect(isNA(0)).toBe(false);
    });

    it('normalises a non-finite number to absent at the boundary', () => {
        expect(isNA(normalize(Number.POSITIVE_INFINITY))).toBe(true);
        expect(normalize(3)).toBe(3);
    });

    it('normalises bars on the way in, so bad data never reaches arithmetic', () => {
        const series = fromBars([1, Number.POSITIVE_INFINITY, 3]);
        expect(isNA(series[1]!)).toBe(true);
        expect(series[0]).toBe(1);
        expect(series[2]).toBe(3);
    });
});

describe('arithmetic over missing data', () => {
    it('propagates absence through addition rather than reading it as zero', () => {
        expect(isNA(add(NA, 1))).toBe(true);
        expect(isNA(add(1, NA))).toBe(true);
    });

    it('propagates absence through every other operator', () => {
        expect(isNA(subtract(NA, 1))).toBe(true);
        expect(isNA(multiply(NA, 2))).toBe(true);
        expect(isNA(divide(NA, 2))).toBe(true);
        expect(isNA(modulo(NA, 2))).toBe(true);
        expect(isNA(negate(NA))).toBe(true);
    });

    it('still computes when both sides are present', () => {
        expect(add(2, 3)).toBe(5);
        expect(subtract(2, 3)).toBe(-1);
        expect(multiply(2, 3)).toBe(6);
        expect(divide(3, 2)).toBe(1.5);
        expect(modulo(7, 4)).toBe(3);
        expect(negate(2)).toBe(-2);
    });
});

describe('division by zero', () => {
    it('is absent, not infinite, so a plot never runs off the scale', () => {
        expect(isNA(divide(1, 0))).toBe(true);
    });

    it('is absent for zero over zero too', () => {
        expect(isNA(divide(0, 0))).toBe(true);
    });

    it('is absent for a negative numerator, not negative infinity', () => {
        expect(isNA(divide(-1, 0))).toBe(true);
    });

    it('is absent for modulo by zero', () => {
        expect(isNA(modulo(1, 0))).toBe(true);
    });

    it('is absent when a product overflows to infinity', () => {
        expect(isNA(multiply(1e308, 10))).toBe(true);
    });
});

describe('comparison over missing data', () => {
    it('is absent rather than false, because absent is not the same as smaller', () => {
        expect(isNA(less(NA, 1))).toBe(true);
        expect(isNA(greater(1, NA))).toBe(true);
    });

    it('does not call two missing values equal', () => {
        expect(isNA(equal(NA, NA))).toBe(true);
        expect(isNA(notEqual(NA, NA))).toBe(true);
    });

    it('compares present values as numbers do', () => {
        expect(less(1, 2)).toBe(fromBoolean(true));
        expect(greater(1, 2)).toBe(fromBoolean(false));
        expect(equal(2, 2)).toBe(fromBoolean(true));
        expect(notEqual(2, 2)).toBe(fromBoolean(false));
    });
});

describe('logic over missing data', () => {
    it('propagates absence rather than deciding for the reader', () => {
        expect(isNA(logicalAnd(fromBoolean(false), NA))).toBe(true);
        expect(isNA(logicalOr(fromBoolean(true), NA))).toBe(true);
        expect(isNA(logicalNot(NA))).toBe(true);
    });

    it('combines present values', () => {
        expect(logicalAnd(fromBoolean(true), fromBoolean(false))).toBe(fromBoolean(false));
        expect(logicalOr(fromBoolean(true), fromBoolean(false))).toBe(fromBoolean(true));
        expect(logicalNot(fromBoolean(true))).toBe(fromBoolean(false));
    });

    it('reads any non-zero number as true, so a count can drive a condition', () => {
        expect(toBoolean(2)).toBe(true);
        expect(toBoolean(0)).toBe(false);
    });

    it("refuses to decide a missing value's truth", () => {
        expect(toBoolean(NA)).toBeNull();
    });
});

describe('filling in a missing value', () => {
    it('replaces absence with the stand-in', () => {
        expect(nz(NA, 0)).toBe(0);
    });

    it('leaves a present value alone, including zero', () => {
        expect(nz(5, 0)).toBe(5);
        expect(nz(0, 7)).toBe(0);
    });

    it('refuses a non-finite stand-in, which would reintroduce what it removes', () => {
        expect(isNA(nz(NA, Number.POSITIVE_INFINITY))).toBe(true);
    });
});

describe('series', () => {
    it('starts out entirely absent, because nothing has been computed yet', () => {
        const series = createSeries(3);
        expect(series).toHaveLength(3);
        expect([...series].every(isNA)).toBe(true);
    });

    it('broadcasts a scalar across every bar', () => {
        expect([...constantSeries(3, 2)]).toEqual([2, 2, 2]);
    });

    it('broadcasts a non-finite scalar as absence', () => {
        expect([...constantSeries(2, Number.POSITIVE_INFINITY)].every(isNA)).toBe(true);
    });
});

describe('the budget', () => {
    function budget(
        limits: Partial<ConstructorParameters<typeof Budget>[0]> = {},
        clock: () => number = () => 0,
    ): Budget {
        return new Budget({ ...DEFAULT_LIMITS, timeCheckInterval: 1, ...limits }, clock);
    }

    it('lets a program under every limit run', () => {
        const under = budget();
        expect(() => {
            under.step(10);
            under.allocate(2);
            under.emit(100);
        }).not.toThrow();
    });

    it('stops a program that runs too many instructions', () => {
        const tight = budget({ instructions: 5 });
        expect(() => tight.step(6)).toThrow(BudgetExceeded);
    });

    it('names the instruction limit in the diagnostic code', () => {
        const tight = budget({ instructions: 1 });
        try {
            tight.step(2);
            expect.unreachable('the budget should have stopped this');
        } catch (error) {
            expect((error as BudgetExceeded).code).toBe(DIAGNOSTIC_CODES.instructionBudget);
        }
    });

    it('stops a program that allocates too many series', () => {
        const tight = budget({ allocations: 2 });
        expect(() => tight.allocate(3)).toThrow(BudgetExceeded);
    });

    it('names the allocation limit', () => {
        const tight = budget({ allocations: 1 });
        try {
            tight.allocate(2);
            expect.unreachable('the budget should have stopped this');
        } catch (error) {
            expect((error as BudgetExceeded).code).toBe(DIAGNOSTIC_CODES.allocationBudget);
        }
    });

    it('stops a program that produces too much output', () => {
        const tight = budget({ outputPoints: 10 });
        expect(() => tight.emit(11)).toThrow(BudgetExceeded);
    });

    it('names the output limit', () => {
        const tight = budget({ outputPoints: 1 });
        try {
            tight.emit(2);
            expect.unreachable('the budget should have stopped this');
        } catch (error) {
            expect((error as BudgetExceeded).code).toBe(DIAGNOSTIC_CODES.outputBudget);
        }
    });

    it('stops a program that runs too long, even if it is doing little', () => {
        let clock = 0;
        const tight = budget({ milliseconds: 50 }, () => clock);
        clock = 51;
        expect(() => tight.step(1)).toThrow(BudgetExceeded);
    });

    it('names the time limit', () => {
        let clock = 0;
        const tight = budget({ milliseconds: 10 }, () => clock);
        clock = 11;
        try {
            tight.step(1);
            expect.unreachable('the budget should have stopped this');
        } catch (error) {
            expect((error as BudgetExceeded).code).toBe(DIAGNOSTIC_CODES.timeBudget);
        }
    });

    it('does not read the clock on every instruction, because that would cost more than the work', () => {
        let reads = 0;
        const counted = new Budget({ ...DEFAULT_LIMITS, timeCheckInterval: 1024 }, () => {
            reads += 1;
            return 0;
        });
        const atStart = reads;
        for (let i = 0; i < 1000; i += 1) counted.step();
        expect(reads).toBe(atStart);
    });

    it("reports what it spent, so a formula's cost is visible", () => {
        const spent = budget();
        spent.step(7);
        spent.allocate(2);
        spent.emit(30);

        expect(spent.stats()).toMatchObject({ instructions: 7, allocations: 2, outputPoints: 30 });
    });

    it('stays stopped once it has stopped', () => {
        const tight = budget({ instructions: 1 });
        expect(() => tight.step(2)).toThrow(BudgetExceeded);
        expect(() => tight.step()).toThrow(BudgetExceeded);
    });

    it('ships limits a real indicator fits inside', () => {
        const real = new Budget(DEFAULT_LIMITS, () => 0);
        expect(() => {
            // Twenty series over five thousand bars, with a few operations each.
            real.allocate(20);
            real.step(20 * 5000 * 4);
            real.emit(5 * 5000);
        }).not.toThrow();
    });
});
