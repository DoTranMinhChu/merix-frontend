import {
    spanOf,
    type Argument,
    type Expression,
    type Program,
    type Span,
    type Statement,
} from './ast.js';
import type { CheckResult } from './checker.js';
import { FUNCTIONS, inputDefaultExpression, type FunctionSignature } from './builtins/registry.js';
import {
    BAR_FIELDS,
    EMIT_FORMS,
    OPCODES,
    type BarField,
    type EmitForm,
    type Instruction,
    type LoweredProgram,
    type Register,
} from './ir.js';
import {
    NA,
    add,
    divide,
    equal,
    fromBoolean,
    greater,
    greaterEqual,
    less,
    lessEqual,
    logicalAnd,
    logicalNot,
    logicalOr,
    modulo,
    multiply,
    negate,
    notEqual,
    subtract,
    toBoolean,
} from './runtime/values.js';

/**
 * Hằng số chưa có thanh ghi cho tới khi có thứ cần: `2 * 3 + 1` chỉ thành một lệnh. `module` không
 * phải giá trị, chỉ để gọi qua.
 */
type Value =
    | { readonly kind: 'const'; readonly value: number }
    | { readonly kind: 'text'; readonly value: string }
    | { readonly kind: 'reg'; readonly register: Register }
    | { readonly kind: 'module'; readonly path: string }
    /**
     * Không có lúc chạy: thân hàm được thay vào chỗ gọi, nên IR không cần ngăn xếp lời gọi. Bộ kiểm
     * tra đã chặn đệ quy.
     */
    | {
          readonly kind: 'function';
          readonly parameters: readonly string[];
          readonly body: readonly Statement[];
          /** Các khung nhìn thấy ở nơi khai báo: thân hàm tra tên ở đây. */
          readonly scope: readonly Frame[];
      };

const SCALAR_BINARY: Record<string, (a: number, b: number) => number> = {
    '+': add,
    '-': subtract,
    '*': multiply,
    '/': divide,
    '%': modulo,
    '==': equal,
    '!=': notEqual,
    '<': less,
    '<=': lessEqual,
    '>': greater,
    '>=': greaterEqual,
    and: logicalAnd,
    or: logicalOr,
};

/** Mỗi lời gọi chép cả thân hàm, nên các hàm lồng nhau nhân số lệnh lên theo cấp số. */
const MAX_INLINE_DEPTH = 8;

/**
 * `MAX_INLINE_DEPTH` không chặn được bề rộng: tám hàm, mỗi hàm gọi hàm trước tám lần, là hơn mười
 * triệu lệnh.
 */
export const MAX_REGISTERS = 10_000;

/**
 * Tổng công khai triển: mỗi nút đi qua tính 1, mỗi lệnh sinh ra tính theo {@link instructionCost}.
 * Hàm chỉ gồm hằng số, `plot`, `if` và tên dài đều nhân lên được mà không tốn thanh ghi nào. Phải
 * lớn hơn mức tốn nhất của mã nguồn 64 kB không gọi hàm (chừng 165.000).
 */
const MAX_WORK = 200_000;

/**
 * Số tầng biểu thức và khối lồng nhau, tính xuyên qua các hàm đã khai triển. Phải lớn hơn tổng hai
 * trần của parser (`MAX_DEPTH` và `MAX_HEIGHT`) để công thức không gọi hàm không chạm tới.
 */
export const MAX_NEST = 400;

/** Phần cố định của một lệnh, quy từ chừng 90 byte JSON. */
const INSTRUCTION_BASE = 6;

function instructionCost(instruction: Instruction): number {
    switch (instruction.op) {
        case OPCODES.Text:
            return INSTRUCTION_BASE + instruction.value.length;
        case OPCODES.Field:
            return INSTRUCTION_BASE + instruction.field.length;
        case OPCODES.Input:
            return INSTRUCTION_BASE + instruction.name.length;
        case OPCODES.Emit:
            return INSTRUCTION_BASE + instruction.args.length;
        case OPCODES.Call:
            return (instruction.argNames ?? []).reduce(
                (total, name) => total + (name?.length ?? 0),
                INSTRUCTION_BASE + instruction.name.length,
            );
        default:
            return INSTRUCTION_BASE;
    }
}

const BAR_FIELD_SET = new Set<string>(BAR_FIELDS);
const EMIT_FORM_SET = new Set<string>(EMIT_FORMS);

interface Frame {
    readonly names: Map<string, Value>;
    readonly constants: Map<number, Register>;
    readonly texts: Map<string, Register>;
    readonly bars: Map<string, Register>;
}

function frame(): Frame {
    return { names: new Map(), constants: new Map(), texts: new Map(), bars: new Map() };
}

class Lowerer {
    /** Các khung đang nhìn thấy, trong cùng nằm cuối. */
    #frames: Frame[] = [frame()];
    #inlineDepth = 0;
    /** Chỗ vượt trần. Đặt rồi thì mọi biểu thức và câu lệnh sau đó bị bỏ qua. */
    #tooDeep: Span | null = null;
    #work = 0;
    #nest = 0;
    /** Dãy lệnh đang được nối thêm; là thân nhánh khi đang ở trong một nhánh. */
    #target: Instruction[] = [];
    #next: Register = 0;
    /** Câu lệnh đang hạ mã, gắn vào mọi lệnh nó sinh ra. */
    #currentSpan: Span | undefined = undefined;
    readonly #debugNames: { register: Register; name: string }[] = [];

    lower(program: Program, checked: CheckResult): LoweredProgram {
        for (const statement of program.statements) this.#statement(statement);

        return {
            instructions: this.#sweep(this.#target, new Set()),
            registerCount: this.#next,
            inputs: checked.inputs,
            ...(this.#tooDeep === null ? {} : { tooDeep: this.#tooDeep }),
            debugNames: this.#debugNames,
        };
    }

    /** Chỉ ghi lại câu lệnh chạm trần đầu tiên. */
    #giveUp(): void {
        this.#tooDeep ??= this.#currentSpan ?? { start: 0, end: 0 };
    }

    #allocate(): Register {
        if (this.#next >= MAX_REGISTERS) {
            this.#giveUp();
            return 0;
        }
        const register = this.#next;
        this.#next += 1;
        return register;
    }

    #charge(cost: number): void {
        this.#work += cost;
        if (this.#work > MAX_WORK) this.#giveUp();
    }

    #nameRegister(register: Register, name: string): void {
        this.#charge(name.length);
        this.#debugNames.push({ register, name });
    }

    #emit(instruction: Instruction): void {
        this.#charge(instructionCost(instruction));
        this.#target.push(
            this.#currentSpan === undefined
                ? instruction
                : { ...instruction, span: this.#currentSpan },
        );
    }

    #lookup(name: string): Value | undefined {
        for (let i = this.#frames.length - 1; i >= 0; i -= 1) {
            const found = this.#frames[i]!.names.get(name);
            if (found !== undefined) return found;
        }
        return undefined;
    }

    /**
     * Dùng lại thanh ghi nếu cùng giá trị đã có trong khối này. Bộ nhớ đệm theo từng khối: thanh
     * ghi định nghĩa trong một nhánh không được đọc từ ngoài nhánh.
     */
    #materialize(value: Value): Register {
        const current = this.#frames.at(-1)!;

        switch (value.kind) {
            case 'reg':
                return value.register;

            case 'const': {
                const cached = current.constants.get(value.value);
                if (cached !== undefined) return cached;
                const dest = this.#allocate();
                this.#emit({ op: OPCODES.Constant, dest, value: value.value });
                current.constants.set(value.value, dest);
                return dest;
            }

            case 'text': {
                const cached = current.texts.get(value.value);
                if (cached !== undefined) return cached;
                const dest = this.#allocate();
                this.#emit({ op: OPCODES.Text, dest, value: value.value });
                current.texts.set(value.value, dest);
                return dest;
            }

            case 'module': {
                // Import dùng như một giá trị là gọi nó không đối số.
                const dest = this.#allocate();
                this.#emit({ op: OPCODES.Call, dest, name: value.path, args: [], pure: false });
                return dest;
            }

            case 'function': {
                // Bộ kiểm tra đã báo lỗi này.
                const dest = this.#allocate();
                this.#emit({ op: OPCODES.Constant, dest, value: NA });
                return dest;
            }
        }
    }

    #bar(field: BarField): Value {
        const current = this.#frames.at(-1)!;
        const cached = current.bars.get(field);
        if (cached !== undefined) return { kind: 'reg', register: cached };

        const dest = this.#allocate();
        this.#emit({ op: OPCODES.Bar, dest, field });
        current.bars.set(field, dest);
        return { kind: 'reg', register: dest };
    }

    #statement(statement: Statement): void {
        this.#currentSpan = spanOf(statement);
        this.#charge(1);
        if (this.#tooDeep !== null) return;

        switch (statement.kind) {
            case 'declaration':
                return;

            case 'import':
            case 'extend': {
                const name = statement.alias ?? statement.path.at(-1) ?? '';
                if (name !== '') {
                    this.#frames.at(-1)!.names.set(name, { kind: 'module', path: name });
                }
                return;
            }

            case 'input': {
                const fallback = this.#materialize(
                    this.#expression(inputDefaultExpression(statement.value)),
                );
                const dest = this.#allocate();
                this.#emit({ op: OPCODES.Input, dest, name: statement.name, fallback });
                this.#frames.at(-1)!.names.set(statement.name, { kind: 'reg', register: dest });
                this.#nameRegister(dest, statement.name);
                return;
            }

            case 'assignment': {
                const value = this.#expression(statement.value);
                this.#frames.at(-1)!.names.set(statement.name, value);
                // Hằng số có thể không bao giờ có thanh ghi.
                if (value.kind === 'reg') this.#nameRegister(value.register, statement.name);
                return;
            }

            case 'function':
                this.#frames.at(-1)!.names.set(statement.name, {
                    kind: 'function',
                    parameters: statement.parameters,
                    body: statement.body,
                    scope: [...this.#frames],
                });
                return;

            case 'expression': {
                const emitted = this.#output(statement.expression);
                if (!emitted) this.#expression(statement.expression);
                return;
            }

            case 'if':
                this.#branch(statement);
                return;
        }
    }

    #output(expression: Expression): boolean {
        if (expression.kind !== 'call' || expression.callee.kind !== 'identifier') return false;

        const name = expression.callee.name;
        if (!EMIT_FORM_SET.has(name) || this.#lookup(name) !== undefined) return false;

        const signature = FUNCTIONS.get(name);
        if (signature === undefined) return false;

        this.#emit({
            op: OPCODES.Emit,
            form: name as EmitForm,
            args: this.#slots(expression.args, signature),
        });
        return true;
    }

    #branch(statement: Extract<Statement, { kind: 'if' }>): void {
        const test = this.#expression(statement.test);

        // Điều kiện là hằng số thì nhánh không được chọn không sinh lệnh nào.
        if (test.kind === 'const') {
            const taken =
                toBoolean(test.value) === true ? statement.consequent : statement.alternate;
            this.#scoped(() => {
                for (const inner of taken) this.#statement(inner);
            });
            return;
        }

        const register = this.#materialize(test);
        const consequent = this.#body(statement.consequent);
        const alternate = this.#body(statement.alternate);
        // Vị trí của điều kiện, cho lỗi lúc chạy; thân nhánh đã đổi `#currentSpan`.
        this.#currentSpan = spanOf(statement.test);
        this.#emit({ op: OPCODES.Branch, test: register, consequent, alternate });
    }

    #scoped(run: () => void): void {
        if (this.#nest >= MAX_NEST) {
            this.#giveUp();
            return;
        }
        this.#nest += 1;
        this.#frames.push(frame());
        try {
            run();
        } finally {
            this.#frames.pop();
            this.#nest -= 1;
        }
    }

    #body(statements: readonly Statement[]): Instruction[] {
        const outer = this.#target;
        const inner: Instruction[] = [];
        this.#target = inner;
        try {
            this.#scoped(() => {
                for (const statement of statements) this.#statement(statement);
            });
        } finally {
            this.#target = outer;
        }
        return inner;
    }

    #expression(node: Expression): Value {
        this.#charge(1);
        if (this.#nest >= MAX_NEST) this.#giveUp();
        if (this.#tooDeep !== null) return { kind: 'const', value: NA };

        this.#nest += 1;
        const value = this.#evaluate(node);
        this.#nest -= 1;
        return value;
    }

    #evaluate(node: Expression): Value {
        switch (node.kind) {
            case 'number':
                return { kind: 'const', value: node.value };

            case 'boolean':
                return { kind: 'const', value: fromBoolean(node.value) };

            case 'string':
                return { kind: 'text', value: node.value };

            case 'error':
                return { kind: 'const', value: NA };

            case 'identifier': {
                const bound = this.#lookup(node.name);
                if (bound !== undefined) return bound;
                if (BAR_FIELD_SET.has(node.name)) return this.#bar(node.name as BarField);
                // Bộ kiểm tra đã báo lỗi này.
                return { kind: 'const', value: NA };
            }

            case 'member': {
                const object = this.#expression(node.object);
                if (object.kind === 'module') {
                    return { kind: 'module', path: `${object.path}.${node.property}` };
                }
                const source = this.#materialize(object);
                const dest = this.#allocate();
                this.#emit({ op: OPCODES.Field, dest, source, field: node.property });
                return { kind: 'reg', register: dest };
            }

            case 'index': {
                const source = this.#materialize(this.#expression(node.target));
                const offset = this.#materialize(this.#expression(node.offset));
                const dest = this.#allocate();
                this.#emit({ op: OPCODES.Ref, dest, source, offset });
                return { kind: 'reg', register: dest };
            }

            case 'unary':
                return this.#unary(node);

            case 'binary':
                return this.#binary(node);

            case 'call':
                return this.#call(node);
        }
    }

    #unary(node: Extract<Expression, { kind: 'unary' }>): Value {
        const operand = this.#expression(node.operand);

        if (operand.kind === 'const') {
            const folded =
                node.operator === '-' ? negate(operand.value) : logicalNot(operand.value);
            return { kind: 'const', value: folded };
        }

        const register = this.#materialize(operand);
        const dest = this.#allocate();
        this.#emit({ op: OPCODES.Unary, dest, operator: node.operator, operand: register });
        return { kind: 'reg', register: dest };
    }

    #binary(node: Extract<Expression, { kind: 'binary' }>): Value {
        const left = this.#expression(node.left);
        const right = this.#expression(node.right);

        const fold = SCALAR_BINARY[node.operator];
        if (left.kind === 'const' && right.kind === 'const' && fold !== undefined) {
            return { kind: 'const', value: fold(left.value, right.value) };
        }

        const leftRegister = this.#materialize(left);
        const rightRegister = this.#materialize(right);
        const dest = this.#allocate();
        this.#emit({
            op: OPCODES.Binary,
            dest,
            operator: node.operator,
            left: leftRegister,
            right: rightRegister,
        });
        return { kind: 'reg', register: dest };
    }

    #call(node: Extract<Expression, { kind: 'call' }>): Value {
        const callee = node.callee;

        if (callee.kind === 'identifier') {
            const declared = this.#lookup(callee.name);
            if (declared?.kind === 'function') return this.#inline(declared, node);
        }

        if (callee.kind === 'identifier' || callee.kind === 'member') {
            const bound = this.#expression(callee);
            if (bound.kind === 'module') {
                // Giữ thứ tự và tên như đã viết: tham số của import được nối theo tên lúc chạy.
                const args = node.args.map((argument) =>
                    this.#materialize(this.#expression(argument.value)),
                );
                const argNames = node.args.map((argument) => argument.name);
                const dest = this.#allocate();
                this.#emit({
                    op: OPCODES.Call,
                    dest,
                    name: bound.path,
                    args,
                    argNames,
                    pure: false,
                });
                return { kind: 'reg', register: dest };
            }
        }

        // Tên đã gắn với một giá trị thì không gọi được, dù trùng tên một hàm dựng sẵn.
        if (callee.kind !== 'identifier' || this.#lookup(callee.name) !== undefined) {
            return { kind: 'const', value: NA };
        }

        const signature = FUNCTIONS.get(callee.name);
        if (signature === undefined) return { kind: 'const', value: NA };

        // Đối số thứ hai của `foreign("VNINDEX", close)` là tên trường, không phải dãy `close` của
        // mã này.
        if (signature.name === 'foreign') {
            const symbol = node.args[0]?.value;
            const field = node.args[1]?.value;
            const fieldName = field?.kind === 'identifier' ? field.name : 'close';

            const dest = this.#allocate();
            this.#emit({
                op: OPCODES.Call,
                dest,
                name: 'foreign',
                args: [
                    this.#materialize(
                        symbol === undefined
                            ? { kind: 'const', value: NA }
                            : this.#expression(symbol),
                    ),
                    this.#materialize({ kind: 'text', value: fieldName }),
                ],
                pure: true,
            });
            return { kind: 'reg', register: dest };
        }

        if (signature.name === 'ref') {
            const slots = this.#slots(node.args, signature);
            const dest = this.#allocate();
            this.#emit({
                op: OPCODES.Ref,
                dest,
                source: slots[0] ?? this.#materialize({ kind: 'const', value: NA }),
                offset: slots[1] ?? this.#materialize({ kind: 'const', value: 0 }),
            });
            return { kind: 'reg', register: dest };
        }

        const args = this.#slots(node.args, signature);
        const dest = this.#allocate();
        this.#emit({ op: OPCODES.Call, dest, name: signature.name, args, pure: true });
        return { kind: 'reg', register: dest };
    }

    /**
     * Thay thân hàm vào chỗ gọi. Đối số được hạ mã trong phạm vi của nơi gọi trước, rồi mới gắn vào
     * tham số.
     */
    #inline(
        declared: Extract<Value, { kind: 'function' }>,
        node: Extract<Expression, { kind: 'call' }>,
    ): Value {
        if (this.#inlineDepth >= MAX_INLINE_DEPTH) {
            this.#giveUp();
            return { kind: 'const', value: NA };
        }

        const args = node.args.map((argument) => this.#expression(argument.value));

        const bindings = frame();
        for (const [index, parameter] of declared.parameters.entries()) {
            bindings.names.set(parameter, args[index] ?? { kind: 'const', value: NA });
        }

        // Thay cả ngăn khung chứ không chồng lên: tham số của hàm gọi không được che tên mà thân
        // hàm này đọc.
        const caller = this.#frames;
        const callSpan = this.#currentSpan;
        this.#frames = [...declared.scope, bindings];
        this.#inlineDepth += 1;
        try {
            let result: Value = { kind: 'const', value: NA };
            for (const statement of declared.body) {
                if (statement.kind === 'expression') {
                    // Hàm một biểu thức thì thuộc về dòng gọi nó.
                    if (declared.body.length > 1) this.#currentSpan = spanOf(statement);
                    result = this.#expression(statement.expression);
                    continue;
                }
                this.#statement(statement);
            }
            return result;
        } finally {
            this.#inlineDepth -= 1;
            this.#frames = caller;
            this.#currentSpan = callSpan;
        }
    }

    /**
     * Hạ mã theo thứ tự tham số, không theo thứ tự viết; an toàn vì đối số của hàm dựng sẵn không
     * có tác dụng phụ.
     */
    #slots(args: readonly Argument[], signature: FunctionSignature): (Register | null)[] {
        const placed: (Argument | null)[] = signature.parameters.map(() => null);
        let positional = 0;

        for (const argument of args) {
            const index =
                argument.name === null
                    ? positional++
                    : signature.parameters.findIndex(
                          (parameter) => parameter.name === argument.name,
                      );
            // Ngoài khoảng thì bộ kiểm tra đã báo lỗi.
            if (index >= 0 && index < placed.length) placed[index] = argument;
        }

        return placed.map((argument) =>
            argument === null ? null : this.#materialize(this.#expression(argument.value)),
        );
    }

    /**
     * Bỏ lệnh không ai đọc kết quả. Đi ngược để cả chuỗi phụ thuộc rơi trong một lượt; thân nhánh
     * quét trước để giữ lệnh định nghĩa thanh ghi mà nó đọc.
     */
    #sweep(instructions: readonly Instruction[], used: Set<Register>): Instruction[] {
        const kept: Instruction[] = [];

        for (let i = instructions.length - 1; i >= 0; i -= 1) {
            const instruction = instructions[i]!;

            if (instruction.op === OPCODES.Branch) {
                const consequent = this.#sweep(instruction.consequent, used);
                const alternate = this.#sweep(instruction.alternate, used);
                used.add(instruction.test);
                kept.push({ ...instruction, consequent, alternate });
                continue;
            }

            const unconditional =
                instruction.op === OPCODES.Emit ||
                (instruction.op === OPCODES.Call && !instruction.pure);

            if (!unconditional && !used.has(instruction.dest)) continue;

            for (const register of reads(instruction)) used.add(register);
            kept.push(instruction);
        }

        return kept.reverse();
    }
}

function reads(instruction: Instruction): Register[] {
    switch (instruction.op) {
        case OPCODES.Unary:
            return [instruction.operand];
        case OPCODES.Binary:
            return [instruction.left, instruction.right];
        case OPCODES.Ref:
            return [instruction.source, instruction.offset];
        case OPCODES.Field:
            return [instruction.source];
        case OPCODES.Input:
            return [instruction.fallback];
        case OPCODES.Call:
        case OPCODES.Emit:
            return instruction.args.filter((register): register is Register => register !== null);
        case OPCODES.Branch:
            return [instruction.test];
        default:
            return [];
    }
}

export function lower(program: Program, checked: CheckResult): LoweredProgram {
    return new Lowerer().lower(program, checked);
}
