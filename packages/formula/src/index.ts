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

/**
 * Every function a formula may call, for an editor to list.
 *
 * Signatures only. A reference is a list of shapes, and a shape was never the
 * part protecting an indicator hides.
 */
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

/**
 * A formula ready to run.
 *
 * Holds its own source so a runtime diagnostic can still point at a line. That
 * makes this a server-side artefact: a protected indicator compiles where its
 * source already lives, and only plots and codes travel to a client.
 */
export interface CompiledProgram {
    readonly lowered: LoweredProgram;
    readonly inputs: readonly InputDeclaration[];
    readonly imports: readonly ImportDeclaration[];
    readonly source: string;
}

export interface CompileResult {
    /** `null` when the formula has errors — there is nothing safe to run. */
    readonly program: CompiledProgram | null;
    readonly diagnostics: readonly Diagnostic[];
    readonly inputs: readonly InputDeclaration[];
    readonly imports: readonly ImportDeclaration[];
    /**
     * The header, when the formula has one.
     *
     * Reported even for a formula whose body does not compile: it is what an
     * editor puts in its title bar, and going blank at the first typo in the
     * body is exactly when a title is worth most.
     */
    readonly declaration: IndicatorDeclaration | null;
    /**
     * Functions the author declared in this formula.
     *
     * Reported for the editor, which offers them for completion beside the
     * built-ins — a helper nobody can find is a helper written twice.
     */
    readonly functions: readonly FunctionDeclaration[];
}

/** Marks a name as a host-supplied series, so it can never collide with a bar field. */
export const HOST_SERIES_PREFIX = '@';

export interface RunRequest {
    readonly bars: Readonly<Partial<Record<BarField, readonly number[]>>>;
    /**
     * Series other layers computed, keyed by a name starting with
     * `HOST_SERIES_PREFIX`; a `source` input whose param is that name reads it.
     */
    readonly series?: Readonly<Record<string, readonly (number | null)[]>>;
    readonly params?: Readonly<Record<string, ParameterValue>>;
    /** Overrides on top of the defaults; anything omitted keeps its default. */
    readonly budget?: Partial<BudgetLimits>;
    /** The exchange's timezone, for the time group. Never the viewer's. */
    readonly timeZone?: string;
    /**
     * Other instruments this formula may read, by symbol.
     *
     * Supplied by the host, because the host is the only party that knows
     * which instruments this caller is entitled to. An absent one reads as
     * absent, which is also what a refused one looks like — so a formula that
     * names an instrument it may not read still runs, and simply gets nothing.
     */
    readonly foreign?: Readonly<Record<string, Readonly<Record<string, readonly number[]>>>>;
    /** Minutes per bar, when the host knows it. */
    readonly intervalMinutes?: number;
    /** Injected so a test can hold time still and a worker can use its own clock. */
    readonly now?: () => number;
    /**
     * Programs this one may call, by alias.
     *
     * Already resolved and already authorised: the permission check happens
     * before a run starts, so every entry here is something the caller may call.
     */
    readonly imports?: ReadonlyMap<string, ImportedProgram>;
    /**
     * Nghe mỗi lời gọi vào một chỉ báo ẩn, ở mọi độ sâu, ngay trước khi nó chạy.
     *
     * `args` là {@link fullArguments}: cùng một bộ đối số thì luôn cùng một chuỗi, để nơi chạy
     * đếm số bộ khác nhau.
     */
    readonly onSealedCall?: (program: ImportedProgram, args: string) => void;
}

export interface RunOutcome extends FormulaOutput {
    readonly diagnostics: readonly Diagnostic[];
    readonly stats: BudgetStats;
    /**
     * How long the run took, in milliseconds.
     *
     * An author whose formula feels slow has nothing to go on otherwise, and
     * the usual guess — the indicator with the most lines — is usually wrong.
     * Measured here because this is the only place that sees both ends.
     */
    readonly elapsedMs: number;
}

/**
 * Chương trình này có đọc mã khác qua `foreign` không.
 *
 * Máy chủ và trình duyệt cùng hỏi ở đây để không trả lời khác nhau. Đọc lệnh đã biên dịch chứ
 * không đọc chữ: ngoặc hay chú thích quanh tên không giấu được lời gọi, thân hàm đã được thay vào
 * chỗ gọi, còn lời gọi không ai dùng kết quả thì không còn ở đây. Lời gọi vào import mang tên
 * `bí_danh.foreign`, và không hàm hay bí danh nào được đặt tên `foreign`, nên không thể lẫn.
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
 * Công thức khai báo những gì cho lọc mã và kiểm thử, theo thứ tự trên, mỗi thứ một lần.
 *
 * Đọc lệnh đã biên dịch như `usesForeign`. Chỉ tính lời gọi của chính nó: `filter()` trong một
 * chỉ báo được import không ra khỏi chỉ báo ấy. Lời gọi trong khối `if` vẫn tính, nên một lần chạy
 * có thể trả `null` cho thứ có tên ở đây.
 */
export function signalsOf(program: LoweredProgram): readonly Signal[] {
    return SIGNALS.filter((signal) =>
        someInstruction(
            program.instructions,
            (item) => item.op === OPCODES.Emit && item.form === signal.toLowerCase(),
        ),
    );
}

/**
 * Source to a runnable program.
 *
 * Reports everything it found in one pass — lexing, parsing and checking
 * together — because a broker fixing one mistake at a time pays a round trip
 * per mistake. Never throws: a formula that cannot compile is an answer, not
 * an exception.
 */
export function compile(source: string): CompileResult {
    const parsed = parse(source);
    const checked = check(parsed, source);
    const diagnostics = [...checked.diagnostics].sort(compareDiagnostics);
    const failed = diagnostics.some((item) => item.severity === 'error');

    const lowered = failed ? null : lower(parsed, checked);

    // A nest of helpers too deep to substitute is found during lowering, not
    // during checking: the checker sees names, and only the substitution knows
    // how far they actually go. Reported like any other error, so the author is
    // told which helper to unpick rather than handed a program that compiles
    // into a million instructions.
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

/**
 * Run a compiled program over a set of bars.
 *
 * Never throws, for the same reason the compiler does not: this runs inside a
 * worker serving many formulas, and one bad program must cost that program's
 * result and nothing else.
 */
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

export function run(program: CompiledProgram, request: RunRequest): RunOutcome {
    const startedAt = (request.now ?? Date.now)();
    const declared = new Set(program.inputs.map((input) => input.name));
    const params = request.params ?? {};

    // A host passing a setting the formula no longer has is out of date, not
    // broken. Saying so lets whoever saved it clean it up; refusing to run would
    // break every saved chart the day an author renames an input.
    const stale = Object.keys(params)
        .filter((name) => !declared.has(name))
        .map((name) => diagnostic(DIAGNOSTIC_CODES.unknownParameter, program.source, 0, 0, name));

    const options = optionsFrom(program, request, params);

    const outcome = execute(program.lowered, options);

    // Nothing is reshaped here any more: the interpreter already produces the
    // right contract, and a second shape in the middle is a second place for
    // the two to drift apart.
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

/**
 * Step through one's own compiled formula.
 *
 * Takes the same `CompiledProgram` and `RunRequest` shape `run()` does —
 * compiling is one pipeline regardless of how the result gets executed —
 * and hands back a session the caller advances one statement at a time.
 * There is no equivalent entry point for an `ImportedProgram`: a program
 * this caller did not compile has no source to pause on, so "own code
 * only" is simply what this function can be given.
 */
export function debug(program: CompiledProgram, request: RunRequest): DebugSession {
    return createDebugSession(program.lowered, optionsFrom(program, request, request.params ?? {}));
}

/**
 * Every variable a debugger can show a value for, in declaration order.
 *
 * A name, not a register: the register a name is bound to is an
 * implementation detail of how the formula was compiled, and nothing a
 * reader of the editor should ever see.
 */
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
