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

/** Không dùng `in` để thu hẹp kiểu: `Float64Array` cũng là đối tượng có chỉ mục. */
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

/** Chỉ có bản đã biên dịch. Quyền gọi đã được kiểm trước khi chạy. */
export interface ImportedProgram {
    readonly lowered: LoweredProgram;
    readonly inputs: readonly InputDeclaration[];
    /**
     * Các chương trình nó gọi, theo bí danh nó tự đặt. Bí danh chỉ có nghĩa trong công thức đã viết
     * ra nó; thiếu thì mọi import bên trong đọc ra khoảng trống, không mượn bảng của người gọi.
     */
    readonly imports?: ReadonlyMap<string, ImportedProgram>;
    /**
     * Chỉ báo ẩn: đối số bị giới hạn ở {@link sealedArgument}, và mỗi lần gọi đều được đếm. Ai dựng
     * bảng này phải đặt cờ ở mọi tầng, kể cả khi nó nằm trong một bản mở.
     */
    readonly sealed?: boolean;
}

const NO_IMPORTS: ReadonlyMap<string, ImportedProgram> = new Map();

const PRICE_FIELDS = ['open', 'high', 'low', 'close', 'volume'] as const;

/**
 * Năm dãy giá mà mỗi lần chạy tự dựng, kèm tên của chúng. Chung cho cả module vì dãy một chương
 * trình con nhận là của người gọi. Không hàm dựng sẵn nào trả lại hay ghi vào dãy đầu vào, nên có
 * mặt ở đây nghĩa là đúng nguyên dãy giá.
 */
const PRICE_SERIES = new WeakMap<Float64Array, (typeof PRICE_FIELDS)[number]>();

/**
 * `null` khi không nhận. Dãy tuỳ ý là cách đọc trộm công thức: đưa một xung vào `sma` thì kết quả
 * là chính các trọng số của nó. `barIndex` và `time` cũng dò được nên không có trong
 * `PRICE_FIELDS`.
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
 * JSON các cặp `[tên input, giá trị]` xếp theo tên, đủ mọi input đã khai, đúng sai là 1 và 0.
 * `given` đè lên mặc định.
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

/** Vòng lặp import đã bị chặn lúc nối; trần này cho chuỗi dài. */
const MAX_IMPORT_DEPTH = 8;

/**
 * Số đoạn tối đa của một bí danh. Không có trần thì thử mọi tiền tố của một đường dẫn 30.000 đoạn
 * mất nhiều giây, mà ngân sách chỉ xem đồng hồ giữa các lệnh.
 */
const MAX_ALIAS_SEGMENTS = 8;

export interface RunOptions {
    /** Chỉ để tính vị trí của chẩn đoán. */
    readonly source: string;
    readonly bars: Readonly<Partial<Record<BarField, readonly number[]>>>;
    readonly params: Readonly<Record<string, ParameterValue>>;
    readonly limits: BudgetLimits;
    readonly now: () => number;
    /** Theo bí danh. */
    readonly imports?: ReadonlyMap<string, ImportedProgram>;
    /** Xem `RunRequest.onSealedCall`. */
    readonly onSealedCall?: (program: ImportedProgram, args: string) => void;
    /** Giá trị người gọi đã gắn, ưu tiên hơn giá trị của chính chương trình này. */
    readonly bound?: ReadonlyMap<string, Value | string>;
    /** Dãy do nơi chạy tính, theo tên, cho input `source`. */
    readonly series?: Readonly<Record<string, readonly (number | null)[]>>;
    readonly depth?: number;
    /** Lời gọi ngoài cùng trong mã của công thức gốc; không có khi đã đi qua một chỉ báo ẩn. */
    readonly callSpan?: Span | undefined;
    /** Múi giờ của sàn, không phải của người xem hay của máy chủ. */
    readonly timeZone?: string;
    readonly foreign?: Readonly<Record<string, Readonly<Record<string, readonly number[]>>>>;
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
 * Mỗi lệnh vẽ là lệnh thứ mấy của loại nó trong mã nguồn, đếm cả hai nhánh của mọi `if`. Đếm lúc
 * chạy thì nhánh bị bỏ qua sẽ dồn số của các đường sau.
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
    readonly #plotIds = new PlotIds();

    readonly #options: RunOptions;
    readonly #depth: number;
    /** Input kiểu dãy: tham số của nó là tên một dãy chứ không phải giá trị. */
    readonly #seriesInputs: ReadonlySet<string>;
    readonly #places: ReadonlyMap<EmitInstruction, number>;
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
        for (const step of this.#steps(instructions)) void step;
    }

    /** Dạng generator để {@link createDebugSession} dừng được giữa các lệnh, kể cả giữa một nhánh. */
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

    debugSteps(instructions: readonly Instruction[]): Generator<Instruction, void, void> {
        return this.#steps(instructions);
    }

    readAt(register: Register, barIndex: number): number | null {
        const slot = this.#numeric(register);
        if (typeof slot === 'number') return isNA(slot) ? null : slot;
        if (slot instanceof Float64Array) {
            const value = slot[barIndex] ?? NA;
            return isNA(value) ? null : value;
        }
        return null;
    }

    /** Thanh ghi không hợp lệ đọc ra khoảng trống. */
    #read(register: Register | null): Slot {
        if (register === null) return null;
        if (!Number.isInteger(register) || register < 0 || register >= this.#registers.length) {
            return NA;
        }
        return this.#registers[register] ?? NA;
    }

    #numeric(register: Register | null): Value | null {
        const slot = this.#read(register);
        if (typeof slot === 'string') return NA;
        if (isColorSeries(slot)) return NA;
        return slot;
    }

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
     * Dừng khi có một dãy ở chỗ cần một giá trị; bộ kiểm tra không thấy khi nó đi qua tham số hàm
     * hay import. Lỗi trong một import thì chỉ nêu vị trí lời gọi của người gọi.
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
                // Không thuần là lời gọi vào một import.
                if (!instruction.pure) {
                    this.#registers[instruction.dest] = this.#callImport(
                        instruction.name,
                        instruction.args,
                        instruction.argNames ?? [],
                        instruction.span,
                    );
                    return;
                }

                // Tra bằng `Map` để tên kế thừa như `constructor` không gọi được.
                const implementation = IMPLEMENTATIONS.get(instruction.name);
                if (implementation === undefined) {
                    this.#registers[instruction.dest] = NA;
                    return;
                }
                try {
                    this.#registers[instruction.dest] = implementation(
                        this.#context,
                        instruction.args.map((register) => this.#numeric(register)),
                        instruction.args.map((register) => this.#text(register)),
                    );
                } catch (error) {
                    // `asScalar` không biết lời gọi được viết ở đâu.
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
                // `#steps` đã xử lý.
                return;
        }
    }

    #input(name: string, fallback: Register): Slot {
        // Trong một chương trình được gọi, đối số của người gọi chính là input.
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

    /** Tên dãy giá, hoặc dãy do nơi chạy cung cấp. Tên lạ đọc ra khoảng trống, không lùi về `close`. */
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

    /** Một số thì lặp lại ở mọi nến; không có giá trị thì là khoảng trống. */
    #asSeries(register: Register | null): Float64Array {
        const source = this.#numeric(register);
        if (source instanceof Float64Array) return source;
        if (typeof source === 'number') return constantSeries(this.#length, source);
        return createSeries(this.#length);
    }

    #dense(series: Float64Array): (number | null)[] {
        return Array.from(series, (value) => (isNA(value) ? null : value));
    }

    #emit(instruction: EmitInstruction): void {
        // `lower` đã xếp đối số theo thứ tự chữ ký.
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

                // Khoảng trống không tính là thoả.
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
     * `team.rsi(close, 14)` gắn đối số vào input theo thứ tự khai báo và lấy đường vẽ đầu tiên;
     * `team.rsi.signal(close, 14)` lấy đường có id `signal`. Input không được gắn thì dùng mặc định
     * của nó, không dùng tham số của người gọi.
     *
     * Ngân sách chung với người gọi, trừ chỉ báo ẩn: xem {@link Budget.forSealed}.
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

        // Bí danh dài nhất trước: `team.rsi.signal` ưu tiên import tên `team.rsi` hơn `team`.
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
        // Dựng chương trình con chép nến và tạo đủ thanh ghi: tính trước khi làm.
        const sealed = program.sealed === true;
        const budget = sealed ? this.#budget.forSealed() : this.#budget;
        budget.step(this.#length + program.lowered.registerCount);

        const declared = new Set(program.inputs.map((input) => input.name));
        const named = new Set(argNames);
        const bound = new Map<string, Value | string>();

        // Đối số có tên gắn theo tên, còn lại gắn lần lượt vào các input chưa có. Tên không có thì
        // bỏ qua không báo, để không lộ những gì chương trình kia khai báo.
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
        // Chỉ báo ẩn thì vẫn trả một dãy trống: nó có vẽ đường đó hay không là chuyện bên trong nó.
        if (plot === undefined && !sealed) return NA;

        // Người gọi giữ dãy này tới hết lần chạy nên phải tính vào ngân sách.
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

        // Kiểm giá trị đã gắn vì đó là thứ chương trình ẩn đọc. Hai input ở hai nhánh có thể trùng
        // tên, nên giá trị phải hợp với mọi khai báo của tên đó.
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

    #titleOr(register: Register | null, kind: string, instruction: EmitInstruction): string {
        const given = this.#text(register);
        if (given !== null && given !== '') return given;
        return `${kind} ${this.#places.get(instruction) ?? 1}`;
    }
}

function orNull(value: number): number | null {
    return isNA(value) ? null : value;
}

function emptyOutput(): FormulaOutput {
    return EMPTY_OUTPUT;
}

/** Các lệnh liền nhau có cùng `span`. */
interface InstructionGroup {
    readonly span: Span | null;
    readonly dests: readonly Register[];
}

/**
 * Gộp các lệnh liền nhau của một câu lệnh, để trình gỡ lỗi dừng mỗi dòng một lần. Hằng số tới lúc
 * cần mới có lệnh thì mang `span` của câu lệnh cần nó.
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

export interface DebugStepInfo {
    /** `null` khi lệnh không có vị trí. */
    readonly span: Span | null;
    /** Các biến vừa được tính ở bước này. */
    readonly names: readonly string[];
}

/** Chạy từng câu lệnh trên cùng {@link Interpreter} mà `execute()` dùng. */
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

    get finished(): boolean {
        return this.#done;
    }

    /** `null` khi đã chạy hết. */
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

    finish(): void {
        while (this.step() !== null) {}
    }

    /** `null` khi bước của nó chưa chạy, hoặc tên không có thanh ghi. */
    valueOf(name: string, barIndex: number): number | null {
        const entry = this.#program.debugNames.find((candidate) => candidate.name === name);
        if (entry === undefined) return null;
        return this.#interpreter.readAt(entry.register, barIndex);
    }
}

export function createDebugSession(program: LoweredProgram, options: RunOptions): DebugSession {
    return new DebugSession(program, options);
}

/** Vượt ngân sách thì trả kết quả rỗng kèm chẩn đoán, không trả kết quả dở dang. */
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
