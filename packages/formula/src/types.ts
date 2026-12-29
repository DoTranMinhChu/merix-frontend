import type { Span } from './ast.js';

/**
 * The type lattice.
 *
 * Deliberately small. A broker writing an indicator thinks in two kinds of
 * thing — a column of numbers down the chart, and a single value — and every
 * distinction beyond that has to earn its place by catching a real mistake.
 */
export interface SeriesType {
    readonly kind: 'series';
}
export interface NumberType {
    readonly kind: 'number';
}
export interface IntType {
    readonly kind: 'int';
}
export interface BoolType {
    readonly kind: 'bool';
}
export interface StringType {
    readonly kind: 'string';
}
export interface VoidType {
    readonly kind: 'void';
}

/**
 * The type of something already reported as wrong.
 *
 * It is assignable to and from everything, so one mistake produces one
 * diagnostic instead of one per use downstream.
 */
export interface UnknownType {
    readonly kind: 'unknown';
}

/** An imported indicator, whose signature only the module resolver can know. */
export interface ModuleType {
    readonly kind: 'module';
}

/** A named group of series — what `macd` returns. */
export interface RecordType {
    readonly kind: 'record';
    readonly fields: Readonly<Record<string, Type>>;
}

export type Type =
    | SeriesType
    | NumberType
    | IntType
    | BoolType
    | StringType
    | VoidType
    | UnknownType
    | ModuleType
    | RecordType
    | FunctionType
    | ColorSeriesType;

export const SERIES: SeriesType = { kind: 'series' };
export const NUMBER: NumberType = { kind: 'number' };
export const INT: IntType = { kind: 'int' };
export const BOOL: BoolType = { kind: 'bool' };
export const STRING: StringType = { kind: 'string' };
export const VOID: VoidType = { kind: 'void' };
export const UNKNOWN: UnknownType = { kind: 'unknown' };
export const MODULE: ModuleType = { kind: 'module' };

/**
 * Không biết kiểu gì, nhưng chắc chắn là một giá trị nên không gọi được: tham số, hay thứ
 * một hàm trả lại. Vẫn có thể là một nhóm (`bbands`) hay một import, nên đọc phần được.
 *
 * So bằng định danh đối tượng, để `q = p` cũng mang theo; mọi nơi khác nó là
 * `unknown` như thường. `UNKNOWN` thì vẫn gọi được, vì `f = m.line` có kiểu đó.
 */
export const VALUE: UnknownType = { kind: 'unknown' };

/** Như {@link VALUE}, và chắc chắn là một dãy hay một số: kết quả của import hay phép tính. */
export const PLAIN: UnknownType = { kind: 'unknown' };

/** A colour per bar. Produced only by `colorWhen`. */
export interface ColorSeriesType {
    readonly kind: 'colorSeries';
}

export const COLOR_SERIES: ColorSeriesType = { kind: 'colorSeries' };

/**
 * A function the author declared in this formula.
 *
 * It carries its parameter names so a call can be checked against them, and
 * is deliberately not a value: `plot(f)` is a mistake worth naming rather
 * than a plot of nothing.
 */
export interface FunctionType {
    readonly kind: 'function';
    readonly parameters: readonly string[];
    /** {@link PLAIN} hay {@link VALUE}: kiểu thật còn tuỳ vào đối số ở chỗ gọi. */
    readonly returns: Type;
}

export function record(fields: Readonly<Record<string, Type>>): RecordType {
    return { kind: 'record', fields };
}

/** What a diagnostic calls this type. */
export function typeName(type: Type): string {
    return type.kind === 'record' ? `{ ${Object.keys(type.fields).join(', ')} }` : type.kind;
}

/** A value of this type can stand in for a single number. */
export function isScalarNumeric(type: Type): boolean {
    return type.kind === 'number' || type.kind === 'int';
}

/**
 * Can a value of `from` be used where `to` is wanted?
 *
 * Scalars broadcast into series — `close + 1` adds one to every bar — which is
 * the single rule that makes formulas read the way a trader describes them.
 * Nothing flows the other way: a series cannot collapse into a number, because
 * there is no honest answer to which bar it would collapse to.
 */
export function isAssignable(from: Type, to: Type): boolean {
    if (from.kind === 'unknown' || to.kind === 'unknown') return true;
    if (from.kind === to.kind) {
        if (from.kind === 'record' && to.kind === 'record') {
            return Object.keys(to.fields).every((field) => field in from.fields);
        }
        return true;
    }

    if (to.kind === 'series') {
        return from.kind === 'number' || from.kind === 'int' || from.kind === 'bool';
    }
    if (to.kind === 'number') return from.kind === 'int';

    return false;
}

/** The type an operation over these two operands produces. */
export function broadcast(left: Type, right: Type, scalar: Type): Type {
    if (left.kind === 'unknown' || right.kind === 'unknown') return PLAIN;
    return left.kind === 'series' || right.kind === 'series' ? SERIES : scalar;
}

/**
 * The header a formula opens with: `indicator("My RSI", overlay = false)`.
 *
 * A host needs both halves — the name for a legend and a title bar, and
 * `overlay` to decide whether the plots belong over the price or in a pane of
 * their own. Each is null where the formula did not say, rather than defaulted
 * here: "the author chose true" and "the author said nothing" are different
 * facts, and only the host knows what to do with the second.
 */
export interface IndicatorDeclaration {
    readonly form: 'indicator' | 'strategy';
    readonly name: string | null;
    readonly overlay: boolean | null;
    readonly span: Span;
}

/** An `input` the host renders a control for and may supply a value to. */
export interface InputDeclaration {
    readonly name: string;
    readonly type: Type;
    /**
     * What the formula itself defaults to, for a host to open a control on.
     *
     * `null` when the default is an expression rather than a literal or a bar
     * series — there is nothing to show until the formula has run.
     */
    readonly defaultValue: number | string | boolean | null;
    /**
     * What the control is called and how far it may go, from the constructor's
     * named arguments (`int(20, title = "Length", min = 1)`). Each is absent
     * when not written as a literal: a host keeps its own label and no bound.
     */
    readonly title?: string;
    readonly min?: number;
    readonly max?: number;
    readonly step?: number;
    readonly span: Span;
}

/** The longest input title a control shows: a label, not a paragraph. */
export const MAX_INPUT_TITLE = 40;

/** A control's title and bounds, each kept only when a control can use it. */
export interface ControlBounds {
    readonly title?: string;
    readonly min?: number;
    readonly max?: number;
    readonly step?: number;
}

/**
 * An input's title and bounds made safe to build a control from, wherever
 * they come from (a formula, a stored version, a server's answer): a title
 * trimmed and cut to {@link MAX_INPUT_TITLE}, an empty one dropped so the
 * host names the input itself; finite bounds only; `min > max` dropped,
 * since no value could be committed; a step that is not positive dropped.
 */
export function controlBounds(raw: {
    readonly title?: unknown;
    readonly min?: unknown;
    readonly max?: unknown;
    readonly step?: unknown;
}): ControlBounds {
    const out: { title?: string; min?: number; max?: number; step?: number } = {};
    // By code point: half an emoji is not valid text and no database stores it.
    const title =
        typeof raw.title === 'string'
            ? [...raw.title.trim()].slice(0, MAX_INPUT_TITLE).join('')
            : '';
    if (title !== '') out.title = title;
    const finite = (value: unknown): value is number =>
        typeof value === 'number' && Number.isFinite(value);
    const { min, max, step } = raw;
    if (!(finite(min) && finite(max) && min > max)) {
        if (finite(min)) out.min = min;
        if (finite(max)) out.max = max;
    }
    if (finite(step) && step > 0) out.step = step;
    return out;
}

/** An `import` or `extend`, for the resolver to pin to a published version. */
export interface ImportDeclaration {
    readonly name: string;
    readonly path: readonly string[];
    readonly version: string | null;
    readonly form: 'import' | 'extend';
    readonly span: Span;
}
