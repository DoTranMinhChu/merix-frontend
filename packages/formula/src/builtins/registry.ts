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
import {
    COLUMN_ALIGNS,
    COLUMN_FORMATS,
    COLUMN_SCALES,
    LINE_STYLES,
    PLOT_KINDS,
    SHAPE_LOCATIONS,
    SHAPE_SIZES,
    SHAPE_STYLES,
} from '../output.js';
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
    /** Chỉ nhận một trong các chữ này. */
    readonly choices?: readonly string[];
}

export interface FunctionSignature {
    readonly name: string;
    readonly parameters: readonly ParameterSignature[];
    readonly returns: Type;
    /** Lời gọi tạo ra kết quả của công thức. */
    readonly emitsOutput?: boolean;
    /** Chỉ hợp lệ trong `input`. */
    readonly inputConstructor?: boolean;
}

const required = (name: string, type: Type): ParameterSignature => ({ name, type });
const optional = (name: string, type: Type): ParameterSignature => ({
    name,
    type,
    optional: true,
});
const choice = (name: string, choices: readonly string[]): ParameterSignature => ({
    ...optional(name, STRING),
    choices,
});

const SIGNATURES: readonly FunctionSignature[] = [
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
    // Tính lại từ đầu ở mọi nến mà điều kiện đúng.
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
    { name: 'lastValue', parameters: [required('source', SERIES)], returns: NUMBER },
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

    {
        name: 'plot',
        parameters: [
            required('value', SERIES),
            optional('title', STRING),
            optional('color', STRING),
            optional('width', INT),
            choice('style', PLOT_KINDS),
            optional('pane', STRING),
            optional('opacity', NUMBER),
            choice('lineStyle', LINE_STYLES),
            optional('baseline', NUMBER),
            optional('offset', INT),
            optional('trackPrice', BOOL),
            optional('colors', COLOR_SERIES),
        ],
        returns: VOID,
        emitsOutput: true,
    },
    {
        name: 'colorWhen',
        parameters: [
            required('condition', SERIES),
            required('whenTrue', STRING),
            required('whenFalse', STRING),
        ],
        returns: COLOR_SERIES,
    },
    {
        /** Mã phải là chuỗi cố định để nơi chạy kiểm quyền được trước khi chạy. */
        name: 'foreign',
        parameters: [required('symbol', STRING), required('field', SERIES)],
        returns: SERIES,
    },
    {
        name: 'filter',
        parameters: [required('condition', SERIES)],
        returns: VOID,
        emitsOutput: true,
    },
    {
        name: 'buy',
        parameters: [required('condition', SERIES)],
        returns: VOID,
        emitsOutput: true,
    },
    {
        name: 'sell',
        parameters: [required('condition', SERIES)],
        returns: VOID,
        emitsOutput: true,
    },
    {
        name: 'column',
        parameters: [
            required('name', STRING),
            required('value', SERIES),
            choice('format', COLUMN_FORMATS),
            optional('decimals', INT),
            choice('colorScale', COLUMN_SCALES),
            choice('align', COLUMN_ALIGNS),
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
            choice('lineStyle', LINE_STYLES),
            optional('pane', STRING),
            optional('width', INT),
        ],
        returns: VOID,
        emitsOutput: true,
    },
    {
        // Hằng số cũng là một dãy, nên tô giữa hai mức và giữa hai đường là cùng một lời gọi.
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
            choice('shape', SHAPE_STYLES),
            choice('location', SHAPE_LOCATIONS),
            optional('color', STRING),
            choice('size', SHAPE_SIZES),
            optional('title', STRING),
            optional('price', SERIES),
            optional('pane', STRING),
            optional('text', STRING),
        ],
        returns: VOID,
        emitsOutput: true,
    },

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

export const VARIABLES: ReadonlyMap<string, Type> = new Map<string, Type>([
    ['open', SERIES],
    ['high', SERIES],
    ['low', SERIES],
    ['close', SERIES],
    ['volume', SERIES],
    ['barIndex', SERIES],
]);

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
 * Biểu thức mặc định của một `input`: ô đầu của `int(14, min = 1)`, hay chính nó khi viết
 * `input n = 14`.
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
