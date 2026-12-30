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
 * What a lowered expression turned out to be.
 *
 * Constants stay constants until something needs a register, which is how
 * `2 * 3 + 1` becomes one instruction instead of five. A module is not a value
 * at all — it exists only to be called through.
 */
type Value =
    | { readonly kind: 'const'; readonly value: number }
    | { readonly kind: 'text'; readonly value: string }
    | { readonly kind: 'reg'; readonly register: Register }
    | { readonly kind: 'module'; readonly path: string }
    /**
     * A function the author declared.
     *
     * Not a runtime value: it exists to be inlined at the call site. The IR has
     * eleven opcodes, no call stack, and a budget metered per step; keeping all
     * three true is worth more than the instructions a frame would save, and it
     * is only possible because recursion is refused by the checker.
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

/**
 * How deep a nest of declared functions may go before lowering gives up.
 *
 * Each call substitutes a body, so nested helpers multiply: a chain twenty
 * deep where each one calls its predecessor twice is a million instructions
 * from four lines of source. Eight is far past any helper a person writes and
 * nowhere near the point where the substitution runs away.
 */
const MAX_INLINE_DEPTH = 8;

/**
 * Số thanh ghi tối đa sau khi khai triển hàm.
 *
 * Độ sâu 8 không chặn được bề rộng: tám hàm, mỗi hàm gọi hàm trước tám lần, là
 * hơn mười triệu lệnh từ chưa tới 1 kB mã nguồn.
 */
export const MAX_REGISTERS = 10_000;

/**
 * Tổng công khai triển: mỗi nút đi qua tính 1, mỗi lệnh sinh ra tính theo
 * {@link instructionCost}.
 *
 * Trần thanh ghi không đủ một mình. Hàm chỉ gồm hằng số gộp hết, không tốn thanh
 * ghi nào mà vẫn nhân cấp số; `plot` và `if` cũng không tốn; một tên dài 30 kB
 * chép vào vài nghìn lệnh thì ra hàng trăm MB. Mã nguồn 64 kB không gọi hàm nào
 * tốn nhiều nhất chừng 165.000 (toàn dòng `plot(n)`).
 */
const MAX_WORK = 200_000;

/**
 * Số tầng biểu thức và khối lồng nhau, tính xuyên qua các hàm đã khai triển.
 *
 * Bộ phân tích giới hạn từng cây, nhưng tám hàm lồng nhau xếp chồng tám cây lên
 * cùng một ngăn xếp. Phải lớn hơn tổng hai trần của parser để công thức không
 * gọi hàm không bao giờ chạm tới.
 */
export const MAX_NEST = 400;

/** Phần cố định của một lệnh (mã lệnh, thanh ghi, vị trí): chừng 90 byte JSON. */
const INSTRUCTION_BASE = 6;

/** Giá của một lệnh: phần cố định, cộng chữ và ô tham số nó mang theo. */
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

/** One block's worth of names and of already-materialised constants. */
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
    /**
     * Where a nest of helpers went past what is worth compiling.
     *
     * Đặt rồi thì mọi biểu thức và câu lệnh sau đó bị bỏ qua: chương trình đằng
     * nào cũng bị vứt, khai triển tiếp chỉ tốn thời gian và bộ nhớ.
     */
    #tooDeep: Span | null = null;
    #work = 0;
    #nest = 0;
    /** The list being appended to — a branch body while one is being lowered. */
    #target: Instruction[] = [];
    #next: Register = 0;
    /** The statement currently being lowered, attached to whatever it emits. */
    #currentSpan: Span | undefined = undefined;
    /** Registers bound directly to a declared name, for a debugger. */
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

    /** Chạm một trần: ghi lại câu lệnh đang hạ mã, chỉ lần đầu. */
    #giveUp(): void {
        this.#tooDeep ??= this.#currentSpan ?? { start: 0, end: 0 };
    }

    // --------------------------------------------------------------- frames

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

    /** Ghi tên cho trình gỡ lỗi. */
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
     * Turn a value into a register, reusing one where the same value already has
     * one in this block.
     *
     * Caches are per block rather than per program on purpose: a constant first
     * used inside a branch gets its instruction inside that branch, and a
     * register defined there must not be read from outside it.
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
                // A module used where a value is wanted: call it with nothing and let
                // the resolver decide. Impure, because its body is not ours to read.
                const dest = this.#allocate();
                this.#emit({ op: OPCODES.Call, dest, name: value.path, args: [], pure: false });
                return dest;
            }

            case 'function': {
                // The checker refuses a function used as a value, so reaching here
                // means the formula was already reported. Absent is the honest
                // answer, and it is what every other reported mistake lowers to.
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

    // ----------------------------------------------------------- statements

    #statement(statement: Statement): void {
        // Every instruction this statement goes on to emit — directly, or later
        // when a deferred constant first materialises — is tagged with where it
        // came from, so a debugger can pause here and an editor can point at it.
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
                // Only a value that already required a register is named here — one
                // that never gets materialised has no step where it would show up.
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

    /** `plot(...)`, `hline(...)`, `plotShape(...)` — the formula's whole product. */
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

        // A condition that folds picks its side now, and the side not taken is
        // never lowered: an indicator switched off by an input costs nothing.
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
        // A debugger never pauses on the `if` itself, only inside the side that
        // runs. The span is for a condition refused at run time, and the bodies
        // have moved `#currentSpan` on by now.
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

    // ---------------------------------------------------------- expressions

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
                // The checker already reported this; absence is the honest stand-in.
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
                // Written order, with the names kept: an import has no signature here
                // to canonicalise against, and the interpreter binds by name where one
                // was given so a caller need not know a declaration order they cannot
                // see.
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

        // `ref(close, 1)` and `close[1]` are the same thing said twice; they become
        // the same instruction, so the interpreter implements history once.
        // `foreign("VNINDEX", close)` names a field rather than passing one.
        // The second argument is a bar field by name, and lowering it as a
        // series would hand the runtime *this* instrument's values with no way
        // left to say which field the author meant.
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
     * Substitute a declared function's body at the call site.
     *
     * The arguments are lowered in the caller's scope first — they mean what
     * they meant where they were written — and then bound as the body's
     * parameters. The body itself sees only its parameters and what was in scope
     * where it was declared. Nothing of the body escapes: a helper that published
     * its working would make two calls to it interfere.
     *
     * Depth is capped, and so are the registers and the work it all adds up to.
     * Each call substitutes a body, so nested helpers multiply, and a formula
     * that compiled for a minute would be a denial of service written in four
     * lines.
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

        // Thay cả ngăn khung chứ không chồng lên: tham số của hàm gọi trùng tên với thứ
        // thân hàm này đọc thì không được che nó, đúng như bước kiểm kiểu đã hiểu.
        const caller = this.#frames;
        const callSpan = this.#currentSpan;
        this.#frames = [...declared.scope, bindings];
        this.#inlineDepth += 1;
        try {
            let result: Value = { kind: 'const', value: NA };
            for (const statement of declared.body) {
                if (statement.kind === 'expression') {
                    // Hàm một biểu thức thì thuộc về dòng gọi nó: không có bước nào bên trong.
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
     * Place arguments into their parameters' slots.
     *
     * Lowered in parameter order rather than written order, so the same call
     * written two ways produces byte-identical instructions. Safe because every
     * built-in argument is a pure expression; a call into an import keeps its
     * written order, above, where that guarantee does not hold.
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
            // Out of range means the checker already reported it; dropping it here
            // keeps the instruction well-formed rather than compounding the mistake.
            if (index >= 0 && index < placed.length) placed[index] = argument;
        }

        return placed.map((argument) =>
            argument === null ? null : this.#materialize(this.#expression(argument.value)),
        );
    }

    // ------------------------------------------------------- unused work

    /**
     * Drop what nobody reads.
     *
     * Backwards, so a chain falls in one pass: `c` unread makes `b` unread makes
     * `a` unread. Emits and impure calls are never dropped, and a branch's
     * bodies are swept first so the registers they read keep what defines them.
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

/** Every register an instruction reads. */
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

/**
 * A checked program to instructions.
 *
 * Only ever called on a program the checker accepted: lowering reports
 * nothing, because by here every mistake has already been reported once.
 */
export function lower(program: Program, checked: CheckResult): LoweredProgram {
    return new Lowerer().lower(program, checked);
}
