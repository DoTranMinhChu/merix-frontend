import {
    BOOL,
    COLOR_SERIES,
    INT,
    NUMBER,
    record,
    SERIES,
    STRING,
    VOID,
    type Type,
} from '../types.js';
import type { Expression } from '../ast.js';
import type { Implementation } from './context.js';
import { MATH_BUILTINS } from './math.js';
import { STATISTICS_BUILTINS } from './statistics.js';
import { DIRECTIONAL_BUILTINS } from './directional.js';
import { SERIES_BUILTINS } from './series.js';
import { INDICATOR_BUILTINS } from './indicators.js';
import { TIME_BUILTINS } from './time.js';
import { STOP_BUILTINS } from './stops.js';

export interface ParameterSignature {
    readonly name: string;
    readonly type: Type;
    readonly optional?: boolean;
}

export interface FunctionSignature {
    readonly name: string;
    readonly parameters: readonly ParameterSignature[];
    readonly returns: Type;
    /** Marks `plot`, `hline` and `plotShape`: what a formula exists to produce. */
    readonly emitsOutput?: boolean;
    /** Marks `int`, `float`, `bool`, `text` and `source`: only legal in `input`. */
    readonly inputConstructor?: boolean;
}

const required = (name: string, type: Type): ParameterSignature => ({ name, type });
const optional = (name: string, type: Type): ParameterSignature => ({
    name,
    type,
    optional: true,
});

/**
 * Where names come from.
 *
 * Signatures live apart from implementations so the checker can be complete
 * before a single built-in is written, and so the platform can present
 * exactly this table to a formula that imports a protected indicator — the
 * shape of a function is not the secret; its body is.
 */
const SIGNATURES: readonly FunctionSignature[] = [
    // time — every one resolves in the exchange's timezone, and every one is a
    // series because a formula is evaluated at every bar.
    { name: 'year', parameters: [], returns: SERIES },
    { name: 'month', parameters: [], returns: SERIES },
    { name: 'day', parameters: [], returns: SERIES },
    { name: 'dayOfWeek', parameters: [], returns: SERIES },
    { name: 'hour', parameters: [], returns: SERIES },
    { name: 'minute', parameters: [], returns: SERIES },
    { name: 'timestamp', parameters: [], returns: SERIES },
    { name: 'interval', parameters: [], returns: SERIES },
    { name: 'isFirstBarOfSession', parameters: [], returns: SERIES },
    { name: 'isLastBarOfSession', parameters: [], returns: SERIES },

    // averages and oscillators
    {
        name: 'sma',
        parameters: [required('source', SERIES), required('length', INT)],
        returns: SERIES,
    },
    {
        name: 'ema',
        parameters: [required('source', SERIES), required('length', INT)],
        returns: SERIES,
    },
    {
        name: 'wma',
        parameters: [required('source', SERIES), required('length', INT)],
        returns: SERIES,
    },
    {
        name: 'rsi',
        parameters: [required('source', SERIES), required('length', INT)],
        returns: SERIES,
    },
    { name: 'atr', parameters: [required('length', INT)], returns: SERIES },
    {
        name: 'wilders',
        parameters: [required('source', SERIES), required('length', INT)],
        returns: SERIES,
    },
    {
        name: 'stdev',
        parameters: [required('source', SERIES), required('length', INT)],
        returns: SERIES,
    },
    {
        name: 'bbands',
        parameters: [
            required('source', SERIES),
            required('length', INT),
            optional('deviations', NUMBER),
        ],
        returns: record({ upper: SERIES, middle: SERIES, lower: SERIES }),
    },
    {
        name: 'stochastic',
        parameters: [required('k', INT), optional('d', INT), optional('smooth', INT)],
        returns: record({ k: SERIES, d: SERIES }),
    },
    {
        name: 'roc',
        parameters: [required('source', SERIES), required('length', INT)],
        returns: SERIES,
    },
    {
        name: 'momentum',
        parameters: [required('source', SERIES), required('length', INT)],
        returns: SERIES,
    },
    { name: 'adx', parameters: [required('length', INT)], returns: SERIES },
    {
        name: 'cci',
        parameters: [required('source', SERIES), required('length', INT)],
        returns: SERIES,
    },
    {
        name: 'supertrend',
        parameters: [optional('factor', NUMBER), optional('length', INT)],
        returns: record({ line: SERIES, direction: SERIES }),
    },
    {
        name: 'sar',
        parameters: [
            optional('start', NUMBER),
            optional('increment', NUMBER),
            optional('maximum', NUMBER),
        ],
        returns: SERIES,
    },
    { name: 'plusDI', parameters: [required('length', INT)], returns: SERIES },
    { name: 'minusDI', parameters: [required('length', INT)], returns: SERIES },
    {
        name: 'macd',
        parameters: [
            required('source', SERIES),
            optional('fast', INT),
            optional('slow', INT),
            optional('signal', INT),
        ],
        returns: record({ macd: SERIES, signal: SERIES, histogram: SERIES }),
    },

    // series shaping
    {
        name: 'ref',
        parameters: [required('source', SERIES), required('offset', INT)],
        returns: SERIES,
    },
    {
        name: 'sum',
        parameters: [required('source', SERIES), required('length', INT)],
        returns: SERIES,
    },
    {
        name: 'highest',
        parameters: [required('source', SERIES), required('length', INT)],
        returns: SERIES,
    },
    {
        name: 'lowest',
        parameters: [required('source', SERIES), required('length', INT)],
        returns: SERIES,
    },
    {
        name: 'change',
        parameters: [required('source', SERIES), optional('length', INT)],
        returns: SERIES,
    },
    {
        name: 'crossover',
        parameters: [required('a', SERIES), required('b', SERIES)],
        returns: SERIES,
    },
    {
        name: 'crossunder',
        parameters: [required('a', SERIES), required('b', SERIES)],
        returns: SERIES,
    },
    { name: 'cross', parameters: [required('a', SERIES), required('b', SERIES)], returns: SERIES },
    {
        name: 'highestBars',
        parameters: [required('source', SERIES), required('length', INT)],
        returns: SERIES,
    },
    {
        name: 'lowestBars',
        parameters: [required('source', SERIES), required('length', INT)],
        returns: SERIES,
    },
    { name: 'cum', parameters: [required('source', SERIES)], returns: SERIES },
    // Restart on every bar the condition holds: a session's running total, high, low.
    {
        name: 'sumSince',
        parameters: [required('condition', SERIES), required('source', SERIES)],
        returns: SERIES,
    },
    {
        name: 'highestSince',
        parameters: [required('condition', SERIES), required('source', SERIES)],
        returns: SERIES,
    },
    {
        name: 'lowestSince',
        parameters: [required('condition', SERIES), required('source', SERIES)],
        returns: SERIES,
    },
    {
        name: 'valueWhen',
        parameters: [
            required('condition', SERIES),
            required('source', SERIES),
            optional('occurrence', INT),
        ],
        returns: SERIES,
    },
    { name: 'barsSince', parameters: [required('condition', SERIES)], returns: SERIES },
    // A scalar, not a series: the point of it is to collapse one.
    { name: 'lastValue', parameters: [required('source', SERIES)], returns: NUMBER },
    // Also available as the bar variable of the same name, because AmiBroker
    // spells it as a call and TradingView as a variable, and both are cheap.
    { name: 'barIndex', parameters: [], returns: SERIES },
    {
        name: 'iif',
        parameters: [
            required('condition', SERIES),
            required('whenTrue', SERIES),
            required('whenFalse', SERIES),
        ],
        returns: SERIES,
    },
    { name: 'na', parameters: [required('value', SERIES)], returns: SERIES },
    {
        name: 'nz',
        parameters: [required('value', SERIES), optional('replacement', NUMBER)],
        returns: SERIES,
    },

    // arithmetic
    { name: 'abs', parameters: [required('value', SERIES)], returns: SERIES },
    { name: 'sqrt', parameters: [required('value', SERIES)], returns: SERIES },
    { name: 'log', parameters: [required('value', SERIES)], returns: SERIES },
    { name: 'log10', parameters: [required('value', SERIES)], returns: SERIES },
    { name: 'sign', parameters: [required('value', SERIES)], returns: SERIES },
    {
        name: 'clamp',
        parameters: [
            required('value', SERIES),
            required('lower', NUMBER),
            required('upper', NUMBER),
        ],
        returns: SERIES,
    },
    { name: 'exp', parameters: [required('value', SERIES)], returns: SERIES },
    { name: 'round', parameters: [required('value', SERIES)], returns: SERIES },
    { name: 'floor', parameters: [required('value', SERIES)], returns: SERIES },
    { name: 'ceil', parameters: [required('value', SERIES)], returns: SERIES },
    { name: 'max', parameters: [required('a', SERIES), required('b', SERIES)], returns: SERIES },
    { name: 'min', parameters: [required('a', SERIES), required('b', SERIES)], returns: SERIES },
    {
        name: 'pow',
        parameters: [required('base', SERIES), required('exponent', NUMBER)],
        returns: SERIES,
    },

    // output — the series comes first, with optional display modifiers after,
    // the same order used across every reference product.
    {
        name: 'plot',
        parameters: [
            required('value', SERIES),
            optional('title', STRING),
            optional('color', STRING),
            optional('width', INT),
            optional('style', STRING),
            optional('pane', STRING),
            optional('opacity', NUMBER),
            optional('lineStyle', STRING),
            optional('baseline', NUMBER),
            optional('offset', INT),
            optional('trackPrice', BOOL),
            optional('colors', COLOR_SERIES),
        ],
        returns: VOID,
        emitsOutput: true,
    },
    {
        /**
         * A colour per bar.
         *
         * Its own form rather than `iif`, because `iif` is numeric: the IR
         * carries numbers and nothing else, and a colour series is a different
         * kind of thing rather than a number that happens to look like one.
         */
        name: 'colorWhen',
        parameters: [
            required('condition', SERIES),
            required('whenTrue', STRING),
            required('whenFalse', STRING),
        ],
        returns: COLOR_SERIES,
    },
    {
        /**
         * A series from another instrument.
         *
         * The symbol is a string literal so the host can authorize it before the
         * run: a computed symbol could not be checked, and authorization after
         * the fact is authorization that already leaked.
         */
        name: 'foreign',
        parameters: [required('symbol', STRING), required('field', SERIES)],
        returns: SERIES,
    },
    {
        /**
         * The condition a scan is looking for.
         *
         * One per formula: two conditions would be two answers with no rule for
         * which wins.
         */
        name: 'filter',
        parameters: [required('condition', SERIES)],
        returns: VOID,
        emitsOutput: true,
    },
    {
        /**
         * When a strategy is in the market.
         *
         * One per formula: two entry conditions are two answers with no rule
         * for which wins.
         */
        name: 'buy',
        parameters: [required('condition', SERIES)],
        returns: VOID,
        emitsOutput: true,
    },
    {
        /** When it leaves. Optional: a strategy may exit on a stop. */
        name: 'sell',
        parameters: [required('condition', SERIES)],
        returns: VOID,
        emitsOutput: true,
    },
    {
        /**
         * One column of a research table.
         *
         * The name comes first here, unlike `plot`: a column is read as a
         * spreadsheet heading, and the heading is what the author is naming.
         */
        name: 'column',
        parameters: [
            required('name', STRING),
            required('value', SERIES),
            optional('format', STRING),
            optional('decimals', INT),
            optional('colorScale', STRING),
            optional('align', STRING),
        ],
        returns: VOID,
        emitsOutput: true,
    },
    {
        name: 'hline',
        parameters: [
            required('value', NUMBER),
            optional('title', STRING),
            optional('color', STRING),
            optional('lineStyle', STRING),
            optional('pane', STRING),
            optional('width', INT),
        ],
        returns: VOID,
        emitsOutput: true,
    },
    {
        // One signature covers both forms. A level is a constant, and a constant
        // broadcasts into a series — so filling between two levels and filling
        // between two plots are the same call, and filling between two arbitrary
        // series (which Bollinger needs) comes free rather than third.
        name: 'fill',
        parameters: [
            required('lower', SERIES),
            required('upper', SERIES),
            optional('color', STRING),
            optional('opacity', NUMBER),
            optional('pane', STRING),
            optional('title', STRING),
            optional('offset', INT),
        ],
        returns: VOID,
        emitsOutput: true,
    },
    {
        name: 'plotShape',
        parameters: [
            required('condition', SERIES),
            optional('shape', STRING),
            optional('location', STRING),
            optional('color', STRING),
            optional('size', STRING),
            optional('title', STRING),
            optional('price', SERIES),
            optional('pane', STRING),
            optional('text', STRING),
        ],
        returns: VOID,
        emitsOutput: true,
    },

    // input constructors
    {
        name: 'int',
        parameters: [
            required('default', INT),
            optional('title', STRING),
            optional('min', INT),
            optional('max', INT),
            optional('step', INT),
        ],
        returns: INT,
        inputConstructor: true,
    },
    {
        name: 'float',
        parameters: [
            required('default', NUMBER),
            optional('title', STRING),
            optional('min', NUMBER),
            optional('max', NUMBER),
            optional('step', NUMBER),
        ],
        returns: NUMBER,
        inputConstructor: true,
    },
    {
        name: 'bool',
        parameters: [required('default', BOOL), optional('title', STRING)],
        returns: BOOL,
        inputConstructor: true,
    },
    {
        name: 'text',
        parameters: [required('default', STRING), optional('title', STRING)],
        returns: STRING,
        inputConstructor: true,
    },
    {
        name: 'source',
        parameters: [required('default', SERIES), optional('title', STRING)],
        returns: SERIES,
        inputConstructor: true,
    },
];

export const FUNCTIONS: ReadonlyMap<string, FunctionSignature> = new Map(
    SIGNATURES.map((signature) => [signature.name, signature]),
);

/**
 * The bars themselves.
 *
 * These are the only values a formula gets for free, and every one of them is
 * a series: there is no syntax for "the current price" as a scalar, because a
 * formula is evaluated at every bar and a scalar would quietly mean the last.
 */
export const VARIABLES: ReadonlyMap<string, Type> = new Map<string, Type>([
    ['open', SERIES],
    ['high', SERIES],
    ['low', SERIES],
    ['close', SERIES],
    ['volume', SERIES],
    ['barIndex', SERIES],
]);

/**
 * Name to behaviour.
 *
 * Separate from the signatures above because they answer different questions
 * at different times: the checker asks what a call means before anything runs,
 * the interpreter asks what it does. A test holds the two sets equal, so a
 * function can never be callable with nothing behind it.
 */
export const IMPLEMENTATIONS: ReadonlyMap<string, Implementation> = new Map(
    Object.entries({
        ...MATH_BUILTINS,
        ...SERIES_BUILTINS,
        ...INDICATOR_BUILTINS,
        ...STATISTICS_BUILTINS,
        ...DIRECTIONAL_BUILTINS,
        ...TIME_BUILTINS,
        ...STOP_BUILTINS,
    }),
);

/**
 * The expression an `input` falls back to.
 *
 * `input n = int(14, min = 1)` describes a control and carries its default in
 * the first slot; `input n = 14` is the default itself. Lives here because
 * the checker and the lowering both need the same answer, and two answers
 * would mean a control opening on a value the formula does not use.
 */
export function inputDefaultExpression(value: Expression): Expression {
    if (value.kind !== 'call' || value.callee.kind !== 'identifier') return value;

    const signature = FUNCTIONS.get(value.callee.name);
    if (signature?.inputConstructor !== true) return value;

    let positional = 0;
    for (const argument of value.args) {
        const index =
            argument.name === null
                ? positional++
                : signature.parameters.findIndex((parameter) => parameter.name === argument.name);
        if (index === 0) return argument.value;
    }
    return value;
}
