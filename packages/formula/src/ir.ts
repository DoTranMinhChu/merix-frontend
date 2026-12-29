import type { BinaryOperator, Span, UnaryOperator } from './ast.js';
import type { InputDeclaration } from './types.js';

/**
 * A place to put a value.
 *
 * Plain numbers, allocated in reading order. Nothing a formula writes names a
 * register, so there is no way for source to address one it was not given.
 */
export type Register = number;

export const OPCODES = {
    Constant: 'constant',
    Text: 'text',
    Bar: 'bar',
    Input: 'input',
    Unary: 'unary',
    Binary: 'binary',
    Ref: 'ref',
    Call: 'call',
    Field: 'field',
    Emit: 'emit',
    Branch: 'branch',
} as const;

export type Opcode = (typeof OPCODES)[keyof typeof OPCODES];

/**
 * The per-bar series a program may be given.
 *
 * `time` is carried but is not a name a formula can write: the time group
 * reads it, and exposing a raw `time` series as well would be two ways to ask
 * the same question with no rule for which one an author should reach for.
 */
export const BAR_FIELDS = ['open', 'high', 'low', 'close', 'volume', 'barIndex', 'time'] as const;

export type BarField = (typeof BAR_FIELDS)[number];

export const EMIT_FORMS = [
    'plot',
    'hline',
    'fill',
    'plotShape',
    /**
     * What a formula produces when it is run as a scan rather than drawn.
     *
     * In the language rather than beside it: one formula is one of four run
     * modes, and bolting these on later would have meant changing the
     * evaluation model.
     */
    'filter',
    /**
     * What a formula produces when it is run as a strategy.
     *
     * Beside `filter` for the same reason `filter` is in the language at
     * all: one formula, four run modes. A strategy split across two sources
     * would be two formulas that cannot see each other's values, and every
     * real rule — "sell at the same average that said buy" — needs them in
     * one place.
     */
    'buy',
    'sell',
    'column',
] as const;

export type EmitForm = (typeof EMIT_FORMS)[number];

/**
 * Where in the source this instruction's statement came from, for a
 * debugger to pause on and an editor to highlight.
 *
 * Optional because lowering is the only place that sets it, and a few
 * internal constructions (a materialised constant with no statement of its
 * own, say) simply have none — a debugger groups those with whichever
 * statement actually caused them to run.
 */
interface Debuggable {
    readonly span?: Span;
}

export interface ConstantInstruction extends Debuggable {
    readonly op: typeof OPCODES.Constant;
    readonly dest: Register;
    readonly value: number;
}

export interface TextInstruction extends Debuggable {
    readonly op: typeof OPCODES.Text;
    readonly dest: Register;
    readonly value: string;
}

export interface BarInstruction extends Debuggable {
    readonly op: typeof OPCODES.Bar;
    readonly dest: Register;
    readonly field: BarField;
}

export interface InputInstruction extends Debuggable {
    readonly op: typeof OPCODES.Input;
    readonly dest: Register;
    readonly name: string;
    /**
     * The value to use when the host supplies none.
     *
     * A register, not a literal: `input src = source(close)` defaults to a
     * series as readily as `input n = int(14)` defaults to a number.
     */
    readonly fallback: Register;
}

export interface UnaryInstruction extends Debuggable {
    readonly op: typeof OPCODES.Unary;
    readonly dest: Register;
    readonly operator: UnaryOperator;
    readonly operand: Register;
}

export interface BinaryInstruction extends Debuggable {
    readonly op: typeof OPCODES.Binary;
    readonly dest: Register;
    readonly operator: BinaryOperator;
    readonly left: Register;
    readonly right: Register;
}

/** `close[n]`, however it was spelled. */
export interface RefInstruction extends Debuggable {
    readonly op: typeof OPCODES.Ref;
    readonly dest: Register;
    readonly source: Register;
    readonly offset: Register;
}

export interface CallInstruction extends Debuggable {
    readonly op: typeof OPCODES.Call;
    readonly dest: Register;
    readonly name: string;
    /** One slot per parameter, in signature order; `null` where nothing was given. */
    readonly args: readonly (Register | null)[];
    /**
     * The name each argument was written with, for a call into an import.
     *
     * A built-in has a signature the lowering can order against. An import does
     * not — its parameters are whatever that program declared — so the names
     * travel with the call and the interpreter binds them at run time. Without
     * this, a caller would have to know the declaration order of a program they
     * are not allowed to read.
     */
    readonly argNames?: readonly (string | null)[];
    /**
     * Whether dropping this call would change nothing.
     *
     * Built-ins are pure by construction. A call into an imported indicator is
     * not assumed to be: its body is not ours to see, so its effects are not
     * ours to reason about, and it is kept even when nobody reads the result.
     */
    readonly pure: boolean;
}

export interface FieldInstruction extends Debuggable {
    readonly op: typeof OPCODES.Field;
    readonly dest: Register;
    readonly source: Register;
    readonly field: string;
}

export interface EmitInstruction extends Debuggable {
    readonly op: typeof OPCODES.Emit;
    readonly form: EmitForm;
    readonly args: readonly (Register | null)[];
}

export interface BranchInstruction extends Debuggable {
    readonly op: typeof OPCODES.Branch;
    readonly test: Register;
    readonly consequent: readonly Instruction[];
    readonly alternate: readonly Instruction[];
}

export type Instruction =
    | ConstantInstruction
    | TextInstruction
    | BarInstruction
    | InputInstruction
    | UnaryInstruction
    | BinaryInstruction
    | RefInstruction
    | CallInstruction
    | FieldInstruction
    | EmitInstruction
    | BranchInstruction;

export interface LoweredProgram {
    /**
     * True when a nest of declared functions went past what is worth compiling.
     * Các lệnh khi đó là một chương trình dở dang, không được chạy.
     *
     * Reported rather than thrown: the rest of the formula is still worth
     * checking, and the author needs to be told which of their helpers to
     * unpick rather than handed a stack trace.
     */
    readonly tooDeep?: boolean;
    readonly instructions: readonly Instruction[];
    readonly registerCount: number;
    readonly inputs: readonly InputDeclaration[];
    /**
     * Which register holds which declared name, for a debugger to show a
     * reader `fast = 63.2` instead of `r7 = 63.2`.
     *
     * Only names bound directly to a register at the point they are declared
     * — an `input` or an assignment whose value already required one, which
     * covers every ordinary `name = expr`. A name bound to a constant that is
     * never otherwise used stays unnamed here: nothing ever materialises a
     * register for it, so there is no step where it would appear anyway.
     */
    readonly debugNames: readonly { readonly register: Register; readonly name: string }[];
}
