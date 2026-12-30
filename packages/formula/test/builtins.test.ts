import { describe, expect, it } from 'vitest';
import { FUNCTIONS, IMPLEMENTATIONS } from '../src/builtins/registry.js';
import { makeContext, type Value } from '../src/builtins/context.js';
import { Budget, DEFAULT_LIMITS } from '../src/runtime/budget.js';
import { fromBars, isNA } from '../src/runtime/values.js';
import type { BarField } from '../src/ir.js';

type Bars = Partial<Record<BarField, readonly number[]>>;

function contextFor(bars: Bars, length: number) {
    const budget = new Budget(DEFAULT_LIMITS, () => 0);
    const series = Object.fromEntries(
        (['open', 'high', 'low', 'close', 'volume', 'barIndex'] as const).map((field) => [
            field,
            fromBars([...(bars[field] ?? Array.from({ length }, () => 0))]),
        ]),
    ) as Record<BarField, Float64Array>;
    return makeContext(length, series, budget);
}

/** Call a built-in and read its result back as plain numbers, gaps as null. */
function run(name: string, args: readonly (Value | null)[], bars: Bars = {}): (number | null)[] {
    const length = Math.max(
        ...args.map((arg) => (arg instanceof Float64Array ? arg.length : 0)),
        ...Object.values(bars).map((values) => values.length),
        1,
    );
    const implementation = IMPLEMENTATIONS.get(name);
    if (implementation === undefined) throw new Error(`no implementation for ${name}`);
    const produced = implementation(contextFor(bars, length), args);
    // Only `colorWhen` produces colours, and it has its own suite; everything
    // this helper is used for returns numbers.
    if (typeof produced === 'object' && !(produced instanceof Float64Array)) {
        throw new Error(`${name} produced colours, not values`);
    }
    return plain(produced);
}

function plain(value: Value): (number | null)[] {
    if (typeof value === 'number') return [isNA(value) ? null : value];
    if (value instanceof Float64Array) {
        return [...value].map((item) => (isNA(item) ? null : item));
    }
    throw new Error('expected a number or a series');
}

function series(values: readonly number[]): Float64Array {
    return fromBars([...values]);
}

/** Round every value, so a fixture reads as the arithmetic a person did. */
function rounded(values: (number | null)[], places = 4): (number | null)[] {
    const factor = 10 ** places;
    return values.map((value) => (value === null ? null : Math.round(value * factor) / factor));
}

describe('the registry', () => {
    it('has an implementation for every function a formula may call', () => {
        const callable = [...FUNCTIONS.values()]
            .filter(
                (signature) =>
                    signature.emitsOutput !== true && signature.inputConstructor !== true,
            )
            .map((signature) => signature.name);

        expect(callable.filter((name) => !IMPLEMENTATIONS.has(name))).toEqual([]);
    });

    it('implements nothing a formula cannot reach', () => {
        expect([...IMPLEMENTATIONS.keys()].filter((name) => !FUNCTIONS.has(name))).toEqual([]);
    });

    it('gives the output functions no implementation, because they are instructions', () => {
        expect(IMPLEMENTATIONS.has('plot')).toBe(false);
        expect(IMPLEMENTATIONS.has('hline')).toBe(false);
    });
});

describe('moving averages', () => {
    it('averages the last n bars, and has nothing to say before it has n', () => {
        expect(run('sma', [series([1, 2, 3, 4, 5]), 3])).toEqual([null, null, 2, 3, 4]);
    });

    it('has no average for any window the missing bar falls inside', () => {
        // The gap at bar 1 sits inside the windows ending at bars 2 and 3.
        expect(run('sma', [series([1, Number.NaN, 3, 4, 5]), 3])).toEqual([
            null,
            null,
            null,
            null,
            4,
        ]);
    });

    it('weights an average towards the recent bars', () => {
        // (1*1 + 2*2 + 3*3) / (1 + 2 + 3)
        expect(rounded(run('wma', [series([1, 2, 3]), 3]))).toEqual([null, null, 2.3333]);
    });

    it('seeds an exponential average with the simple one, then smooths', () => {
        // seed 2 at bar 2; k = 2/(3+1) = 0.5
        expect(run('ema', [series([1, 2, 3, 4, 5]), 3])).toEqual([null, null, 2, 3, 4]);
    });

    it('gives an average of length one back the series itself', () => {
        expect(run('sma', [series([4, 7, 2]), 1])).toEqual([4, 7, 2]);
        expect(run('ema', [series([4, 7, 2]), 1])).toEqual([4, 7, 2]);
    });

    it('has nothing to say for a length longer than the data', () => {
        expect(run('sma', [series([1, 2]), 5])).toEqual([null, null]);
    });

    it('refuses a length of zero rather than dividing by it', () => {
        expect(run('sma', [series([1, 2]), 0])).toEqual([null, null]);
    });
});

describe('relative strength', () => {
    it('reads a run of gains as fully overbought rather than dividing by zero', () => {
        expect(run('rsi', [series([1, 2, 3, 4]), 2])).toEqual([null, null, 100, 100]);
    });

    it('reads a run of losses as fully oversold', () => {
        expect(run('rsi', [series([4, 3, 2, 1]), 2])).toEqual([null, null, 0, 0]);
    });

    it("balances equal gains and losses at the midpoint, then smooths Wilder's way", () => {
        // bar 2: gains 0.5, losses 0.5 -> 50. bar 3: gains 0.75, losses 0.25 -> 75.
        expect(rounded(run('rsi', [series([1, 2, 1, 2]), 2]))).toEqual([null, null, 50, 75]);
    });

    it('starts at the first full window of a series that begins with gaps', () => {
        const values = Array.from({ length: 40 }, (_, i) => 100 + 7 * Math.sin(i) + (i % 3));
        const known = run('rsi', [series(values), 14]);
        expect(known.filter((value) => value !== null)).toHaveLength(26);
        for (const gaps of [1, 4, 20]) {
            const later = series([...Array<number>(gaps).fill(NaN), ...values]);
            expect(run('rsi', [later, 14])).toEqual([...Array<null>(gaps).fill(null), ...known]);
        }
    });

    it('a gap inside the first window starts the count again', () => {
        expect(run('rsi', [series([1, 2, NaN, 3, 4, 5, NaN, 6, 7]), 2])).toEqual([
            null,
            null,
            null,
            null,
            null,
            100,
            null,
            null,
            100,
        ]);
    });
});

describe('true range', () => {
    it('measures the first bar from its own high and low, having no bar before it', () => {
        const bars = { high: [10, 12], low: [8, 9], close: [9, 11] };
        // bar 0: 10 - 8 = 2. bar 1: max(12-9, |12-9|, |9-9|) = 3.
        expect(run('atr', [1], bars)).toEqual([2, 3]);
    });

    it('has nothing to say before it has a full window', () => {
        const bars = { high: [10, 12, 13], low: [8, 9, 11], close: [9, 11, 12] };
        expect(run('atr', [3], bars)[0]).toBeNull();
        expect(run('atr', [3], bars)[1]).toBeNull();
    });

    it('starts at the first full window when the first bars are missing', () => {
        const bars = { high: [NaN, 10, 12], low: [NaN, 8, 9], close: [NaN, 9, 11] };
        expect(run('atr', [2], bars)).toEqual([null, null, 2.5]);
    });
});

describe('macd', () => {
    it('returns its line, its signal and the difference between them', () => {
        const close = series(Array.from({ length: 60 }, (_, i) => 100 + i));
        const implementation = IMPLEMENTATIONS.get('macd')!;
        const result = implementation(contextFor({}, 60), [close, 12, 26, 9]);

        if (typeof result === 'number' || result instanceof Float64Array || 'colors' in result) {
            throw new Error('macd should return three series');
        }
        expect(Object.keys(result).sort()).toEqual(['histogram', 'macd', 'signal']);
        expect(result['macd']).toHaveLength(60);
    });

    it('gives the histogram as the line less the signal', () => {
        const close = series(Array.from({ length: 60 }, (_, i) => 100 + Math.sin(i) * 5));
        const implementation = IMPLEMENTATIONS.get('macd')!;
        const result = implementation(contextFor({}, 60), [close, 12, 26, 9]) as Record<
            string,
            Float64Array
        >;

        const last = 59;
        expect(result['histogram']![last]).toBeCloseTo(
            result['macd']![last]! - result['signal']![last]!,
            10,
        );
    });

    it('says nothing until the slower average has warmed up', () => {
        const close = series(Array.from({ length: 60 }, (_, i) => 100 + i));
        const implementation = IMPLEMENTATIONS.get('macd')!;
        const result = implementation(contextFor({}, 60), [close, 12, 26, 9]) as Record<
            string,
            Float64Array
        >;
        expect(isNA(result['macd']![24]!)).toBe(true);
    });
});

describe('windows', () => {
    it('takes the highest of the last n bars', () => {
        expect(run('highest', [series([1, 3, 2, 5]), 2])).toEqual([null, 3, 3, 5]);
    });

    it('takes the lowest of the last n bars', () => {
        expect(run('lowest', [series([1, 3, 2, 5]), 2])).toEqual([null, 1, 2, 2]);
    });

    it('adds up the last n bars', () => {
        expect(run('sum', [series([1, 2, 3]), 2])).toEqual([null, 3, 5]);
    });

    it('measures the change since the bar before', () => {
        expect(run('change', [series([1, 3, 6]), null])).toEqual([null, 2, 3]);
    });

    it('measures the change over a longer span when asked', () => {
        expect(run('change', [series([1, 3, 6, 10]), 2])).toEqual([null, null, 5, 7]);
    });
});

describe('history', () => {
    it('reads an earlier bar', () => {
        expect(run('ref', [series([1, 2, 3]), 1])).toEqual([null, 1, 2]);
    });

    it('has nothing to give before the series starts', () => {
        expect(run('ref', [series([1, 2, 3]), 10])).toEqual([null, null, null]);
    });

    it('refuses a negative offset at run time too, not only when the checker can see it', () => {
        expect(run('ref', [series([1, 2, 3]), -1])).toEqual([null, null, null]);
    });

    it('reads the current bar for an offset of zero', () => {
        expect(run('ref', [series([1, 2, 3]), 0])).toEqual([1, 2, 3]);
    });
});

describe('crossings', () => {
    it('is false, not absent, at the first bar it could possibly judge', () => {
        expect(run('crossover', [series([1, 2, 3]), series([2, 2, 2])])).toEqual([null, 0, 1]);
    });

    it('does not fire when the lines merely touch and separate downward', () => {
        expect(run('crossover', [series([3, 2, 1]), series([2, 2, 2])])).toEqual([null, 0, 0]);
    });

    it('fires downward for a cross under', () => {
        expect(run('crossunder', [series([3, 2, 1]), series([2, 2, 2])])).toEqual([null, 0, 1]);
    });

    it('is absent where either line is absent, not false', () => {
        expect(run('crossover', [series([1, Number.NaN, 3]), series([2, 2, 2])])).toEqual([
            null,
            null,
            null,
        ]);
    });
});

describe('choosing and filling', () => {
    it('picks between two series bar by bar', () => {
        expect(run('iif', [series([1, 0, 1]), series([10, 20, 30]), series([-1, -2, -3])])).toEqual(
            [10, -2, 30],
        );
    });

    it('has nothing to pick where the condition is absent', () => {
        expect(run('iif', [series([Number.NaN]), series([1]), series([2])])).toEqual([null]);
    });

    it('reports which bars are missing', () => {
        expect(run('na', [series([1, Number.NaN, 3])])).toEqual([0, 1, 0]);
    });

    it('fills a gap with a stand-in', () => {
        expect(run('nz', [series([1, Number.NaN, 3]), 0])).toEqual([1, 0, 3]);
    });

    it('fills with zero when no stand-in is given', () => {
        expect(run('nz', [series([1, Number.NaN, 3]), null])).toEqual([1, 0, 3]);
    });
});

describe('arithmetic over series', () => {
    it('takes an absolute value bar by bar', () => {
        expect(run('abs', [series([-1, 2, -3])])).toEqual([1, 2, 3]);
    });

    it('propagates a gap rather than inventing a value', () => {
        expect(run('abs', [series([-1, Number.NaN])])).toEqual([1, null]);
    });

    it('takes a square root, and has nothing to say for a negative bar', () => {
        expect(run('sqrt', [series([4, -1])])).toEqual([2, null]);
    });

    it('takes a logarithm, and has nothing to say for zero', () => {
        expect(rounded(run('log', [series([1, 0])]))).toEqual([0, null]);
    });

    it('rounds, floors and ceilings', () => {
        expect(run('round', [series([1.4, 1.6])])).toEqual([1, 2]);
        expect(run('floor', [series([1.9])])).toEqual([1]);
        expect(run('ceil', [series([1.1])])).toEqual([2]);
    });

    it('takes the larger and the smaller of two series', () => {
        expect(run('max', [series([1, 5]), series([3, 2])])).toEqual([3, 5]);
        expect(run('min', [series([1, 5]), series([3, 2])])).toEqual([1, 2]);
    });

    it('raises to a power', () => {
        expect(run('pow', [series([2, 3]), 2])).toEqual([4, 9]);
    });

    it('broadcasts a scalar across a series', () => {
        expect(run('max', [series([1, 5]), 3])).toEqual([3, 5]);
    });

    it('takes an exponential', () => {
        expect(rounded(run('exp', [series([0, 1])]))).toEqual([1, 2.7183]);
    });
});

describe('budget', () => {
    it('charges for every series it allocates', () => {
        const budget = new Budget(DEFAULT_LIMITS, () => 0);
        const context = makeContext(5, contextBars(5), budget);
        IMPLEMENTATIONS.get('sma')!(context, [series([1, 2, 3, 4, 5]), 2]);
        expect(budget.stats().allocations).toBeGreaterThan(0);
    });

    it('charges for the work it does, not merely for being called', () => {
        const budget = new Budget(DEFAULT_LIMITS, () => 0);
        const context = makeContext(5, contextBars(5), budget);
        IMPLEMENTATIONS.get('sma')!(context, [series([1, 2, 3, 4, 5]), 2]);
        expect(budget.stats().instructions).toBeGreaterThanOrEqual(5);
    });
});

describe('windows of any length', () => {
    const WINDOWS = {
        sum: (values: number[]) => values.reduce((total, value) => total + value, 0),
        highest: (values: number[]) => values.reduce((a, b) => Math.max(a, b)),
        lowest: (values: number[]) => values.reduce((a, b) => Math.min(a, b)),
    };

    it.each(Object.entries(WINDOWS))('%s is what the window says, bit for bit', (name, reduce) => {
        let state = 7;
        const random = (): number => {
            state = (state * 48_271) % 2_147_483_647;
            return state / 2_147_483_647;
        };
        for (let round = 0; round < 200; round += 1) {
            const digits = round % 3;
            const values = Array.from({ length: 80 }, () =>
                random() < 0.05 ? NaN : Number(((random() - 0.5) * 9).toFixed(digits * 4)),
            );
            const length = 1 + Math.floor(random() * (round % 2 === 0 ? 8 : 90));
            const expected = values.map((_value, i) => {
                const window = values.slice(Math.max(0, i - length + 1), i + 1);
                return window.length < length || window.some(isNA) ? null : reduce(window);
            });
            expect(run(name, [series(values), length])).toEqual(expected);
        }
        // Một số đứng cho mọi nến.
        expect(run(name, [3, 2], { close: [0, 0, 0] })).toEqual(
            name === 'sum' ? [null, 6, 6] : [null, 3, 3],
        );
    });

    it.each(['highest', 'lowest'])('%s takes a window longer than the stack is deep', (name) => {
        const bars = 200_000;
        const length = 130_000;
        const rising = Float64Array.from({ length: bars }, (_value, i) => i);
        const budget = new Budget(DEFAULT_LIMITS, () => 0);
        const context = makeContext(bars, contextBars(bars), budget);
        const started = performance.now();
        for (const values of [rising, rising.slice().reverse()]) {
            const out = IMPLEMENTATIONS.get(name)!(context, [values, length]) as Float64Array;
            const [first, last] = [values[bars - length]!, values[bars - 1]!];
            expect(out[length - 2]).toBeNaN();
            expect(out[bars - 1]).toBe((name === 'highest' ? Math.max : Math.min)(first, last));
        }
        // Đọc lại cả cửa sổ ở mỗi nến là mười tỉ phép so sánh.
        expect(performance.now() - started).toBeLessThan(2_000);
    });

    it('sum pays for every bar its window reads, as sma does', () => {
        const cost = (name: string): number => {
            const budget = new Budget(DEFAULT_LIMITS, () => 0);
            const context = makeContext(1_000, contextBars(1_000), budget);
            IMPLEMENTATIONS.get(name)!(context, [series(Array(1_000).fill(1)), 400]);
            return budget.stats().instructions;
        };
        expect(cost('sum')).toBe(cost('sma'));
    });
});

function contextBars(length: number): Record<BarField, Float64Array> {
    return Object.fromEntries(
        (['open', 'high', 'low', 'close', 'volume', 'barIndex'] as const).map((field) => [
            field,
            fromBars(Array.from({ length }, () => 0)),
        ]),
    ) as Record<BarField, Float64Array>;
}
