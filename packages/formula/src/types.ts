import type { Span } from './ast.js';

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

/** Kiểu của thứ đã báo lỗi: gán được hai chiều với mọi kiểu, để một lỗi chỉ báo một lần. */
export interface UnknownType {
    readonly kind: 'unknown';
}

/** Import; chữ ký chỉ biết được lúc nối. */
export interface ModuleType {
    readonly kind: 'module';
}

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
 * Không biết kiểu gì, nhưng chắc chắn là một giá trị nên không gọi được: tham số, hay thứ một hàm
 * trả lại. Vẫn có thể là một nhóm (`bbands`) hay một import, nên đọc phần được.
 *
 * So bằng định danh đối tượng, để `q = p` cũng mang theo. `UNKNOWN` thì vẫn gọi được, vì
 * `f = m.line` có kiểu đó.
 */
export const VALUE: UnknownType = { kind: 'unknown' };

/** Như {@link VALUE}, và chắc chắn là một dãy hay một số: kết quả của import hay phép tính. */
export const PLAIN: UnknownType = { kind: 'unknown' };

export interface ColorSeriesType {
    readonly kind: 'colorSeries';
}

export const COLOR_SERIES: ColorSeriesType = { kind: 'colorSeries' };

export interface FunctionType {
    readonly kind: 'function';
    readonly parameters: readonly string[];
    /** {@link PLAIN} hay {@link VALUE}: kiểu thật còn tuỳ vào đối số ở chỗ gọi. */
    readonly returns: Type;
}

export function record(fields: Readonly<Record<string, Type>>): RecordType {
    return { kind: 'record', fields };
}

export function typeName(type: Type): string {
    return type.kind === 'record' ? `{ ${Object.keys(type.fields).join(', ')} }` : type.kind;
}

export function isScalarNumeric(type: Type): boolean {
    return type.kind === 'number' || type.kind === 'int';
}

/** Một số dùng được ở chỗ cần dãy, không có chiều ngược lại. */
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

export function broadcast(left: Type, right: Type, scalar: Type): Type {
    if (left.kind === 'unknown' || right.kind === 'unknown') return PLAIN;
    return left.kind === 'series' || right.kind === 'series' ? SERIES : scalar;
}

/** `name` và `overlay` là `null` khi công thức không nói. */
export interface IndicatorDeclaration {
    readonly form: 'indicator' | 'strategy';
    readonly name: string | null;
    readonly overlay: boolean | null;
    readonly span: Span;
}

export interface InputDeclaration {
    readonly name: string;
    readonly type: Type;
    /** `null` khi mặc định là một biểu thức, không phải giá trị viết thẳng hay tên dãy giá. */
    readonly defaultValue: number | string | boolean | null;
    /** Từ các đối số có tên; thiếu khi không viết thẳng giá trị. */
    readonly title?: string;
    readonly min?: number;
    readonly max?: number;
    readonly step?: number;
    readonly span: Span;
}

/** Số ký tự. */
export const MAX_INPUT_TITLE = 40;

export interface ControlBounds {
    readonly title?: string;
    readonly min?: number;
    readonly max?: number;
    readonly step?: number;
}

/**
 * Tiêu đề cắt còn {@link MAX_INPUT_TITLE} ký tự, trống thì bỏ; `min > max` thì bỏ cả hai; `step`
 * không dương thì bỏ.
 */
export function controlBounds(raw: {
    readonly title?: unknown;
    readonly min?: unknown;
    readonly max?: unknown;
    readonly step?: unknown;
}): ControlBounds {
    const out: { title?: string; min?: number; max?: number; step?: number } = {};
    // Cắt theo code point: nửa một emoji không phải chữ hợp lệ và cơ sở dữ liệu không nhận.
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

export interface ImportDeclaration {
    readonly name: string;
    readonly path: readonly string[];
    readonly version: string | null;
    readonly form: 'import' | 'extend';
    readonly span: Span;
}
