// Kiểm, liên kết và chạy công thức của người dùng. Thuần: không DOM, không mạng, không đọc gì của
// trang; `formula.worker.ts` gọi nó trong worker, test gọi thẳng.
//
// Mã nguồn, tham số và nến đều coi là do người lạ gửi: không hàm nào ở đây ném lỗi ra ngoài, và
// chữ ra khỏi file này đều đã lọc.
import {
    compile,
    DEFAULT_LIMITS,
    debug,
    debugNames,
    DIAGNOSTIC_CODES,
    positionAt,
    run,
    usesForeign,
    type BudgetLimits,
    type CompiledProgram,
    type CompileResult,
    type DebugSession,
    type Diagnostic,
    type ImportDeclaration,
    type ImportedProgram,
    type ParameterValue,
    type RunRequest,
} from '@merix/formula';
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
} from './protocol';
import { remember } from './recent';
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
    | { kind: 'run' | 'debugStart'; bundle: ProgramBundle; params: Params; bars: BarColumns }
    | { kind: 'debugStep'; to: 'next' | 'end'; barIndex: number };

export type EngineReply = Checked | Described | Ran | DebugStep | Failure;

export const USER_LIMITS: Partial<BudgetLimits> = { outputPoints: MAX_POINTS, milliseconds: 2_000 };

/**
 * Số ô mọi dãy của một lần chạy được chiếm (256 MB). Ngân sách mặc định chỉ đếm số dãy, nên 512 dãy
 * trên lịch sử phút dài là hơn 1 GB: đủ để trình duyệt giết cả thẻ, không chỉ worker.
 */
const MAX_CELLS = 32_000_000;
/** Hộp cài đặt dựng một ô cho mỗi input; input sau trần này chạy bằng mặc định. */
const MAX_INPUTS = 100;
const MAX_DIAGNOSTICS = 200;

/** Một nến giả: đủ để công thức khai báo đường và mức. */
const SAMPLE: BarColumns = {
    time: Float64Array.of(0),
    open: Float64Array.of(1),
    high: Float64Array.of(1),
    low: Float64Array.of(1),
    close: Float64Array.of(1),
    volume: Float64Array.of(0),
};

interface Linked {
    readonly ok: true;
    readonly program: CompiledProgram;
    readonly imports: ReadonlyMap<string, ImportedProgram>;
    readonly checked: Checked;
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
            message: 'This is too long or nested too deeply.',
            start: START,
            end: START,
        },
    ],
};

/** Cửa duy nhất vào bộ biên dịch: nó không tự kiểm độ dài mã nguồn. */
const compileSource = (source: string) => (tooLarge(source) ? TOO_LARGE : compile(source));

function describeCompiled(result: CompileResult): Checked {
    const { program, declaration } = result;
    return {
        ok: true,
        title: (declaration?.name && cleanText(declaration.name, MAX_TITLE)) || null,
        overlay: declaration?.overlay === true,
        // Tên input là khoá của tham số nên giữ nguyên; bộ tách từ chỉ nhận chữ ASCII.
        inputs: result.inputs.slice(0, MAX_INPUTS).map((input) => ({
            ...input,
            defaultValue:
                typeof input.defaultValue === 'string'
                    ? cleanText(input.defaultValue, MAX_TITLE)
                    : typeof input.defaultValue === 'number'
                      ? cleanNumber(input.defaultValue)
                      : input.defaultValue,
            ...(input.title === undefined ? {} : { title: cleanText(input.title, MAX_TITLE) }),
        })),
        functions: result.functions.map(({ name, parameters }) => ({ name, parameters })),
        imports: result.imports.map(({ name, path, version, span }) => ({
            alias: name,
            slug: path.join('.'),
            version,
            start: span.start,
            end: span.end,
        })),
        usesForeign: program !== null && usesForeign(program.lowered),
        diagnostics: result.diagnostics.slice(0, MAX_DIAGNOSTICS).map(safeDiagnostic),
        valid: program !== null,
    };
}

export const check = (source: string): Checked => describeCompiled(compileSource(source));

/** Biên dịch gốc và mọi import nó thật sự gọi tới; mỗi phiên bản một lần. */
function link(bundle: ProgramBundle): Linked | Failure {
    const result = compileSource(bundle.source);
    const checked = describeCompiled(result);
    if (result.program === null) return failure('compile', checked.diagnostics);

    const library = new Map(bundle.library.map((entry) => [entry.versionId, entry]));
    /** `null`: hỏng, hoặc đang liên kết dở, nên gặp lại nó nghĩa là import vòng. */
    const done = new Map<number, ImportedProgram | null>();
    let foreign = checked.usesForeign;

    const linkVersion = (versionId: number): ImportedProgram | null => {
        const known = done.get(versionId);
        if (known !== undefined) return known;
        done.set(versionId, null);
        const entry = library.get(versionId);
        if (entry === undefined) return null;
        const { program, imports } = compileSource(entry.source);
        if (program === null) return null;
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
        }
        return { programs, broken };
    };

    const { programs, broken } = linkImports(result.imports, bundle.imports);
    if (broken.length > 0) {
        // Lỗi nằm sâu trong thư viện vẫn chỉ vào dòng import ở gốc: đó là mã người đọc đang thấy.
        return failure(
            'compile',
            broken.slice(0, MAX_DIAGNOSTICS).map(({ name, span }) =>
                safeDiagnostic({
                    code: DIAGNOSTIC_CODES.unknownIdentifier,
                    severity: 'error',
                    message: `${name} is not defined.`,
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
    };
}

function requestOf(linked: Linked, params: Params, bars: BarColumns): RunRequest {
    const length = bars.time.length;
    // Cột ngắn hơn `time` thì phần thiếu là khoảng trống, dài hơn thì bỏ.
    const column = (name: keyof BarColumns) =>
        Array.from({ length }, (_, i) => bars[name][i] ?? Number.NaN);
    // Không prototype: input được phép tên là `__proto__`. Chỉ nhận ba kiểu mà một tham số có thể là.
    const given = Object.create(null) as Record<string, ParameterValue>;
    for (const { name } of linked.program.inputs) {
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
        },
        params: given,
        imports: linked.imports,
        budget: {
            ...USER_LIMITS,
            allocations: Math.min(
                DEFAULT_LIMITS.allocations,
                Math.floor(MAX_CELLS / Math.max(1, length)),
            ),
        },
    };
}

function runLinked(linked: Linked, request: RunRequest): Ran | Failure {
    const out = run(linked.program, request);
    const errors = out.diagnostics.filter((d) => d.severity === 'error');
    if (errors.length > 0) return failure('budget', errors.map(safeDiagnostic));
    return { ok: true, output: sanitise(out), elapsedMs: out.elapsedMs };
}

export interface Engine {
    describe(bundle: ProgramBundle): Described | Failure;
    run(bundle: ProgramBundle, params: Params, bars: BarColumns): Ran | Failure;
    debugStart(bundle: ProgramBundle, params: Params, bars: BarColumns): DebugStep | Failure;
    debugStep(to: 'next' | 'end', barIndex: number): DebugStep | Failure;
}

export function createEngine(): Engine {
    const programs = new Map<string, Linked | Failure>();
    let debugging: { readonly program: CompiledProgram; readonly session: DebugSession } | null =
        null;

    // Nhớ cả gói hỏng: những lần sau host chỉ gửi khoá, không có mã nguồn để liên kết lại.
    const open = (bundle: ProgramBundle) => {
        const linked = programs.get(bundle.key) ?? guarded(() => link(bundle));
        remember(programs, bundle.key, linked);
        return linked;
    };

    return {
        describe: (bundle) =>
            guarded(() => {
                const linked = open(bundle);
                if (!linked.ok) return linked;
                const sample = runLinked(linked, requestOf(linked, {}, SAMPLE));
                return sample.ok ? { ...linked.checked, sample: sample.output } : sample;
            }),
        run: (bundle, params, bars) =>
            guarded(() => {
                const linked = open(bundle);
                return linked.ok ? runLinked(linked, requestOf(linked, params, bars)) : linked;
            }),
        debugStart: (bundle, params, bars) =>
            guarded(() => {
                debugging = null;
                const linked = open(bundle);
                if (!linked.ok) return linked;
                const request = requestOf(linked, params, bars);
                // Phiên gỡ lỗi bị ngân sách chặn thì chỉ báo là đã xong, nên chạy thử cả công thức
                // trước. Đã qua lần này thì đồng hồ của phiên thừa: nó tính cả lúc người đọc dừng
                // lại xem, còn mỗi bước vẫn nằm dưới đồng hồ của `host.ts`.
                const whole = runLinked(linked, request);
                if (!whole.ok) return whole;
                const { program } = linked;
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
                return engine.run(request.bundle, request.params, request.bars);
            case 'debugStart':
                return engine.debugStart(request.bundle, request.params, request.bars);
            case 'debugStep':
                return engine.debugStep(request.to, request.barIndex);
            default:
                return failure('crashed');
        }
    });
