import {
    BAR_FIELDS,
    OPCODES,
    type BarField,
    type EmitInstruction,
    type Instruction,
    type LoweredProgram,
    type Register,
} from '../ir.js';
import type { Span } from '../ast.js';
import { DIAGNOSTIC_CODES, diagnostic, type Diagnostic } from '../diagnostics.js';
import { controlBounds, type InputDeclaration } from '../types.js';
import {
    MAIN_PANE,
    PlotIds,
    asLineStyle,
    asPlotKind,
    asShapeLocation,
    asShapeSize,
    asShapeStyle,
    type FillOutput,
    type FormulaOutput,
    type LevelOutput,
    type PlotOutput,
    type ShapeOutput,
    type ShapePoint,
    asColumnFormat,
    asColumnScale,
    type ColumnOutput,
} from '../output.js';
import { IMPLEMENTATIONS } from '../builtins/registry.js';
import { makeContext, type ColorSeries, type Context, type Value } from '../builtins/context.js';
import { reference } from '../builtins/series.js';
import { Budget, BudgetExceeded, type BudgetLimits, type BudgetStats } from './budget.js';
import {
    NA,
    add,
    constantSeries,
    createSeries,
    divide,
    equal,
    fromBars,
    fromBoolean,
    greater,
    greaterEqual,
    isNA,
    less,
    lessEqual,
    logicalAnd,
    logicalNot,
    logicalOr,
    modulo,
    multiply,
    negate,
    normalize,
    notEqual,
    subtract,
    toBoolean,
} from './values.js';

/** What a register may hold. Text is carried for plot titles and colours. */
/**
 * A colour per bar.
 *
 * A separate slot kind rather than a number series, because the IR carries
 * numbers and a colour is not one. Null inside it is a bar the formula could
 * not decide about, which keeps the plot's own colour.
 */
/**
 * Whether a slot holds colours.
 *
 * A written predicate rather than an `in` check: `Float64Array` is an object
 * with an index signature, so the narrowing an `in` would give is not the
 * one it looks like.
 */
function isColorSeries(slot: Slot): slot is ColorSeries {
    return (
        slot !== null &&
        typeof slot === 'object' &&
        !(slot instanceof Float64Array) &&
        Array.isArray((slot as ColorSeries).colors)
    );
}

type Slot = Value | string | ColorSeries | null;

export type ParameterValue = number | boolean | string;

/**
 * A program this one may call, already compiled and already authorised.
 *
 * Only the compiled form: the caller never receives the callee's source, and
 * nothing here would let it reconstruct one. Resolution and the permission
 * check both happen before a run starts, so by the time the interpreter sees
 * this map, every entry in it is something the caller may call.
 */
export interface ImportedProgram {
    readonly lowered: LoweredProgram;
    readonly inputs: readonly InputDeclaration[];
    /**
     * Các chương trình nó gọi, theo bí danh nó tự đặt.
     *
     * Bí danh chỉ có nghĩa trong công thức đã viết ra nó: `x` của người gọi và
     * `x` ở đây có thể là hai chương trình khác nhau. Thiếu thì mọi import bên
     * trong đọc ra khoảng trống, không mượn bảng của người gọi.
     */
    readonly imports?: ReadonlyMap<string, ImportedProgram>;
    /**
     * Chỉ báo ẩn: đối số bị giới hạn ở {@link sealedArgument}, và mỗi lần gọi đều được đếm.
     *
     * Ai dựng bảng này phải đặt cờ ở mọi tầng, kể cả khi nó nằm trong một bản mở.
     */
    readonly sealed?: boolean;
}

const NO_IMPORTS: ReadonlyMap<string, ImportedProgram> = new Map();

const PRICE_FIELDS = ['open', 'high', 'low', 'close', 'volume'] as const;

/**
 * Năm dãy giá mà mỗi lần chạy tự dựng, kèm tên của chúng.
 *
 * Chung cho cả module vì mỗi chương trình con chép lại nến: dãy nó nhận là của người gọi,
 * không trùng với dãy nào của chính nó. Không hàm dựng sẵn nào trả lại hay ghi vào dãy đầu
 * vào, nên có mặt ở đây nghĩa là đúng nguyên dãy giá.
 */
const PRICE_SERIES = new WeakMap<Float64Array, (typeof PRICE_FIELDS)[number]>();

/**
 * Đối số một chỉ báo ẩn nhận cho `input`, ở dạng ghi lại được; `null` khi không nhận.
 *
 * Dãy tuỳ ý là cách đọc trộm công thức: đưa một xung vào `sma` thì kết quả là chính các
 * trọng số của nó. `barIndex` và `time` là dãy đều nên cũng dò được, vì vậy không có ở đây.
 */
function sealedArgument(input: InputDeclaration, value: Value | string): number | string | null {
    if (input.type.kind === 'series') {
        return value instanceof Float64Array ? (PRICE_SERIES.get(value) ?? null) : null;
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) return null;

    switch (input.type.kind) {
        case 'bool':
            return value === 0 || value === 1 ? value : null;
        case 'int':
        case 'number': {
            const { min = -Infinity, max = Infinity } = controlBounds(input);
            const whole = input.type.kind === 'number' || Number.isInteger(value);
            return whole && value >= min && value <= max ? value : null;
        }
        default:
            return null;
    }
}

/**
 * Một lần gọi chỉ báo ẩn thành chuỗi để đếm: JSON các cặp `[tên input, giá trị]` xếp theo tên, đủ
 * mọi input đã khai, đúng sai là 1 và 0. `given` đè lên mặc định, nên gửi đúng mặc định hay để trống
 * đều là một bộ.
 *
 * Mặc định không phải một giá trị viết sẵn (`1 + 1`, `-1`), hay hai input trùng tên khác mặc định,
 * thì là `null`.
 */
export function fullArguments(
    inputs: readonly InputDeclaration[],
    given: ReadonlyMap<string, unknown>,
): string {
    const all = new Map<string, unknown>();
    for (const { name, defaultValue } of inputs)
        all.set(name, all.has(name) && all.get(name) !== defaultValue ? null : defaultValue);
    for (const [name, value] of given) all.set(name, value);
    return JSON.stringify(
        [...all.keys()].sort().map((name) => {
            const value = all.get(name);
            return [name, typeof value === 'boolean' ? Number(value) : value];
        }),
    );
}

/**
 * How deep a chain of imports may go.
 *
 * Cycles are caught at resolution, where there is a graph to look at. This is
 * the backstop for a chain that is long rather than circular, and for a
 * resolver with a bug in it — a worker that recurses until the stack ends
 * takes every other formula sharing it down too.
 */
const MAX_IMPORT_DEPTH = 8;

/**
 * Một bí danh dài nhất mấy đoạn.
 *
 * Trong mã nguồn nó chỉ là một định danh. Thử mọi tiền tố của một đường dẫn 30.000
 * đoạn thì một lệnh gọi mất nhiều giây, mà ngân sách chỉ xem đồng hồ giữa các lệnh.
 */
const MAX_ALIAS_SEGMENTS = 8;

export interface RunOptions {
    /** Only used to place a diagnostic; never echoed into one. */
    readonly source: string;
    readonly bars: Readonly<Partial<Record<BarField, readonly number[]>>>;
    readonly params: Readonly<Record<string, ParameterValue>>;
    readonly limits: BudgetLimits;
    readonly now: () => number;
    /** Alias to program, for every import this formula is allowed to call. */
    readonly imports?: ReadonlyMap<string, ImportedProgram>;
    /** Được gọi trước mỗi lời gọi vào một chỉ báo ẩn; xem `RunRequest.onSealedCall`. */
    readonly onSealedCall?: (program: ImportedProgram, args: string) => void;
    /** Values bound by a caller, which take precedence over this program's own. */
    readonly bound?: ReadonlyMap<string, Value | string>;
    /** Series the host computed elsewhere, by name, for `source` inputs to read. */
    readonly series?: Readonly<Record<string, readonly (number | null)[]>>;
    readonly depth?: number;
    /** The outermost call, in the root's own source; absent once a hidden program is on the way. */
    readonly callSpan?: Span | undefined;
    /**
     * The exchange's timezone, for the time group.
     *
     * The viewer's timezone is a presentation concern and never arrives here. A
     * worker's own clock is set to whatever the datacentre is set to, which is
     * never a market's opinion about when its session starts.
     */
    readonly timeZone?: string;
    /** Other instruments this formula may read, by symbol. */
    readonly foreign?: Readonly<Record<string, Readonly<Record<string, readonly number[]>>>>;
    /** Minutes per bar, when the host knows. */
    readonly intervalMinutes?: number;
}

export interface RunResult extends FormulaOutput {
    readonly diagnostics: readonly Diagnostic[];
    readonly stats: BudgetStats;
}

const EMPTY_OUTPUT: FormulaOutput = {
    plots: [],
    levels: [],
    fills: [],
    shapes: [],
    filter: null,
    buy: null,
    sell: null,
    columns: [],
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

function barCount(bars: RunOptions['bars']): number {
    return Math.max(0, ...BAR_FIELDS.map((field) => bars[field]?.length ?? 0));
}

/**
 * Mỗi lệnh vẽ là lệnh thứ mấy của loại nó trong mã nguồn, đếm cả hai nhánh của mọi `if`.
 *
 * Không đếm lúc chạy: nhánh bị bỏ qua sẽ dồn số của các đường sau, và kiểu người dùng đã lưu
 * theo tên "plot 2" nhảy sang đường khác.
 */
function emitPlaces(
    instructions: readonly Instruction[],
    places = new Map<EmitInstruction, number>(),
    counts = new Map<string, number>(),
): ReadonlyMap<EmitInstruction, number> {
    for (const instruction of instructions) {
        if (instruction.op === OPCODES.Branch) {
            emitPlaces(instruction.consequent, places, counts);
            emitPlaces(instruction.alternate, places, counts);
        } else if (instruction.op === OPCODES.Emit) {
            const place = (counts.get(instruction.form) ?? 0) + 1;
            counts.set(instruction.form, place);
            places.set(instruction, place);
        }
    }
    return places;
}

/**
 * Walk the instruction list.
 *
 * This is the whole execution model. There is no `eval`, no `new Function` and
 * no host object in scope: a formula does what these eleven opcodes do and
 * nothing else, and an instruction name the table does not know resolves to
 * absence rather than to whatever a prototype chain happens to hold. That
 * property is what protected execution rests on, so it is established here
 * rather than bolted on later.
 */
class Interpreter {
    readonly #registers: Slot[];
    readonly #context: Context;
    readonly #budget: Budget;
    readonly #length: number;
    readonly #params: Readonly<Record<string, ParameterValue>>;
    readonly #plots: PlotOutput[] = [];
    readonly #levels: LevelOutput[] = [];
    readonly #fills: FillOutput[] = [];
    readonly #shapes: ShapeOutput[] = [];
    readonly #columns: ColumnOutput[] = [];
    readonly #columnIds = new PlotIds();
    #filter: boolean[] | null = null;
    #buy: boolean[] | null = null;
    #sell: boolean[] | null = null;
    /** Plot ids handed out so far, so a repeated title still gets a unique one. */
    readonly #plotIds = new PlotIds();

    readonly #options: RunOptions;
    readonly #depth: number;
    /** Inputs declared as series, whose param names a series rather than carrying a value. */
    readonly #seriesInputs: ReadonlySet<string>;
    readonly #places: ReadonlyMap<EmitInstruction, number>;
    /** Where the instruction being run was written. */
    #span: Span | undefined = undefined;

    constructor(program: LoweredProgram, options: RunOptions, budget: Budget) {
        this.#places = emitPlaces(program.instructions);
        this.#length = barCount(options.bars);
        this.#budget = budget;
        this.#params = options.params;
        this.#options = options;
        this.#depth = options.depth ?? 0;
        this.#seriesInputs = new Set(
            program.inputs
                .filter((input) => input.type.kind === 'series')
                .map((input) => input.name),
        );
        this.#registers = Array.from<Slot>({ length: program.registerCount }).fill(null);

        const series = Object.fromEntries(
            BAR_FIELDS.map((field) => [field, fromBars([...(options.bars[field] ?? [])])]),
        ) as Record<BarField, Float64Array>;
        for (const field of PRICE_FIELDS) PRICE_SERIES.set(series[field], field);
        this.#context = makeContext(this.#length, series, budget, {
            ...(options.timeZone === undefined ? {} : { timeZone: options.timeZone }),
            ...(options.intervalMinutes === undefined
                ? {}
                : { intervalMinutes: options.intervalMinutes }),
            ...(options.foreign === undefined ? {} : { foreign: options.foreign }),
        });
    }

    run(instructions: readonly Instruction[]): FormulaOutput {
        this.#execute(instructions);
        return {
            plots: this.#plots,
            levels: this.#levels,
            fills: this.#fills,
            shapes: this.#shapes,
            filter: this.#filter,
            buy: this.#buy,
            sell: this.#sell,
            columns: this.#columns,
        };
    }

    #execute(instructions: readonly Instruction[]): void {
        // A plain run simply drains the walk below to completion, pausing for
        // nobody — which is also why every existing test of ordinary execution
        // exercises the exact path a debugger steps through.
        for (const step of this.#steps(instructions)) void step;
    }

    /**
     * The walk `#execute` always did, as a generator rather than a plain loop.
     *
     * {@link createDebugSession} pauses on each value this yields; nothing
     * else about how a formula runs is different for it having one. Branch
     * recursion is handled here, via `yield*`, rather than inside
     * `#instruction` — generator delegation is what lets a debugger pause
     * partway through a branch's body without a second, hand-rolled stack.
     */
    *#steps(instructions: readonly Instruction[]): Generator<Instruction, void, void> {
        for (const instruction of instructions) {
            this.#budget.step(1);
            this.#span = instruction.span;

            if (instruction.op === OPCODES.Branch) {
                const taken = toBoolean(
                    this.#scalar(instruction.test, 'a condition must be true or false, not series'),
                );
                yield* this.#steps(taken === true ? instruction.consequent : instruction.alternate);
                continue;
            }

            this.#instruction(instruction);
            yield instruction;
        }
    }

    /** {@link #steps}, reachable from outside the class for a debug session. */
    debugSteps(instructions: readonly Instruction[]): Generator<Instruction, void, void> {
        return this.#steps(instructions);
    }

    /** A register's value at one bar — a debugger's window into a run in progress. */
    readAt(register: Register, barIndex: number): number | null {
        const slot = this.#numeric(register);
        if (typeof slot === 'number') return isNA(slot) ? null : slot;
        if (slot instanceof Float64Array) {
            const value = slot[barIndex] ?? NA;
            return isNA(value) ? null : value;
        }
        return null;
    }

    /** A register's contents, or absence — never a neighbour's, never a global. */
    #read(register: Register | null): Slot {
        if (register === null) return null;
        if (!Number.isInteger(register) || register < 0 || register >= this.#registers.length) {
            return NA;
        }
        return this.#registers[register] ?? NA;
    }

    #numeric(register: Register | null): Value | null {
        const slot = this.#read(register);
        // A colour series is neither a number nor text; asked for a number, it
        // is absent rather than something that happens to coerce.
        if (typeof slot === 'string') return NA;
        if (isColorSeries(slot)) return NA;
        return slot;
    }

    /** A colour series, or nothing when the register holds something else. */
    #colors(register: Register | null): readonly (string | null)[] | null {
        const slot = register === null ? null : (this.#registers[register] ?? null);
        return isColorSeries(slot) ? slot.colors : null;
    }

    #text(register: Register | null): string | null {
        const slot = this.#read(register);
        return typeof slot === 'string' ? slot : null;
    }

    #scalar(register: Register | null, refusal?: string): number {
        const slot = this.#numeric(register);
        if (typeof slot === 'number') return slot;
        if (slot instanceof Float64Array) this.#refuseSeries(refusal);
        return NA;
    }

    /**
     * Stop on a series standing where one value is needed.
     *
     * The checker refuses it when it can see the type; a helper's parameter or an
     * import hides it until now. A place inside a library is not the caller's to see:
     * there, the caller's own call is named instead.
     */
    #refuseSeries(refusal = 'one value is needed here, not series'): never {
        const at = this.#depth === 0 ? this.#span : this.#options.callSpan;
        this.#budget.stop(DIAGNOSTIC_CODES.typeMismatch, at, refusal);
    }

    #instruction(instruction: Instruction): void {
        switch (instruction.op) {
            case OPCODES.Constant:
                this.#registers[instruction.dest] = instruction.value;
                return;

            case OPCODES.Text:
                this.#registers[instruction.dest] = instruction.value;
                return;

            case OPCODES.Bar:
                this.#registers[instruction.dest] = this.#context.bars[instruction.field];
                return;

            case OPCODES.Input:
                this.#registers[instruction.dest] = this.#input(
                    instruction.name,
                    instruction.fallback,
                );
                return;

            case OPCODES.Unary:
                this.#registers[instruction.dest] = this.#unary(
                    instruction.operator,
                    instruction.operand,
                );
                return;

            case OPCODES.Binary:
                this.#registers[instruction.dest] = this.#binary(
                    instruction.operator,
                    instruction.left,
                    instruction.right,
                );
                return;

            case OPCODES.Ref:
                this.#registers[instruction.dest] = reference(
                    this.#context,
                    this.#numeric(instruction.source),
                    this.#numeric(instruction.offset),
                );
                return;

            case OPCODES.Field: {
                const source = this.#numeric(instruction.source);
                const fields =
                    source !== null &&
                    typeof source === 'object' &&
                    !(source instanceof Float64Array)
                        ? source
                        : null;
                this.#registers[instruction.dest] =
                    fields !== null && Object.hasOwn(fields, instruction.field)
                        ? (fields[instruction.field] ?? NA)
                        : NA;
                return;
            }

            case OPCODES.Call: {
                // An impure call is one into an import — the lowering marks it so
                // precisely because its body is not ours to reason about.
                if (!instruction.pure) {
                    this.#registers[instruction.dest] = this.#callImport(
                        instruction.name,
                        instruction.args,
                        instruction.argNames ?? [],
                        instruction.span,
                    );
                    return;
                }

                // A Map lookup, so a name the table does not hold is simply unknown.
                // Reaching for a property of an object here is how `constructor` and
                // every other inherited name would become callable.
                const implementation = IMPLEMENTATIONS.get(instruction.name);
                if (implementation === undefined) {
                    this.#registers[instruction.dest] = NA;
                    return;
                }
                try {
                    this.#registers[instruction.dest] = implementation(
                        this.#context,
                        instruction.args.map((register) => this.#numeric(register)),
                        // The text arguments beside the numeric ones, for the builtins
                        // that take words rather than values.
                        instruction.args.map((register) => this.#text(register)),
                    );
                } catch (error) {
                    // `asScalar` does not know where the call was written.
                    if (
                        error instanceof BudgetExceeded &&
                        error.code === DIAGNOSTIC_CODES.typeMismatch
                    ) {
                        this.#refuseSeries();
                    }
                    throw error;
                }
                return;
            }

            case OPCODES.Emit:
                this.#emit(instruction);
                return;

            case OPCODES.Branch:
                // Intercepted in #steps before it ever reaches here: deciding which
                // side to take is what lets a debugger pause mid-branch, so that
                // decision is made where the pausing happens.
                return;
        }
    }

    /**
     * An input's value: what the host supplied, or what the formula defaulted to.
     *
     * The default is a register rather than a literal so `input src =
     * source(close)` works — a default can be a series as easily as a number.
     */
    #input(name: string, fallback: Register): Slot {
        // A value a caller bound wins over anything the host supplied: inside a
        // called program, the caller's argument *is* the input.
        const bound = this.#options.bound?.get(name);
        if (bound !== undefined) return bound;

        // Tham số có thể tên là `constructor`: chỉ đọc cái người gọi thật sự gửi.
        const supplied = Object.hasOwn(this.#params, name) ? this.#params[name] : undefined;
        if (supplied === undefined) return this.#read(fallback);
        if (typeof supplied === 'boolean') return fromBoolean(supplied);
        if (typeof supplied === 'number') return normalize(supplied);
        if (typeof supplied === 'string' && this.#seriesInputs.has(name)) {
            return this.#namedSeries(supplied);
        }
        return supplied;
    }

    /**
     * What a `source` input's param names: a bar field, or a series the host bound.
     *
     * An unknown name reads as missing rather than falling back to close — a
     * dependent whose upstream vanished must show that, not quietly plot price.
     */
    #namedSeries(key: string): Float64Array {
        if (BAR_FIELDS.includes(key as BarField)) {
            return this.#context.bars[key as BarField];
        }
        const hosted = Object.hasOwn(this.#options.series ?? {}, key)
            ? this.#options.series?.[key]
            : undefined;
        if (hosted === undefined) return new Float64Array(this.#length).fill(NA);
        const values = new Float64Array(this.#length).fill(NA);
        for (let index = 0; index < this.#length; index += 1) {
            const value = hosted[index];
            if (value !== null && value !== undefined) values[index] = normalize(value);
        }
        return values;
    }

    #unary(operator: string, operand: Register): Value {
        const value = this.#numeric(operand);
        const apply = operator === '-' ? negate : logicalNot;

        if (typeof value === 'number') return apply(value);
        if (value instanceof Float64Array) {
            const out = this.#context.allocate();
            for (let i = 0; i < this.#length; i += 1) out[i] = apply(value[i] ?? NA);
            return out;
        }
        return NA;
    }

    #binary(operator: string, left: Register, right: Register): Value {
        const apply = SCALAR_BINARY[operator];
        if (apply === undefined) return NA;

        const [text, other] = [this.#text(left), this.#text(right)];
        if (text !== null && other !== null) {
            if (operator === '==') return fromBoolean(text === other);
            if (operator === '!=') return fromBoolean(text !== other);
        }

        const a = this.#numeric(left);
        const b = this.#numeric(right);

        if (typeof a === 'number' && typeof b === 'number') return apply(a, b);

        const first = a instanceof Float64Array ? a : null;
        const second = b instanceof Float64Array ? b : null;
        if (first === null && second === null) return NA;

        const out = this.#context.allocate();
        for (let i = 0; i < this.#length; i += 1) {
            out[i] = apply(
                first === null ? (typeof a === 'number' ? a : NA) : (first[i] ?? NA),
                second === null ? (typeof b === 'number' ? b : NA) : (second[i] ?? NA),
            );
        }
        return out;
    }

    /** One plot's worth of output, charged against the output budget. */
    /** A register's series, with a scalar broadcast and absence as a full gap. */
    #asSeries(register: Register | null): Float64Array {
        const source = this.#numeric(register);
        if (source instanceof Float64Array) return source;
        if (typeof source === 'number') return constantSeries(this.#length, source);
        return createSeries(this.#length);
    }

    /** A dense array for the wire: `null` where there is no value, never `NaN`. */
    #dense(series: Float64Array): (number | null)[] {
        return Array.from(series, (value) => (isNA(value) ? null : value));
    }

    #emit(instruction: EmitInstruction): void {
        // Argument order is the signature's order, which the lowering already
        // canonicalised — so each form reads its own slots by name here and
        // nowhere else has to know what order they were written in.
        const at = (index: number): Register | null => instruction.args[index] ?? null;

        switch (instruction.form) {
            case 'plot': {
                const values = this.#asSeries(at(0));
                this.#budget.emit(values.length);

                const title = this.#titleOr(at(1), 'plot', instruction);
                const plotId = this.#plotIds.from(title);

                this.#plots.push({
                    plotId,
                    title,
                    kind: asPlotKind(this.#text(at(4))),
                    pane: this.#text(at(5)) ?? MAIN_PANE,
                    values: this.#dense(values),
                    colors: this.#colors(at(11)),
                    style: {
                        color: this.#text(at(2)),
                        width: orNull(this.#scalar(at(3))),
                        opacity: orNull(this.#scalar(at(6))),
                        lineStyle: asLineStyle(this.#text(at(7))),
                        baseline: orNull(this.#scalar(at(8))),
                        offset: orNull(this.#scalar(at(9))),
                        trackPrice: toBoolean(this.#scalar(at(10))) === true,
                    },
                });
                return;
            }

            case 'filter': {
                const condition = this.#asSeries(at(0));
                this.#budget.emit(condition.length);

                // Absent is not a match. A bar the formula could not decide about is
                // how a scan returns symbols nobody asked for.
                this.#filter = Array.from(
                    { length: condition.length },
                    (_value, index) => toBoolean(condition[index] ?? NA) === true,
                );
                return;
            }

            case 'buy':
            case 'sell': {
                const condition = this.#asSeries(at(0));
                this.#budget.emit(condition.length);

                // Absent is not a signal. A bar the formula could not decide about
                // is how a backtest takes trades nobody asked for.
                const signals = Array.from(
                    { length: condition.length },
                    (_value, index) => toBoolean(condition[index] ?? NA) === true,
                );

                if (instruction.form === 'buy') this.#buy = signals;
                else this.#sell = signals;
                return;
            }

            case 'column': {
                const name = this.#text(at(0)) ?? 'column';
                const values = this.#asSeries(at(1));
                this.#budget.emit(values.length);

                const columnId = this.#columnIds.from(name);

                this.#columns.push({
                    columnId,
                    name,
                    format: asColumnFormat(this.#text(at(2))),
                    decimals: orNull(this.#scalar(at(3))),
                    colorScale: asColumnScale(this.#text(at(4))),
                    align: this.#text(at(5)) === 'left' ? 'left' : 'right',
                    values: this.#dense(values),
                });
                return;
            }

            case 'hline': {
                const level = this.#scalar(at(0));
                // A level nobody can place is not drawn. A line at "no value" would
                // land at the bottom of the scale and read as a real level.
                if (isNA(level)) return;
                this.#budget.emit(1);

                this.#levels.push({
                    level,
                    title: this.#titleOr(at(1), 'level', instruction),
                    pane: this.#text(at(4)) ?? MAIN_PANE,
                    style: {
                        color: this.#text(at(2)),
                        width: orNull(this.#scalar(at(5))),
                        opacity: null,
                        lineStyle: asLineStyle(this.#text(at(3))),
                        baseline: null,
                        offset: null,
                        trackPrice: false,
                    },
                });
                return;
            }

            case 'fill': {
                const lower = this.#asSeries(at(0));
                const upper = this.#asSeries(at(1));
                this.#budget.emit(lower.length + upper.length);
                const offset = orNull(this.#scalar(at(6)));

                this.#fills.push({
                    title: this.#titleOr(at(5), 'fill', instruction),
                    pane: this.#text(at(4)) ?? MAIN_PANE,
                    lower: this.#dense(lower),
                    upper: this.#dense(upper),
                    color: this.#text(at(2)),
                    opacity: orNull(this.#scalar(at(3))),
                    ...(offset === null || offset === 0 ? {} : { offset: Math.trunc(offset) }),
                });
                return;
            }

            case 'plotShape': {
                const condition = this.#asSeries(at(0));
                const price = at(6) === null ? null : this.#asSeries(at(6));

                // Sparse: only the bars where the condition held. A signal that fires
                // twenty times in five years must not ship 1,250 nulls.
                const points: ShapePoint[] = [];
                for (let i = 0; i < condition.length; i += 1) {
                    const fired = toBoolean(condition[i] ?? NA);
                    if (fired !== true) continue;
                    const atPrice = price === null ? NA : (price[i] ?? NA);
                    points.push({
                        index: i,
                        price: isNA(atPrice) ? null : atPrice,
                        text: this.#text(at(8)),
                    });
                }
                this.#budget.emit(points.length);

                this.#shapes.push({
                    title: this.#titleOr(at(5), 'shape', instruction),
                    shape: asShapeStyle(this.#text(at(1))),
                    location: asShapeLocation(this.#text(at(2))),
                    size: asShapeSize(this.#text(at(4))),
                    color: this.#text(at(3)),
                    pane: this.#text(at(7)) ?? MAIN_PANE,
                    points,
                });
                return;
            }
        }
    }

    /**
     * Run an imported program and take one of its plots.
     *
     * `team.rsi(close, 14)` binds `close` and `14` to the callee's declared
     * inputs in order, runs it, and yields its first plot.
     * `team.rsi.signal(close, 14)` yields the plot whose id is `signal`.
     *
     * The callee runs on its own defaults for anything the caller did not bind —
     * never on the caller's parameters. A formula's parameters belong to that
     * formula; leaking them across a boundary the caller cannot see inside would
     * mean a call whose behaviour depends on settings neither party chose.
     *
     * The budget is the caller's. A chain of imports cannot multiply the limit,
     * because there is one meter and it is passed down. A hidden program is the
     * exception: see {@link Budget.forSealed}.
     */
    #callImport(
        path: string,
        args: readonly (Register | null)[],
        argNames: readonly (string | null)[],
        span: Span | undefined,
    ): Value {
        if (this.#depth >= MAX_IMPORT_DEPTH) return NA;

        const imports = this.#options.imports;
        if (imports === undefined) return NA;

        // Longest alias first, so `team.rsi.signal` prefers the import named
        // `team.rsi` over one named `team`.
        const segments = path.split('.');
        for (let take = Math.min(segments.length, MAX_ALIAS_SEGMENTS); take > 0; take -= 1) {
            const alias = segments.slice(0, take).join('.');
            const program = imports.get(alias);
            if (program === undefined) continue;

            const member = segments.slice(take).join('.');
            return this.#runImport(program, member, args, argNames, span);
        }

        return NA;
    }

    #runImport(
        program: ImportedProgram,
        member: string,
        args: readonly (Register | null)[],
        argNames: readonly (string | null)[],
        span: Span | undefined,
    ): Value {
        // Dựng chương trình con chép nến và tạo đủ thanh ghi: tính trước khi làm, kể cả
        // khi nó không vẽ gì.
        const sealed = program.sealed === true;
        const budget = sealed ? this.#budget.forSealed() : this.#budget;
        budget.step(this.#length + program.lowered.registerCount);

        const declared = new Set(program.inputs.map((input) => input.name));
        const named = new Set(argNames);
        const bound = new Map<string, Value | string>();

        // Named arguments bind to the input of that name; the unnamed fill the
        // remaining inputs in the order the callee declared them. An argument
        // naming an input the callee does not have binds nothing — silently,
        // because reporting it would tell the caller what the callee declares
        // beyond what they are already shown.
        const positional = program.inputs
            .map((input) => input.name)
            .filter((name) => !named.has(name));
        let next = 0;

        args.forEach((register, index) => {
            if (register === null) return;
            const value = this.#text(register) ?? this.#numeric(register);
            if (value === null) return;

            const given = argNames[index] ?? null;
            if (given !== null) {
                if (declared.has(given)) bound.set(given, value);
                return;
            }

            const name = positional[next];
            next += 1;
            if (name !== undefined) bound.set(name, value);
        });

        if (sealed) this.#sealedCall(program, bound, span);
        const outermost = this.#depth === 0 ? span : this.#options.callSpan;

        const nested = new Interpreter(
            program.lowered,
            {
                ...this.#options,
                // The callee's own parameters are empty: the caller's belong to the
                // caller, and the callee falls back to what it declared.
                params: {},
                imports: program.imports ?? NO_IMPORTS,
                bound,
                depth: this.#depth + 1,
                callSpan: sealed ? undefined : outermost,
            },
            budget,
        );

        const output = nested.run(program.lowered.instructions);
        const plot =
            member === ''
                ? output.plots[0]
                : output.plots.find((candidate) => candidate.plotId === member);
        // Chỉ báo ẩn thì vẫn trả một dãy trống, cùng giá với một đường toàn khoảng trống: nó có
        // vẽ đường đó hay không là chuyện bên trong nó.
        if (plot === undefined && !sealed) return NA;

        // Qua ngân sách như mọi dãy khác: người gọi giữ dãy này tới hết lần chạy.
        const series = this.#context.allocate();
        for (let i = 0; i < this.#length; i += 1) {
            series[i] = plot?.values[i] ?? NA;
        }
        return series;
    }

    /** Đếm, kiểm đối số rồi báo cho nơi chạy; không đạt thì dừng cả lần chạy. */
    #sealedCall(
        program: ImportedProgram,
        bound: ReadonlyMap<string, Value | string>,
        span: Span | undefined,
    ): void {
        // Trong một chương trình thư viện, vị trí là của mã người khác: không nêu ra.
        const at = this.#depth === 0 ? span : undefined;
        this.#budget.sealedCall(at);

        // Kiểm cái đã buộc, không phải cái đã viết: đó mới là thứ chương trình ẩn đọc. Hai input
        // ở hai nhánh có thể trùng tên, nên giá trị phải hợp với mọi khai báo của tên đó.
        const accepted = new Map<string, number | string>();
        for (const input of program.inputs) {
            const value = bound.get(input.name);
            if (value === undefined) continue;
            const argument = sealedArgument(input, value);
            if (argument === null) this.#budget.stop(DIAGNOSTIC_CODES.protectedArgument, at);
            accepted.set(input.name, argument);
        }

        this.#options.onSealedCall?.(program, fullArguments(program.inputs, accepted));
    }

    /** A title the author gave, or a numbered one so nothing is nameless. */
    #titleOr(register: Register | null, kind: string, instruction: EmitInstruction): string {
        const given = this.#text(register);
        if (given !== null && given !== '') return given;
        return `${kind} ${this.#places.get(instruction) ?? 1}`;
    }
}

function orNull(value: number): number | null {
    return isNA(value) ? null : value;
}

/** What an aborted run returns: nothing drawn, rather than something partial. */
function emptyOutput(): FormulaOutput {
    return EMPTY_OUTPUT;
}

/** One source statement's instructions, grouped by the span lowering gave them. */
interface InstructionGroup {
    readonly span: Span | null;
    readonly dests: readonly Register[];
}

/**
 * Collapse an instruction-by-instruction walk into one entry per source
 * statement, so a debugger pauses once per line instead of once per
 * register.
 *
 * Consecutive instructions sharing the same span are always exactly one
 * statement's output: lowering emits a statement's instructions before
 * moving to the next, even when a value is not materialised until some
 * later statement first needs it — at which point it is that later
 * statement's span the deferred instruction carries, grouped there instead.
 */
function* groupSteps(
    steps: Generator<Instruction, void, void>,
): Generator<InstructionGroup, void, void> {
    let dests: Register[] = [];
    let bucketSpan: Span | null = null;
    let open = false;

    const sameSpan = (span: Span | null): boolean =>
        open &&
        bucketSpan !== null &&
        span !== null &&
        span.start === bucketSpan.start &&
        span.end === bucketSpan.end;

    for (const instruction of steps) {
        const span = instruction.span ?? null;
        if (open && !sameSpan(span)) {
            yield { span: bucketSpan, dests };
            dests = [];
        }
        if ('dest' in instruction) dests.push(instruction.dest);
        bucketSpan = span;
        open = true;
    }
    if (open) yield { span: bucketSpan, dests };
}

/** One statement's worth of a step, for a reader following along. */
export interface DebugStepInfo {
    /** Where this statement sits in the source, or null for one with none. */
    readonly span: Span | null;
    /** Declared variables this step just computed. */
    readonly names: readonly string[];
}

/**
 * Step through one's own compiled formula, one source statement at a time.
 *
 * Built on {@link Interpreter}'s own instruction walk — the one `execute()`
 * runs — paused between the groups {@link groupSteps} collapses it into,
 * rather than a second interpretation that happens to agree on simple
 * cases. The values a step shows are read mid-run from the real registers a
 * real execution writes.
 *
 * Reachable only for a formula this caller compiled itself: the constructor
 * takes the `LoweredProgram` compiling one's own source produces, and an
 * import arrives as an opaque, already-run `ImportedProgram` with no such
 * program of its own to hand in. "Own non-protected code" is what this
 * class can be given, not a flag it checks.
 */
export class DebugSession {
    readonly #interpreter: Interpreter;
    readonly #program: LoweredProgram;
    readonly #groups: Generator<InstructionGroup, void, void>;
    #done = false;

    constructor(program: LoweredProgram, options: RunOptions) {
        this.#program = program;
        const budget = new Budget(options.limits, options.now);
        this.#interpreter = new Interpreter(program, options, budget);
        this.#groups = groupSteps(this.#interpreter.debugSteps(program.instructions));
    }

    /** Whether every statement has already run. */
    get finished(): boolean {
        return this.#done;
    }

    /** Run the next statement's instructions. `null` once the program has ended. */
    step(): DebugStepInfo | null {
        if (this.#done) return null;

        let result: IteratorResult<InstructionGroup, void>;
        try {
            result = this.#groups.next();
        } catch (error) {
            this.#done = true;
            if (error instanceof BudgetExceeded) return null;
            throw error;
        }

        if (result.done || result.value === undefined) {
            this.#done = true;
            return null;
        }

        const written = new Set(result.value.dests);
        const names = this.#program.debugNames
            .filter((entry) => written.has(entry.register))
            .map((entry) => entry.name);

        return { span: result.value.span, names };
    }

    /** Run every remaining statement without pausing again. */
    finish(): void {
        while (this.step() !== null) {
            // Draining to completion.
        }
    }

    /**
     * A declared variable's value at one bar, read off whatever has run so
     * far — `null` before its step runs, and for a name the formula never
     * declared a register for.
     */
    valueOf(name: string, barIndex: number): number | null {
        const entry = this.#program.debugNames.find((candidate) => candidate.name === name);
        if (entry === undefined) return null;
        return this.#interpreter.readAt(entry.register, barIndex);
    }
}

/** Start a debug session for a program this caller compiled from its own source. */
export function createDebugSession(program: LoweredProgram, options: RunOptions): DebugSession {
    return new DebugSession(program, options);
}

/**
 * Run a lowered program.
 *
 * Never throws. A formula that exceeds its budget comes back with a diagnostic
 * and no plots at all — a half-drawn indicator is worse than none, because
 * nothing on the chart says where it stopped.
 */
export function execute(program: LoweredProgram, options: RunOptions): RunResult {
    const budget = new Budget(options.limits, options.now);

    try {
        const output = new Interpreter(program, options, budget).run(program.instructions);
        return { ...output, diagnostics: [], stats: budget.stats() };
    } catch (error) {
        if (error instanceof BudgetExceeded) {
            return {
                ...emptyOutput(),
                diagnostics: [
                    diagnostic(
                        error.code,
                        options.source,
                        error.span.start,
                        error.span.end,
                        error.detail,
                    ),
                ],
                stats: budget.stats(),
            };
        }
        throw error;
    }
}
