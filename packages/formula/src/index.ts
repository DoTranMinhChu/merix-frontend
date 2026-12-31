import { FUNCTIONS, type FunctionSignature } from './builtins/registry.js';
import { parse } from './parser.js';
import { check, type FunctionDeclaration } from './checker.js';
import { lower } from './lower.js';
import {
    compareDiagnostics,
    diagnostic,
    DIAGNOSTIC_CODES,
    type Diagnostic,
} from './diagnostics.js';
import { DEFAULT_LIMITS, type BudgetLimits, type BudgetStats } from './runtime/budget.js';
import {
    createDebugSession,
    execute,
    type DebugSession,
    type ImportedProgram,
    type ParameterValue,
    type RunOptions,
} from './runtime/interpreter.js';
import { OPCODES, type BarField, type Instruction, type LoweredProgram } from './ir.js';
import type { FormulaOutput } from './output.js';
import type { ImportDeclaration, IndicatorDeclaration, InputDeclaration } from './types.js';

export { DIAGNOSTIC_CODES, compareDiagnostics } from './diagnostics.js';
export { hasRunningTotal, isCausal } from './causal.js';
export { DEFAULT_LIMITS, MAX_SEALED_CALLS } from './runtime/budget.js';
export { typeName } from './types.js';
export { KEYWORDS, tokenize, TokenKind } from './lexer.js';
export { MAX_REGISTERS } from './lower.js';
export { COMPILER_VERSION, decodeProgram, encodeProgram } from './wire.js';
export type { Token } from './lexer.js';
export type { Diagnostic, DiagnosticCode, Severity } from './diagnostics.js';
export type { BudgetLimits, BudgetStats } from './runtime/budget.js';
export type { ImportDeclaration, IndicatorDeclaration, InputDeclaration, Type } from './types.js';
export { MAX_INPUT_TITLE, controlBounds, type ControlBounds } from './types.js';
export type { BarField, EmitForm, LoweredProgram } from './ir.js';
export { fullArguments } from './runtime/interpreter.js';
export type { ImportedProgram, ParameterValue } from './runtime/interpreter.js';
export type { DebugSession, DebugStepInfo } from './runtime/interpreter.js';
export type { Span } from './ast.js';
export { positionAt } from './diagnostics.js';

export const REFERENCE: readonly FunctionSignature[] = [...FUNCTIONS.values()].filter(
    (signature) => signature.inputConstructor !== true,
);

export type { FunctionSignature, ParameterSignature } from './builtins/registry.js';

export {
    LINE_STYLES,
    MAIN_PANE,
    PLOT_KINDS,
    SHAPE_LOCATIONS,
    SHAPE_SIZES,
    SHAPE_STYLES,
} from './output.js';
export type {
    FillOutput,
    ColumnFormat,
    ColumnOutput,
    ColumnScale,
    FormulaOutput,
    LevelOutput,
    OutputLineStyle,
    PlotKind,
    PlotOutput,
    PlotStyle,
    ShapeLocation,
    ShapeOutput,
    ShapePoint,
    ShapeSize,
    ShapeStyle,
} from './output.js';

export interface CompiledProgram {
    readonly lowered: LoweredProgram;
    readonly inputs: readonly InputDeclaration[];
    readonly imports: readonly ImportDeclaration[];
    readonly source: string;
}

export interface CompileResult {
    /** `null` khi công thức có lỗi. */
    readonly program: CompiledProgram | null;
    readonly diagnostics: readonly Diagnostic[];
    readonly inputs: readonly InputDeclaration[];
    readonly imports: readonly ImportDeclaration[];
    /** Có cả khi thân công thức không biên dịch được. */
    readonly declaration: IndicatorDeclaration | null;
    readonly functions: readonly FunctionDeclaration[];
}

/** Tên bắt đầu bằng ký tự này là dãy do nơi chạy cung cấp, không trùng được với tên dãy giá. */
export const HOST_SERIES_PREFIX = '@';

export interface RunRequest {
    readonly bars: Readonly<Partial<Record<BarField, readonly number[]>>>;
    /**
     * Dãy do lớp khác tính, khoá bắt đầu bằng `HOST_SERIES_PREFIX`; một input `source` có giá trị
     * là tên ấy thì đọc nó.
     */
    readonly series?: Readonly<Record<string, readonly (number | null)[]>>;
    readonly params?: Readonly<Record<string, ParameterValue>>;
    /** Đè lên mặc định. */
    readonly budget?: Partial<BudgetLimits>;
    /** Múi giờ của sàn, không phải của người xem. */
    readonly timeZone?: string;
    /** Mã khác mà công thức được đọc, theo tên mã. Thiếu mã nào thì công thức đọc ra khoảng trống. */
    readonly foreign?: Readonly<Record<string, Readonly<Record<string, readonly number[]>>>>;
    readonly intervalMinutes?: number;
    readonly now?: () => number;
    /** Theo bí danh. Quyền đã được kiểm trước khi chạy. */
    readonly imports?: ReadonlyMap<string, ImportedProgram>;
    /**
     * Gọi ngay trước mỗi lượt chạy một chỉ báo ẩn, ở mọi độ sâu. `args` là {@link fullArguments}:
     * cùng một bộ đối số luôn ra cùng một chuỗi.
     */
    readonly onSealedCall?: (program: ImportedProgram, args: string) => void;
}

export interface RunOutcome extends FormulaOutput {
    readonly diagnostics: readonly Diagnostic[];
    readonly stats: BudgetStats;
    readonly elapsedMs: number;
}

/**
 * Đọc lệnh đã biên dịch chứ không đọc chữ: ngoặc hay chú thích quanh tên không giấu được lời gọi,
 * và thân hàm đã được thay vào chỗ gọi. Lời gọi vào import mang tên `bí_danh.foreign` nên không
 * lẫn.
 */
export function usesForeign(program: LoweredProgram): boolean {
    return someInstruction(
        program.instructions,
        (item) => item.op === OPCODES.Call && item.name === 'foreign',
    );
}

/** Tìm trong mọi nhánh, kể cả nhánh không chạy với tham số hiện tại. */
function someInstruction(
    instructions: readonly Instruction[],
    test: (item: Instruction) => boolean,
): boolean {
    return instructions.some((item) =>
        item.op === OPCODES.Branch
            ? someInstruction(item.consequent, test) || someInstruction(item.alternate, test)
            : test(item),
    );
}

export type Signal = 'FILTER' | 'COLUMN' | 'BUY' | 'SELL';

const SIGNALS: readonly Signal[] = ['FILTER', 'COLUMN', 'BUY', 'SELL'];

/**
 * Theo thứ tự trên, mỗi thứ một lần. Chỉ tính lời gọi của chính công thức, không tính trong import.
 * Lời gọi trong khối `if` vẫn tính, nên một lần chạy có thể trả `null` cho thứ có tên ở đây.
 */
export function signalsOf(program: LoweredProgram): readonly Signal[] {
    return SIGNALS.filter((signal) =>
        someInstruction(
            program.instructions,
            (item) => item.op === OPCODES.Emit && item.form === signal.toLowerCase(),
        ),
    );
}

/** Không ném lỗi; mọi lỗi tìm được đều nằm trong `diagnostics`. */
export function compile(source: string): CompileResult {
    const parsed = parse(source);
    const checked = check(parsed, source);
    const diagnostics = [...checked.diagnostics].sort(compareDiagnostics);
    const failed = diagnostics.some((item) => item.severity === 'error');

    const lowered = failed ? null : lower(parsed, checked);

    // Độ sâu thật của các hàm lồng nhau chỉ lộ ra ở `lower`, khi thân hàm được thay vào chỗ gọi.
    if (lowered?.tooDeep !== undefined) {
        const { start, end } = lowered.tooDeep;
        const tooDeep = diagnostic(DIAGNOSTIC_CODES.nestingTooDeep, source, start, end);
        const all = [...diagnostics, tooDeep].sort(compareDiagnostics);
        return {
            program: null,
            diagnostics: all,
            inputs: checked.inputs,
            imports: checked.imports,
            declaration: checked.declaration,
            functions: checked.functions,
        };
    }

    return {
        program:
            lowered === null
                ? null
                : {
                      lowered,
                      inputs: checked.inputs,
                      imports: checked.imports,
                      source,
                  },
        diagnostics,
        inputs: checked.inputs,
        imports: checked.imports,
        declaration: checked.declaration,
        functions: checked.functions,
    };
}

function optionsFrom(
    program: CompiledProgram,
    request: RunRequest,
    params: RunOptions['params'],
): RunOptions {
    return {
        source: program.source,
        bars: request.bars,
        params,
        limits: { ...DEFAULT_LIMITS, ...request.budget },
        now: request.now ?? Date.now,
        ...(request.timeZone === undefined ? {} : { timeZone: request.timeZone }),
        ...(request.intervalMinutes === undefined
            ? {}
            : { intervalMinutes: request.intervalMinutes }),
        ...(request.imports === undefined ? {} : { imports: request.imports }),
        ...(request.foreign === undefined ? {} : { foreign: request.foreign }),
        ...(request.series === undefined ? {} : { series: request.series }),
        ...(request.onSealedCall === undefined ? {} : { onSealedCall: request.onSealedCall }),
    };
}

/** Vượt ngân sách thì kết quả rỗng và lý do nằm trong `diagnostics`, không ném lỗi. */
export function run(program: CompiledProgram, request: RunRequest): RunOutcome {
    const startedAt = (request.now ?? Date.now)();
    const declared = new Set(program.inputs.map((input) => input.name));
    const params = request.params ?? {};

    // Tham số thừa chỉ là cảnh báo; công thức vẫn chạy.
    const stale = Object.keys(params)
        .filter((name) => !declared.has(name))
        .map((name) => diagnostic(DIAGNOSTIC_CODES.unknownParameter, program.source, 0, 0, name));

    const options = optionsFrom(program, request, params);

    const outcome = execute(program.lowered, options);

    return {
        plots: outcome.plots,
        levels: outcome.levels,
        fills: outcome.fills,
        shapes: outcome.shapes,
        filter: outcome.filter,
        buy: outcome.buy,
        sell: outcome.sell,
        columns: outcome.columns,
        diagnostics: [...stale, ...outcome.diagnostics],
        stats: outcome.stats,
        elapsedMs: Math.max(0, (request.now ?? Date.now)() - startedAt),
    };
}

export function debug(program: CompiledProgram, request: RunRequest): DebugSession {
    return createDebugSession(program.lowered, optionsFrom(program, request, request.params ?? {}));
}

/** Theo thứ tự khai báo, mỗi tên một lần. */
export function debugNames(program: CompiledProgram): readonly string[] {
    const seen = new Set<string>();
    const names: string[] = [];
    for (const entry of program.lowered.debugNames) {
        if (seen.has(entry.name)) continue;
        seen.add(entry.name);
        names.push(entry.name);
    }
    return names;
}
