import { describe, expect, it } from 'vitest';
import { compile } from '../src/index.js';
import { FUNCTIONS, IMPLEMENTATIONS, VARIABLES } from '../src/builtins/registry.js';
import { makeContext, type Value } from '../src/builtins/context.js';
import { Budget, DEFAULT_LIMITS } from '../src/runtime/budget.js';
import { fromBars, isNA } from '../src/runtime/values.js';
import type { BarField } from '../src/ir.js';

/**
 * The P0 catalogue of built-in functions.
 *
 * Listed here rather than inferred, so there is a test that fails until the
 * catalogue is complete, not a judgement about whether it feels complete.
 */
const P0_CATALOGUE = [
    // 4.1 moving averages and trend
    'sma',
    'ema',
    'wma',
    'wilders',
    // 4.2 momentum and oscillators
    'rsi',
    'macd',
    'stochastic',
    'roc',
    'momentum',
    // 4.3 volatility and bands
    'atr',
    'stdev',
    'bbands',
    // 4.4 directional
    'adx',
    'plusDI',
    'minusDI',
    // 4.5 array and series operations
    'ref',
    'highest',
    'lowest',
    'highestBars',
    'lowestBars',
    'sum',
    'cum',
    'crossover',
    'crossunder',
    'cross',
    'valueWhen',
    'barsSince',
    'iif',
    'nz',
    'lastValue',
    // 4.7 math
    'abs',
    'sqrt',
    'pow',
    'log',
    'log10',
    'exp',
    'max',
    'min',
    'round',
    'floor',
    'ceil',
    'sign',
    'clamp',
] as const;

const FIELDS = ['open', 'high', 'low', 'close', 'volume', 'barIndex'] as const;

type Bars = Partial<Record<BarField, readonly number[]>>;

function contextFor(bars: Bars, length: number) {
    const budget = new Budget(DEFAULT_LIMITS, () => 0);
    const series = Object.fromEntries(
        FIELDS.map((field) => [
            field,
            fromBars([...(bars[field] ?? Array.from({ length }, () => 0))]),
        ]),
    ) as Record<BarField, Float64Array>;
    return makeContext(length, series, budget);
}

function call(name: string, args: readonly (Value | null)[], bars: Bars = {}): Value {
    const length = Math.max(
        ...args.map((arg) => (arg instanceof Float64Array ? arg.length : 0)),
        ...Object.values(bars).map((values) => values.length),
        1,
    );
    const implementation = IMPLEMENTATIONS.get(name);
    if (implementation === undefined) throw new Error(`no implementation for ${name}`);
    const produced = implementation(contextFor(bars, length), args);
    // The catalogue is numbers; colours have their own suite.
    if (
        typeof produced === 'object' &&
        !(produced instanceof Float64Array) &&
        'colors' in produced
    ) {
        throw new Error(`${name} produced colours, not values`);
    }
    return produced;
}

function run(name: string, args: readonly (Value | null)[], bars: Bars = {}): (number | null)[] {
    return plain(call(name, args, bars));
}

function field(name: string, key: string, args: readonly (Value | null)[], bars: Bars = {}) {
    const result = call(name, args, bars);
    if (typeof result === 'number' || result instanceof Float64Array) {
        throw new Error(`${name} should return a record`);
    }
    return plain(result[key]!);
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

function rounded(values: (number | null)[], places = 4): (number | null)[] {
    const factor = 10 ** places;
    return values.map((value) => (value === null ? null : Math.round(value * factor) / factor));
}

/** A strictly rising instrument — every bar up, no down moves at all. */
function rising(count: number): Bars {
    return {
        open: Array.from({ length: count }, (_, i) => 100 + i),
        high: Array.from({ length: count }, (_, i) => 101 + i),
        low: Array.from({ length: count }, (_, i) => 99 + i),
        close: Array.from({ length: count }, (_, i) => 100 + i),
    };
}

describe('the P0 catalogue', () => {
    it('has every function 04 §4 marks P0', () => {
        const missing = P0_CATALOGUE.filter((name) => !FUNCTIONS.has(name));
        expect(missing).toEqual([]);
    });

    it('implements every one of them', () => {
        const missing = P0_CATALOGUE.filter((name) => !IMPLEMENTATIONS.has(name));
        expect(missing).toEqual([]);
    });
});

describe('trend', () => {
    it("smooths Wilder's way, seeded from the simple average", () => {
        // alpha = 1/2; seed 1.5 at bar 1, then 3*.5 + 1.5*.5, and so on.
        expect(rounded(run('wilders', [series([1, 2, 3, 4, 5]), 2]))).toEqual([
            null,
            1.5,
            2.25,
            3.125,
            4.0625,
        ]);
    });
});

describe('momentum', () => {
    it('measures rate of change as a percentage of the earlier bar', () => {
        expect(run('roc', [series([10, 11]), 1])).toEqual([null, 10]);
    });

    it('has no rate of change where the earlier bar was zero', () => {
        expect(run('roc', [series([0, 5]), 1])).toEqual([null, null]);
    });

    it('measures momentum as a difference, not a ratio', () => {
        expect(run('momentum', [series([10, 13]), 1])).toEqual([null, 3]);
    });

    it("reports stochastic %K against the window's range", () => {
        // HH 12, LL 8, close 11 -> 100 * (11 - 8) / (12 - 8)
        const bars = { high: [10, 12], low: [8, 9], close: [9, 11] };
        expect(field('stochastic', 'k', [2, 2, 1], bars)).toEqual([null, 75]);
    });

    it('has no stochastic %D until %K has enough values to average', () => {
        const bars = { high: [10, 12], low: [8, 9], close: [9, 11] };
        expect(field('stochastic', 'd', [2, 2, 1], bars)).toEqual([null, null]);
    });

    it('returns both stochastic lines', () => {
        const bars = rising(20);
        const result = call('stochastic', [5, 3, 3], bars);
        if (typeof result === 'number' || result instanceof Float64Array) {
            throw new Error('stochastic should return a record');
        }
        expect(Object.keys(result).sort()).toEqual(['d', 'k']);
    });
});

describe('volatility', () => {
    it('measures the population standard deviation of the window', () => {
        // The textbook set: mean 5, variance 4, deviation 2.
        const values = run('stdev', [series([2, 4, 4, 4, 5, 5, 7, 9]), 8]);
        expect(rounded(values).at(-1)).toBe(2);
    });

    it('has no deviation before the window is full', () => {
        expect(run('stdev', [series([2, 4]), 8]).every((value) => value === null)).toBe(true);
    });

    it('puts the bands a number of deviations either side of the average', () => {
        const source = series([2, 4, 4, 4, 5, 5, 7, 9]);
        expect(rounded(field('bbands', 'middle', [source, 8, 2])).at(-1)).toBe(5);
        expect(rounded(field('bbands', 'upper', [source, 8, 2])).at(-1)).toBe(9);
        expect(rounded(field('bbands', 'lower', [source, 8, 2])).at(-1)).toBe(1);
    });

    it('returns all three bands', () => {
        const result = call('bbands', [series([1, 2, 3, 4]), 2, 2]);
        if (typeof result === 'number' || result instanceof Float64Array) {
            throw new Error('bbands should return a record');
        }
        expect(Object.keys(result).sort()).toEqual(['lower', 'middle', 'upper']);
    });
});

describe('direction', () => {
    it('reports no downward movement at all on a strictly rising instrument', () => {
        expect(run('minusDI', [3], rising(20)).at(-1)).toBe(0);
    });

    it('reports upward movement against true range on that instrument', () => {
        // Every bar: +DM 1, true range 2, so +DI settles at 100 * 1 / 2.
        expect(rounded(run('plusDI', [3], rising(20))).at(-1)).toBe(50);
    });

    it('reports a fully directional market as a maximal ADX', () => {
        expect(rounded(run('adx', [3], rising(30))).at(-1)).toBe(100);
    });

    it('has nothing to say before it has a full window', () => {
        expect(run('adx', [10], rising(5)).every((value) => value === null)).toBe(true);
    });
});

describe('windows', () => {
    it("counts the bars back to the window's highest", () => {
        expect(run('highestBars', [series([1, 3, 2, 5]), 2])).toEqual([null, 0, 1, 0]);
    });

    it("counts the bars back to the window's lowest", () => {
        expect(run('lowestBars', [series([1, 3, 2, 5]), 2])).toEqual([null, 1, 0, 1]);
    });

    it('accumulates from the first bar', () => {
        expect(run('cum', [series([1, 2, 3])])).toEqual([1, 3, 6]);
    });

    it('keeps accumulating across a gap rather than restarting', () => {
        expect(run('cum', [series([1, Number.NaN, 3])])).toEqual([1, null, 4]);
    });
});

describe('conditions', () => {
    it('fires on a crossing in either direction', () => {
        expect(run('cross', [series([1, 2, 1]), series([1.5, 1.5, 1.5])])).toEqual([null, 1, 1]);
    });

    it('holds the value from the most recent bar the condition was true', () => {
        const condition = series([0, 1, 0, 1]);
        expect(run('valueWhen', [condition, series([10, 20, 30, 40]), null])).toEqual([
            null,
            20,
            20,
            40,
        ]);
    });

    it('reaches further back when asked for an earlier occurrence', () => {
        const condition = series([0, 1, 0, 1]);
        expect(run('valueWhen', [condition, series([10, 20, 30, 40]), 2])).toEqual([
            null,
            null,
            null,
            20,
        ]);
    });

    it('counts the bars since the condition last held, zero on the bar itself', () => {
        expect(run('barsSince', [series([0, 1, 0, 0])])).toEqual([null, 0, 1, 2]);
    });

    it('has no count where the condition has never held', () => {
        expect(run('barsSince', [series([0, 0])])).toEqual([null, null]);
    });
});

describe('scalars and bar numbers', () => {
    it('takes the value at the final bar', () => {
        expect(run('lastValue', [series([1, 2, 3])])).toEqual([3]);
    });

    it('has no last value for a series that ends in a gap', () => {
        expect(run('lastValue', [series([1, Number.NaN])])).toEqual([null]);
    });

    it('offers no function named like a bar variable, which could never be called', () => {
        // Tra tên thì biến thắng: `barIndex()` luôn là lỗi, nên không được mời gọi.
        expect([...VARIABLES.keys()].filter((name) => FUNCTIONS.has(name))).toEqual([]);
        const { diagnostics } = compile('indicator("T")\nplot(barIndex())');
        expect(diagnostics.map((item) => [item.code, item.name])).toEqual([['FL3005', 'barIndex']]);
        expect(compile('indicator("T")\nplot(barIndex)').diagnostics).toEqual([]);
    });
});

describe('arithmetic the catalogue adds', () => {
    it('takes a base-ten logarithm', () => {
        expect(rounded(run('log10', [series([1, 100])]))).toEqual([0, 2]);
    });

    it('reports the sign of each bar, and zero as zero', () => {
        expect(run('sign', [series([-5, 0, 5])])).toEqual([-1, 0, 1]);
    });

    it('holds a value inside a range', () => {
        expect(run('clamp', [series([0, 5, 10]), 2, 8])).toEqual([2, 5, 8]);
    });

    it('propagates a gap through every one of them', () => {
        const gap = series([Number.NaN]);
        expect(run('log10', [gap])).toEqual([null]);
        expect(run('sign', [gap])).toEqual([null]);
        expect(run('clamp', [gap, 0, 1])).toEqual([null]);
    });
});

/**
 * WP-13: what the terminal's catalogue (CCI, VWAP, pivots, SuperTrend,
 * Parabolic SAR) needs and the language could not say.
 */
describe('the functions the indicator catalogue needed', () => {
    it("measures the commodity channel index in mean deviations from the window's own mean", () => {
        // Window [1,2,3]: mean 2, mean |deviation| 2/3, (3 - 2) / (0.015 * 2/3) = 100.
        expect(rounded(run('cci', [series([1, 2, 3, 4, 5]), 3]))).toEqual([
            null,
            null,
            100,
            100,
            100,
        ]);
        expect(run('cci', [series([4, 4, 4]), 3])).toEqual([null, null, 0]);
    });

    it('restarts a running total, high and low wherever the condition holds', () => {
        const restart = series([1, 0, 0, 1, 0]);
        expect(run('sumSince', [restart, series([1, 2, 3, 4, 5])])).toEqual([1, 3, 6, 4, 9]);
        const later = series([0, 1, 0, 0, 1]);
        const values = series([5, 3, 7, 2, 1]);
        expect(run('highestSince', [later, values])).toEqual([null, 3, 7, 7, 1]);
        expect(run('lowestSince', [later, values])).toEqual([null, 3, 3, 2, 1]);
    });

    it('starts SuperTrend pointing down, as Pine does, and turns up under a rising instrument', () => {
        const line = field('supertrend', 'line', [3, 3], rising(30));
        const direction = field('supertrend', 'direction', [3, 3], rising(30));
        expect(line.slice(0, 2)).toEqual([null, null]);
        // Pine's ta.supertrend: the first bar with an ATR is a downtrend.
        expect(direction[2]).toBe(-1);
        const turned = direction.indexOf(1);
        expect(turned).toBeGreaterThan(2);
        for (let i = turned; i < 30; i += 1) {
            expect(direction[i]).toBe(1);
            expect(line[i]!).toBeLessThan(99 + i);
        }
    });

    it('flips SuperTrend above price when a close breaks the band', () => {
        const up = rising(15);
        const crash = {
            open: [...up.open!, 60, 55],
            high: [...up.high!, 61, 56],
            low: [...up.low!, 59, 54],
            close: [...up.close!, 60, 55],
        };
        const direction = field('supertrend', 'direction', [3, 3], crash);
        const line = field('supertrend', 'line', [3, 3], crash);
        expect(direction.at(-1)).toBe(-1);
        expect(line.at(-1)!).toBeGreaterThan(55);
    });

    it('trails the parabolic stop under a rising instrument, accelerating to its cap', () => {
        const stops = run('sar', [0.02, 0.02, 0.2], rising(40));
        expect(stops[0]).toBeNull();
        // Bar 1: 99 + 0.02 * (101 - 99), held under the two previous lows (99).
        expect(rounded([stops[1]!])).toEqual([99]);
        // Never inside the last two bars' range, never falling, and catching up.
        for (let i = 2; i < 40; i += 1) {
            expect(stops[i]!).toBeGreaterThanOrEqual(stops[i - 1]!);
            expect(stops[i]!).toBeLessThanOrEqual(99 + i - 2);
        }
        expect(39 + 99 - stops[39]!).toBeLessThan(5);
    });

    it("reverses the parabolic stop to the trend's extreme when a bar pierces it", () => {
        const up = rising(10);
        const bars = {
            high: [...up.high!, 90],
            low: [...up.low!, 80],
            close: [...up.close!, 85],
            open: [...up.open!, 89],
        };
        // The long trend's highest high was 110; that is where the short stop starts.
        expect(run('sar', [0.02, 0.02, 0.2], bars).at(-1)).toBe(110);
    });

    it('starts the reversed stop above an outside bar that made a new high (Wilder)', () => {
        const up = rising(10);
        // The reversing bar pierces the stop and also tops the trend's 110.
        const bars = {
            high: [...up.high!, 115],
            low: [...up.low!, 80],
            close: [...up.close!, 85],
            open: [...up.open!, 89],
        };
        expect(run('sar', [0.02, 0.02, 0.2], bars).at(-1)).toBe(115);
    });
});
