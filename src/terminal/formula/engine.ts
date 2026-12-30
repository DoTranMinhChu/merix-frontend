// Kiểm, liên kết và chạy công thức của người dùng. Thuần: không DOM, không mạng, không đọc gì của
// trang; `formula.worker.ts` gọi nó trong worker, test gọi thẳng.
//
// Mã nguồn, tham số và nến đều coi là do người lạ gửi: không hàm nào ở đây ném lỗi ra ngoài, và
// chữ ra khỏi file này đều đã lọc.
import { report, simulate } from '@merix/analysis';
import {
    compile,
    DEFAULT_LIMITS,
    debug,
    debugNames,
    DIAGNOSTIC_CODES,
    hasRunningTotal,
    isCausal,
    positionAt,
    run,
    signalsOf,
    usesForeign,
    type BudgetLimits,
    type CompiledProgram,
    type CompileResult,
    type DebugSession,
    type Diagnostic,
    type ImportDeclaration,
    type ImportedProgram,
    type InputDeclaration,
    type LoweredProgram,
    type ParameterValue,
    type RunRequest,
} from '@merix/formula';
import { timeframeMinutes } from '@merix/market';
import { toColumns } from './columns';
import {
    MAX_SOURCE_BYTES,
    type BoundImport,
    type Checked,
    type DebugStep,
    type Described,
    type Failure,
    type Params,
    type ProgramBundle,
    type Ran,
    type SafeOutput,
    type TestJob,
    type TestPart,
} from './protocol';
import {
    cleanNumber,
    cleanText,
    MAX_POINTS,
    MAX_TITLE,
    safeDiagnostic,
    sanitise,
} from './sanitise';

export type BarColumns = Readonly<
    Record<'time' | 'open' | 'high' | 'low' | 'close' | 'volume', Float64Array>
>;

export type EngineRequest =
    | { kind: 'check'; source: string }
    | { kind: 'describe'; bundle: ProgramBundle }
    | {
          kind: 'run' | 'debugStart';
          bundle: ProgramBundle;
          params: Params;
          bars: BarColumns;
          timeframe?: string | undefined;
      }
    | ({ kind: 'test'; bundle: ProgramBundle } & TestJob)
    | { kind: 'debugStep'; to: 'next' | 'end'; barIndex: number }
    | { kind: 'debugStop' };

export type EngineReply = Checked | Described | Ran | DebugStep | Failure | readonly TestPart[];

export const USER_LIMITS: Partial<BudgetLimits> = { outputPoints: MAX_POINTS, milliseconds: 2_000 };

/**
 * Số ô mọi dãy của một lần chạy được chiếm (256 MB). Ngân sách mặc định chỉ đếm số dãy, nên 512 dãy
 * trên lịch sử phút dài là hơn 1 GB: đủ để trình duyệt giết cả thẻ, không chỉ worker.
 */
const MAX_CELLS = 32_000_000;
/** Số gói đã liên kết mà engine nhớ. */
const KEPT = 24;
/**
 * Trần bộ nhớ cho chương trình đã biên dịch, theo đơn vị của `weigh`. Đo trong Node: 12 tới 27 byte
 * mỗi đơn vị, riêng thư viện toàn biến có tên là khoảng 50. Vậy một gói tối đa khoảng 20 MB, mọi gói
 * đang nhớ khoảng 80 MB. Một chương trình lớn nhất mà bộ biên dịch cho qua là khoảng 270.000 đơn vị;
 * cả 29 chỉ báo dựng sẵn cộng lại chỉ hơn 7.000.
 */
const MAX_BUNDLE_WEIGHT = 400_000;
const MAX_KEPT_WEIGHT = 1_600_000;
/** Hộp cài đặt dựng một ô cho mỗi input; input sau trần này chạy bằng mặc định. */
const MAX_INPUTS = 100;
const MAX_DIAGNOSTICS = 200;
/** Bước nhỏ hơn mức này thì bấm tăng giảm không đổi được gì nhìn thấy. */
const MIN_STEP = 1e-9;

/** Một nến giả: đủ để công thức khai báo đường và mức. */
export const SAMPLE: BarColumns = {
    time: Float64Array.of(0),
    open: Float64Array.of(1),
    high: Float64Array.of(1),
    low: Float64Array.of(1),
    close: Float64Array.of(1),
    volume: Float64Array.of(0),
};

type Outline = Omit<Described, 'sample'>;

interface Linked {
    readonly ok: true;
    readonly program: CompiledProgram;
    readonly imports: ReadonlyMap<string, ImportedProgram>;
    readonly checked: Outline;
    readonly weight: number;
}

/** Đủ gần bộ nhớ một chương trình chiếm; lệnh trong nhánh cũng tính, vì hàm được chép vào chỗ gọi. */
function weigh({ instructions, inputs, debugNames }: LoweredProgram): number {
    const list = (items: LoweredProgram['instructions']): number =>
        items.reduce(
            (sum, item) =>
                sum +
                8 +
                ('args' in item ? item.args.length : 0) +
                (item.op === 'branch' ? list(item.consequent) + list(item.alternate) : 0),
            0,
        );
    return list(instructions) + 8 * inputs.length + debugNames.length;
}

const failure = (reason: Failure['reason'], diagnostics: readonly Diagnostic[] = []): Failure => ({
    ok: false,
    reason,
    diagnostics,
});

/** Lỗi bất kỳ, kể cả hết bộ nhớ, thành `crashed`; thông báo bị bỏ vì có thể nhắc lại mã nguồn. */
function guarded<T>(work: () => T): T | Failure {
    try {
        return work();
    } catch {
        return failure('crashed');
    }
}

/** Đếm ký tự trước: một ký tự không ít hơn một byte, khỏi mã hoá một chuỗi khổng lồ. */
const tooLarge = (source: string) =>
    source.length > MAX_SOURCE_BYTES || new TextEncoder().encode(source).length > MAX_SOURCE_BYTES;

const START = positionAt('', 0);
const TOO_LARGE_MESSAGE = 'This is too long or nested too deeply.';
const TOO_LARGE: CompileResult = {
    program: null,
    inputs: [],
    imports: [],
    functions: [],
    declaration: null,
    diagnostics: [
        {
            code: DIAGNOSTIC_CODES.nestingTooDeep,
            severity: 'error',
            message: TOO_LARGE_MESSAGE,
            start: START,
            end: START,
        },
    ],
};

/** Cửa duy nhất vào bộ biên dịch: nó không tự kiểm độ dài mã nguồn. */
const compileSource = (source: string) => (tooLarge(source) ? TOO_LARGE : compile(source));

function safeInput({
    name,
    type,
    defaultValue,
    title,
    min,
    max,
    step,
    span,
}: InputDeclaration): InputDeclaration {
    const low = cleanNumber(min);
    const high = cleanNumber(max);
    const by = cleanNumber(step);
    return {
        // Tên là khoá của tham số nên giữ nguyên; bộ tách từ chỉ nhận chữ ASCII.
        name,
        type,
        defaultValue:
            typeof defaultValue === 'string'
                ? cleanText(defaultValue, MAX_TITLE)
                : typeof defaultValue === 'number'
                  ? cleanNumber(defaultValue)
                  : defaultValue,
        ...(title === undefined ? {} : { title: cleanText(title, MAX_TITLE) }),
        ...(low === null ? {} : { min: low }),
        ...(high === null ? {} : { max: high }),
        ...(by === null || by < MIN_STEP ? {} : { step: by }),
        span,
    };
}

function describeCompiled(result: CompileResult): Outline {
    const { program, declaration } = result;
    return {
        ok: true,
        title: (declaration?.name && cleanText(declaration.name, MAX_TITLE)) || null,
        overlay: declaration?.overlay === true,
        inputs: result.inputs.slice(0, MAX_INPUTS).map(safeInput),
        functions: result.functions.map(({ name, parameters }) => ({ name, parameters })),
        imports: result.imports.map(({ name, path, version, span }) => ({
            alias: name,
            slug: path.join('.'),
            version,
            start: span.start,
            end: span.end,
        })),
        usesForeign: program !== null && usesForeign(program.lowered),
        signals: program === null ? [] : signalsOf(program.lowered),
        diagnostics: result.diagnostics.slice(0, MAX_DIAGNOSTICS).map(safeDiagnostic),
        valid: program !== null,
    };
}

export const check = (source: string): Outline => describeCompiled(compileSource(source));

/**
 * Biên dịch gốc và mọi import được khai báo, kể cả import không ai gọi; mỗi phiên bản một lần.
 * Cả gói nặng quá trần thì dừng ngay ở import vượt trần: từng thư viện hợp lệ, cộng lại thì không.
 */
function link(bundle: ProgramBundle): Linked | Failure {
    const result = compileSource(bundle.source);
    const checked = describeCompiled(result);
    if (result.program === null) return failure('compile', checked.diagnostics);

    const library = new Map(bundle.library.map((entry) => [entry.versionId, entry]));
    /** `null`: hỏng, hoặc đang liên kết dở, nên gặp lại nó nghĩa là import vòng. */
    const done = new Map<number, ImportedProgram | null>();
    let foreign = checked.usesForeign;
    let weight = weigh(result.program.lowered);
    let heavy = false;

    const linkVersion = (versionId: number): ImportedProgram | null => {
        const known = done.get(versionId);
        if (known !== undefined) return known;
        done.set(versionId, null);
        const entry = library.get(versionId);
        if (entry === undefined) return null;
        const { program, imports } = compileSource(entry.source);
        if (program === null) return null;
        weight += weigh(program.lowered);
        heavy = weight > MAX_BUNDLE_WEIGHT;
        if (heavy) return null;
        const inner = linkImports(imports, entry.imports);
        if (inner.broken.length > 0) return null;
        foreign ||= usesForeign(program.lowered);
        const linked = {
            lowered: program.lowered,
            inputs: program.inputs,
            imports: inner.programs,
        };
        done.set(versionId, linked);
        return linked;
    };
    const linkImports = (declared: readonly ImportDeclaration[], bound: readonly BoundImport[]) => {
        const versions = new Map(bound.map(({ alias, versionId }) => [alias, versionId]));
        const programs = new Map<string, ImportedProgram>();
        const broken: ImportDeclaration[] = [];
        for (const each of declared) {
            const versionId = versions.get(each.name);
            const program = versionId === undefined ? null : linkVersion(versionId);
            if (program === null) broken.push(each);
            else programs.set(each.name, program);
            if (heavy) break;
        }
        return { programs, broken };
    };

    const { programs, broken } = linkImports(result.imports, bundle.imports);
    if (broken.length > 0) {
        // Lỗi nằm sâu trong thư viện vẫn chỉ vào dòng import ở gốc: đó là mã người đọc đang thấy.
        const shown = heavy ? broken.slice(-1) : broken.slice(0, MAX_DIAGNOSTICS);
        return failure(
            'compile',
            shown.map(({ name, span }) =>
                safeDiagnostic({
                    code: heavy
                        ? DIAGNOSTIC_CODES.nestingTooDeep
                        : DIAGNOSTIC_CODES.unknownIdentifier,
                    severity: 'error',
                    message: heavy ? TOO_LARGE_MESSAGE : `${name} is not defined.`,
                    name,
                    start: positionAt(bundle.source, span.start),
                    end: positionAt(bundle.source, span.end),
                }),
            ),
        );
    }
    return {
        ok: true,
        program: result.program,
        imports: programs,
        checked: { ...checked, usesForeign: foreign },
        weight,
    };
}

function requestOf(
    { program, imports }: Pick<Linked, 'program' | 'imports'>,
    params: Params,
    bars: BarColumns,
    timeframe: string | undefined,
): RunRequest {
    const length = bars.time.length;
    const minutes = timeframe === undefined ? 0 : timeframeMinutes(timeframe);
    // Cột ngắn hơn `time` thì phần thiếu là khoảng trống, dài hơn thì bỏ.
    // Vòng lặp thường: `Array.from({ length })` chậm hơn nhiều lần, thấy rõ khi lọc cả thị trường.
    const dense = (read: (index: number) => number) => {
        const values: number[] = [];
        for (let i = 0; i < length; i += 1) values.push(read(i));
        return values;
    };
    const column = (name: keyof BarColumns) => {
        const from = bars[name];
        return dense((i) => from[i] ?? Number.NaN);
    };
    // Không prototype: input được phép tên là `toString`. Chỉ nhận ba kiểu mà một tham số có thể là.
    const given = Object.create(null) as Record<string, ParameterValue>;
    for (const { name } of program.inputs) {
        const value: unknown = Object.hasOwn(params, name) ? params[name] : undefined;
        if (typeof value === 'number' || typeof value === 'boolean' || typeof value === 'string')
            given[name] = value;
    }
    return {
        bars: {
            open: column('open'),
            high: column('high'),
            low: column('low'),
            close: column('close'),
            volume: column('volume'),
            time: column('time'),
            barIndex: dense((i) => i),
        },
        params: given,
        imports,
        // Thiếu thì `interval()` đo từ hai nến đầu, và đổi theo chỗ bắt đầu nạp nến.
        ...(minutes > 0 ? { intervalMinutes: minutes } : {}),
        budget: {
            ...USER_LIMITS,
            allocations: Math.min(
                DEFAULT_LIMITS.allocations,
                Math.floor(MAX_CELLS / Math.max(1, length)),
            ),
        },
    };
}

/**
 * Chạy một chương trình trên nến. Trình duyệt và runner ở máy chủ cùng gọi hàm này để ra cùng số.
 *
 * Không trả thời gian hay số lệnh: ở máy chủ, chúng tính cả việc của chỉ báo ẩn.
 */
export function runProgram(
    program: CompiledProgram,
    imports: ReadonlyMap<string, ImportedProgram>,
    params: Params,
    bars: BarColumns,
    timeframe: string | undefined,
    onSealedCall?: RunRequest['onSealedCall'],
    /** Ngắn hơn khi máy chủ chạy một công thức trên nhiều mã. */
    milliseconds = USER_LIMITS.milliseconds!,
    /** Đồng hồ của `milliseconds`. */
    now = Date.now,
): {
    output: SafeOutput;
    diagnostics: readonly Diagnostic[];
    /** Số cột công thức thật sự khai: `output` chỉ giữ những cột đầu. */
    columnCount: number;
} {
    const base = requestOf({ program, imports }, params, bars, timeframe);
    const request = { ...base, now, budget: { ...base.budget, milliseconds } };
    const out = run(program, onSealedCall === undefined ? request : { ...request, onSealedCall });
    return {
        output: sanitise(out),
        diagnostics: out.diagnostics,
        columnCount: out.columns.length,
    };
}

function runLinked(
    { program, imports }: Linked,
    params: Params,
    bars: BarColumns,
    timeframe: string | undefined,
): Ran | Failure {
    const started = Date.now();
    const { output, diagnostics } = runProgram(program, imports, params, bars, timeframe);
    const errors = diagnostics.filter((d) => d.severity === 'error');
    // Có lỗi kiểu chỉ lộ ra lúc chạy: đó là lỗi trong mã, chạy nhẹ đi cũng không hết.
    if (errors.length > 0)
        return failure(
            errors[0]!.code.startsWith('FL4') ? 'budget' : 'compile',
            errors.map(safeDiagnostic),
        );
    return { ok: true, output, elapsedMs: Math.max(0, Date.now() - started) };
}

export interface Engine {
    describe(bundle: ProgramBundle): Described | Failure;
    /** `timeframe`: khung của `bars`, cho `interval()`. */
    run(bundle: ProgramBundle, params: Params, bars: BarColumns, timeframe?: string): Ran | Failure;
    test(bundle: ProgramBundle, job: TestJob): readonly TestPart[] | Failure;
    debugStart(
        bundle: ProgramBundle,
        params: Params,
        bars: BarColumns,
        timeframe?: string,
    ): DebugStep | Failure;
    debugStep(to: 'next' | 'end', barIndex: number): DebugStep | Failure;
    /** Bỏ phiên gỡ lỗi cùng mọi dãy của nó. */
    debugStop(): DebugStep;
    /** Khoá các gói còn nhớ, cũ nhất trước, rồi khoá nến kiểm thử: thứ ngoài danh sách phải gửi lại đủ. */
    held(): string[];
}

export function createEngine(): Engine {
    const programs = new Map<string, Linked | Failure>();
    /** Nến của lần kiểm thử gần nhất: các tổ hợp sau của một lượt dò chỉ gửi khoá. */
    let tested: (TestJob['bars'] & { readonly columns: BarColumns }) | null = null;
    let debugging: { readonly program: CompiledProgram; readonly session: DebugSession } | null =
        null;

    const open = (bundle: ProgramBundle) => {
        const known = programs.get(bundle.key);
        // Nhớ cả gói hỏng, vì những lần sau host chỉ gửi khoá. Gói hỏng mà được gửi lại đủ là host
        // muốn thử lại (`forget`).
        const linked = known && (known.ok || bundle.source === '') ? known : link(bundle);
        // Đặt lại để thành mục mới nhất, rồi bỏ từ mục cũ nhất cho tới khi vừa trần.
        programs.delete(bundle.key);
        programs.set(bundle.key, linked);
        let weight = 0;
        for (const each of programs.values()) weight += each.ok ? each.weight : 0;
        for (const [key, each] of programs) {
            if (programs.size <= KEPT && weight <= MAX_KEPT_WEIGHT) break;
            programs.delete(key);
            weight -= each.ok ? each.weight : 0;
        }
        return linked;
    };

    return {
        describe: (bundle) =>
            guarded(() => {
                const linked = open(bundle);
                if (!linked.ok) return linked;
                const sample = runLinked(linked, {}, SAMPLE, '1D');
                if (!sample.ok) return sample;
                const { program, imports, checked } = linked;
                const runningTotal = hasRunningTotal({ lowered: program.lowered, imports });
                return { ...checked, sample: sample.output, runningTotal };
            }),
        run: (bundle, params, bars, timeframe) =>
            guarded(() => {
                const linked = open(bundle);
                return linked.ok ? runLinked(linked, params, bars, timeframe) : linked;
            }),
        test: (bundle, { params, bars, rules, timeframe, ranges, trades }) =>
            guarded(() => {
                const linked = open(bundle);
                if (!linked.ok) return linked;
                const { program, imports } = linked;
                if (!isCausal({ lowered: program.lowered, imports })) return failure('replay');
                if (tested?.key !== bars.key) tested = { ...bars, columns: toColumns(bars.rows) };
                const { rows, columns } = tested;
                const ran = runLinked(linked, params, columns, timeframe);
                if (!ran.ok) return ran;
                const none = rows.map(() => false);
                const { buy, sell } = ran.output;
                return ranges.map(([from, to]) => {
                    const sim = simulate(rows, buy ?? none, sell ?? none, rules, from, to);
                    return {
                        report: report(sim, rows, rules, timeframe, from, to),
                        trades: trades ? sim.trades : [],
                    };
                });
            }),
        debugStart: (bundle, params, bars, timeframe) =>
            guarded(() => {
                debugging = null;
                const linked = open(bundle);
                if (!linked.ok) return linked;
                // Phiên gỡ lỗi bị ngân sách chặn thì chỉ báo là đã xong, nên chạy thử cả công thức
                // trước. Đã qua lần này thì đồng hồ của phiên thừa: nó tính cả lúc người đọc dừng
                // lại xem, còn mỗi bước vẫn nằm dưới đồng hồ của `host.ts`.
                const whole = runLinked(linked, params, bars, timeframe);
                if (!whole.ok) return whole;
                const { program } = linked;
                const request = requestOf(linked, params, bars, timeframe);
                const budget = { ...request.budget, milliseconds: Number.POSITIVE_INFINITY };
                debugging = { program, session: debug(program, { ...request, budget }) };
                return {
                    line: null,
                    names: [],
                    done: false,
                    values: debugNames(program).map((name) => ({ name, value: null })),
                };
            }),
        debugStep: (to, barIndex) =>
            guarded(() => {
                if (debugging === null) return failure('missing');
                const { program, session } = debugging;
                const step = to === 'end' ? session.finish() : session.step();
                return {
                    line: step?.span ? positionAt(program.source, step.span.start).line : null,
                    names: step?.names ?? [],
                    done: session.finished,
                    values: debugNames(program).map((name) => ({
                        name,
                        value: cleanNumber(session.valueOf(name, barIndex)),
                    })),
                };
            }),
        debugStop: () => {
            debugging = null;
            return { line: null, names: [], done: true, values: [] };
        },
        held: () => [...programs.keys(), ...(tested === null ? [] : [tested.key])],
    };
}

/** Một yêu cầu, một câu trả lời; không bao giờ ném lỗi. */
export const answer = (engine: Engine, request: EngineRequest): EngineReply =>
    guarded(() => {
        switch (request.kind) {
            case 'check':
                return check(request.source);
            case 'describe':
                return engine.describe(request.bundle);
            case 'run':
                return engine.run(request.bundle, request.params, request.bars, request.timeframe);
            case 'test':
                return engine.test(request.bundle, request);
            case 'debugStart':
                return engine.debugStart(
                    request.bundle,
                    request.params,
                    request.bars,
                    request.timeframe,
                );
            case 'debugStep':
                return engine.debugStep(request.to, request.barIndex);
            case 'debugStop':
                return engine.debugStop();
            default:
                return failure('crashed');
        }
    });
