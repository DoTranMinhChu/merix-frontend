import type { BinaryOperator, Span, UnaryOperator } from './ast.js';
import type { InputDeclaration } from './types.js';

/** Cấp phát theo thứ tự đọc. Công thức không gọi tên được thanh ghi nào. */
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

/** `time` có trong dữ liệu nhưng không phải tên công thức viết được. */
export const BAR_FIELDS = ['open', 'high', 'low', 'close', 'volume', 'barIndex', 'time'] as const;

export type BarField = (typeof BAR_FIELDS)[number];

export const EMIT_FORMS = [
    'plot',
    'hline',
    'fill',
    'plotShape',
    'filter',
    'buy',
    'sell',
    'column',
] as const;

export type EmitForm = (typeof EMIT_FORMS)[number];

/** Câu lệnh sinh ra lệnh này. Lệnh do `lower` tự thêm thì không có. */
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
    /** Là thanh ghi chứ không phải giá trị, vì mặc định có thể là một dãy. */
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
    /** Mỗi tham số một ô, theo thứ tự khai báo; `null` khi không được truyền. */
    readonly args: readonly (Register | null)[];
    /**
     * Tên viết ở mỗi đối số khi gọi một import. `lower` không biết tham số của import nên tên được
     * nối lúc chạy.
     */
    readonly argNames?: readonly (string | null)[];
    /** Bỏ lời gọi này có vô hại không. Lời gọi vào import luôn là `false`. */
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
    /** Có mặt thì các lệnh là một chương trình dở dang, không được chạy. */
    readonly tooDeep?: Span;
    readonly instructions: readonly Instruction[];
    readonly registerCount: number;
    readonly inputs: readonly InputDeclaration[];
    /** Tên gắn với thanh ghi ở chỗ khai báo. Tên của một hằng số không ai dùng thì không có ở đây. */
    readonly debugNames: readonly { readonly register: Register; readonly name: string }[];
}
