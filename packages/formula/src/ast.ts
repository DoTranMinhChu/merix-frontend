import type { Diagnostic } from './diagnostics.js';

/** Vị trí tính bằng offset; dòng/cột chỉ được `positionAt` tính khi dựng chẩn đoán. */
export interface Span {
    readonly start: number;
    readonly end: number;
}

/** Truyền thẳng một nút làm `Span` là giữ cả cây con của nó. */
export function spanOf({ start, end }: Span): Span {
    return { start, end };
}

export const BINARY_OPERATORS = [
    'or',
    'and',
    '==',
    '!=',
    '<',
    '<=',
    '>',
    '>=',
    '+',
    '-',
    '*',
    '/',
    '%',
] as const;

export type BinaryOperator = (typeof BINARY_OPERATORS)[number];

export const UNARY_OPERATORS = ['-', 'not'] as const;

export type UnaryOperator = (typeof UNARY_OPERATORS)[number];

export interface NumberLiteral extends Span {
    readonly kind: 'number';
    readonly value: number;
}

export interface StringLiteral extends Span {
    readonly kind: 'string';
    readonly value: string;
}

export interface BooleanLiteral extends Span {
    readonly kind: 'boolean';
    readonly value: boolean;
}

export interface IdentifierExpression extends Span {
    readonly kind: 'identifier';
    readonly name: string;
}

export interface MemberExpression extends Span {
    readonly kind: 'member';
    readonly object: Expression;
    readonly property: string;
}

/** Offset đếm lùi. Không có cú pháp đọc về sau, và bộ kiểm tra từ chối offset âm. */
export interface IndexExpression extends Span {
    readonly kind: 'index';
    readonly target: Expression;
    readonly offset: Expression;
}

export interface Argument extends Span {
    /** `null` khi đối số theo vị trí. */
    readonly name: string | null;
    readonly value: Expression;
}

export interface CallExpression extends Span {
    readonly kind: 'call';
    readonly callee: Expression;
    readonly args: readonly Argument[];
}

export interface UnaryExpression extends Span {
    readonly kind: 'unary';
    readonly operator: UnaryOperator;
    readonly operand: Expression;
}

export interface BinaryExpression extends Span {
    readonly kind: 'binary';
    readonly operator: BinaryOperator;
    readonly left: Expression;
    readonly right: Expression;
}

/** Chỗ của một biểu thức hỏng: lỗi đã được báo, các bước sau bỏ qua nó. */
export interface ErrorExpression extends Span {
    readonly kind: 'error';
}

export type Expression =
    | NumberLiteral
    | StringLiteral
    | BooleanLiteral
    | IdentifierExpression
    | MemberExpression
    | IndexExpression
    | CallExpression
    | UnaryExpression
    | BinaryExpression
    | ErrorExpression;

export interface DeclarationStatement extends Span {
    readonly kind: 'declaration';
    readonly form: 'indicator' | 'strategy';
    readonly args: readonly Argument[];
}

/** `version` là `null` khi thiếu: lỗi đã được báo nhưng nút vẫn có. */
export interface ImportStatement extends Span {
    readonly kind: 'import';
    readonly path: readonly string[];
    readonly version: string | null;
    readonly alias: string | null;
}

export interface ExtendStatement extends Span {
    readonly kind: 'extend';
    readonly path: readonly string[];
    readonly version: string | null;
    readonly alias: string | null;
}

export interface InputStatement extends Span {
    readonly kind: 'input';
    readonly name: string;
    readonly value: Expression;
}

export interface AssignmentStatement extends Span {
    readonly kind: 'assignment';
    readonly name: string;
    readonly value: Expression;
}

/** Dạng một biểu thức cũng là danh sách một câu lệnh. Câu lệnh cuối là giá trị trả về. */
export interface FunctionStatement extends Span {
    readonly kind: 'function';
    readonly name: string;
    readonly parameters: readonly string[];
    readonly body: readonly Statement[];
}

export interface ExpressionStatement extends Span {
    readonly kind: 'expression';
    readonly expression: Expression;
}

export interface IfStatement extends Span {
    readonly kind: 'if';
    readonly test: Expression;
    readonly consequent: readonly Statement[];
    readonly alternate: readonly Statement[];
}

export type Statement =
    | DeclarationStatement
    | ImportStatement
    | ExtendStatement
    | InputStatement
    | FunctionStatement
    | AssignmentStatement
    | ExpressionStatement
    | IfStatement;

export interface Program {
    readonly statements: readonly Statement[];
    readonly diagnostics: readonly Diagnostic[];
}
