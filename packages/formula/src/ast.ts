import type { Diagnostic } from './diagnostics.js';

/**
 * Every node knows the stretch of source it came from.
 *
 * Offsets rather than line/column: positions are resolved lazily by
 * `positionAt` when a diagnostic is built, so parsing a large formula does not
 * pay for line counting on every node.
 */
export interface Span {
    readonly start: number;
    readonly end: number;
}

/**
 * Chỉ vị trí của một nút, bỏ phần còn lại.
 *
 * Một nút cũng vừa kiểu `Span`, nhưng giữ nó làm vị trí là giữ cả cây con: đóng
 * băng một chương trình khi đó chép cây ấy vào từng lệnh.
 */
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

/** `ta.ema` — the only way to reach into an imported indicator. */
export interface MemberExpression extends Span {
    readonly kind: 'member';
    readonly object: Expression;
    readonly property: string;
}

/**
 * `close[1]` — the value one bar back.
 *
 * The offset is an expression rather than a literal so a formula can say
 * `close[length - 1]`. It counts backwards, always: there is no syntax for
 * reading forward, which is the first of the two places look-ahead is shut
 * out. The second is the checker, which rejects a negative offset.
 */
export interface IndexExpression extends Span {
    readonly kind: 'index';
    readonly target: Expression;
    readonly offset: Expression;
}

export interface Argument extends Span {
    /** `null` for a positional argument. */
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

/**
 * What a broken expression leaves behind.
 *
 * The parser reports and continues rather than throwing, so the tree stays
 * complete enough for an editor to keep highlighting and for the checker to go
 * on finding unrelated mistakes. Later passes treat it as "already reported".
 */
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

/** `indicator("My RSI", overlay = true)` — the header every formula opens with. */
export interface DeclarationStatement extends Span {
    readonly kind: 'declaration';
    readonly form: 'indicator' | 'strategy';
    readonly args: readonly Argument[];
}

/**
 * `import team.rsiPlus@1.2.0 as base`.
 *
 * The version is not optional in meaning, only in the tree: a missing pin is
 * reported where it is found and the node is still produced, because an editor
 * that stops understanding the file at the first unfinished import is an
 * editor that goes dark while you type.
 */
export interface ImportStatement extends Span {
    readonly kind: 'import';
    readonly path: readonly string[];
    readonly version: string | null;
    readonly alias: string | null;
}

/** `extend team.base@1.0.0 as parent` — wrap a parent rather than copy it. */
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

/**
 * `fn name(a, b) = expr`, or the same with a block body.
 *
 * The body is always a statement list; the single-expression form is the
 * one-element list, so nothing downstream has two shapes to handle. The last
 * statement is the value, which is checked rather than assumed.
 */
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
