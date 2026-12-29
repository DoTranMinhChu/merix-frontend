import {
    compile,
    controlBounds,
    decodeProgram,
    DIAGNOSTIC_CODES,
    isCausal,
    positionAt,
    type CompiledProgram,
    type Diagnostic,
    type ImportedProgram,
    type InputDeclaration,
    type LoweredProgram,
} from '@merix/formula';
import {
    aggregateBars,
    parseChartTimeframe,
    toDailyBars,
    type DailyBarsPayload,
} from '@merix/market';
import { toColumns } from '../../../src/terminal/formula/columns';
import { runProgram, SAMPLE } from '../../../src/terminal/formula/engine';
import {
    MAX_SOURCE_BYTES,
    type Params,
    type SafeOutput,
} from '../../../src/terminal/formula/protocol';
import type { Problem } from './compile';

export interface RunImport {
    readonly alias: string;
    readonly id: number;
}

/** Một phiên bản đã đăng; `id` của ai người đó đặt, runner chỉ dùng để nối và để báo lại. */
export interface RunProgram {
    readonly id: number;
    /** Từ `encodeProgram`. */
    readonly ir: unknown;
    /** Chỉ báo ẩn. Thiếu cờ thì coi là ẩn. */
    readonly sealed: boolean;
    readonly imports: readonly RunImport[];
}

export interface RunBody {
    readonly root:
        | { readonly programId: number }
        | { readonly source: string; readonly imports: readonly RunImport[] };
    readonly programs: readonly RunProgram[];
    readonly params: Readonly<Record<string, unknown>>;
    readonly timeframe: string;
    /** Nến ngày đúng như API nến trả; `null`: chỉ xin cấu trúc. */
    readonly bars: DailyBarsPayload | null;
}

export interface RunResult {
    /** `Bar.time` của từng nến đã gộp. */
    readonly times: readonly number[];
    readonly causal: boolean;
    readonly output: SafeOutput;
}

interface Refusal {
    readonly ok: false;
    readonly reason: 'PARAMS' | 'ARGUMENT' | 'CALLS' | 'HEAVY' | 'FAILED' | 'SOURCE';
    /** Chỉ có khi lỗi nằm trong mã nguồn người gọi vừa gửi. */
    readonly at?: Problem;
}

export interface SealedCall {
    readonly id: number;
    readonly args: string;
}

export type RunReply = ({ readonly ok: true; readonly result: RunResult } | Refusal) & {
    /**
     * Mọi lượt đã chạy vào chỉ báo ẩn, kể cả khi sau đó lần chạy hỏng. Chỉ để `main-service` đếm số
     * bộ tham số; không được đi tiếp ra ngoài.
     */
    readonly sealedCalls: readonly SealedCall[];
};

export const MAX_REPLY_BYTES = 4_000_000;
/** Dài khoảng 200 kB khi mọi phần tử là số: bước nhảy của phép đếm trong `encodeWithin`. */
const CHUNK = 10_000;
/** Chữ của một chỉ báo ẩn đi lại trong `sealedCalls`: không trần thì nó đẩy cả lời từ chối quá 4 MB. */
const MAX_TEXT = 200;
const PRICE_SOURCES: readonly unknown[] = ['open', 'high', 'low', 'close', 'volume'];

const refuse = (reason: Refusal['reason'], at?: Problem): Refusal => ({
    ok: false,
    reason,
    ...(at && { at }),
});

const problem = ({ code, start }: Pick<Diagnostic, 'code' | 'start'>): Problem => ({
    code,
    line: start.line,
    column: start.column,
});

/** Tên mọi lời gọi vào import (`h`, `h.signal`), kể cả trong nhánh không chạy. */
const importedCalls = (instructions: LoweredProgram['instructions']): string[] =>
    instructions.flatMap((item) => {
        if (item.op === 'branch')
            return [...importedCalls(item.consequent), ...importedCalls(item.alternate)];
        return item.op === 'call' && !item.pure ? [item.name] : [];
    });

/** Nối các chương trình đã lưu theo `id`; thiếu, hỏng hay gọi vòng thì ném lỗi. */
function linker(programs: readonly RunProgram[]) {
    const waiting = new Map(programs.map((entry) => [entry.id, entry]));
    const linked = new Map<number, ImportedProgram>();
    const ids = new Map<ImportedProgram, number>();

    const get = (id: number): ImportedProgram => {
        const known = linked.get(id);
        if (known !== undefined) return known;
        const entry = waiting.get(id);
        if (entry === undefined) throw new TypeError('program');
        // Gặp lại nó trước khi nối xong là gọi vòng.
        waiting.delete(id);
        const lowered = decodeProgram(entry.ir);
        const imports = bind(entry.imports);
        // Bộ thông dịch để một import thiếu thành khoảng trống: đường sai mà không ai biết.
        const aliases = [...imports.keys()];
        const bound = (name: string) =>
            aliases.some((alias) => name === alias || name.startsWith(`${alias}.`));
        if (!importedCalls(lowered.instructions).every(bound)) throw new TypeError('import');
        const program = {
            lowered,
            inputs: lowered.inputs,
            imports,
            sealed: entry.sealed !== false,
        };
        linked.set(id, program);
        ids.set(program, id);
        return program;
    };
    const bind = (imports: readonly RunImport[]) =>
        new Map(imports.map(({ alias, id }) => [alias, get(id)]));
    return { get, bind, idOf: (program: ImportedProgram) => ids.get(program)! };
}

/**
 * Cùng luật với đối số của một chỉ báo ẩn (`sealedArgument` của `@merix/formula`), trên giá trị JSON
 * thay vì thanh ghi. Khác hai chỗ: chữ được nhận, vì hộp cài đặt gửi cả ô chữ; và gửi lại đúng mặc
 * định của tác giả luôn được, vì nó cho cùng kết quả với không gửi.
 */
function accepts(input: InputDeclaration, value: unknown): boolean {
    if (value === input.defaultValue && value !== null) return true;
    switch (input.type.kind) {
        case 'series':
            return PRICE_SOURCES.includes(value);
        case 'bool':
            return typeof value === 'boolean';
        case 'string':
            return typeof value === 'string' && value.length <= MAX_TEXT;
        case 'int':
        case 'number': {
            if (typeof value !== 'number' || !Number.isFinite(value)) return false;
            const { min = -Infinity, max = Infinity } = controlBounds(input);
            const whole = input.type.kind === 'number' || Number.isInteger(value);
            return whole && value >= min && value <= max;
        }
        default:
            return false;
    }
}

/** Đối số cùng dạng `onSealedCall` báo: xếp theo tên, đúng sai là 1 và 0. `null`: có cái bị từ chối. */
function argumentsOf(inputs: readonly InputDeclaration[], params: RunBody['params']) {
    const given: [string, unknown][] = [];
    for (const name of Object.keys(params).sort()) {
        const value = params[name];
        // Hai input ở hai nhánh có thể trùng tên: giá trị phải hợp với cả hai.
        const declared = inputs.filter((input) => input.name === name);
        if (declared.length === 0 || !declared.every((input) => accepts(input, value))) return null;
        given.push([name, typeof value === 'boolean' ? Number(value) : value]);
    }
    return given;
}

/** Bỏ mọi giá trị tính trên nến giả, giữ số đường, tên và kiểu. */
function outline(output: SafeOutput): SafeOutput {
    const blank = (values: readonly unknown[]) => values.map(() => null);
    const unset = (flags: readonly boolean[] | null) => flags && flags.map(() => false);
    return {
        ...output,
        plots: output.plots.map((plot) => ({
            ...plot,
            values: blank(plot.values),
            colors: plot.colors && blank(plot.colors),
        })),
        fills: output.fills.map((fill) => ({
            ...fill,
            lower: blank(fill.lower),
            upper: blank(fill.upper),
        })),
        shapes: output.shapes.map((shape) => ({ ...shape, points: [] })),
        columns: output.columns.map((column) => ({ ...column, values: blank(column.values) })),
        filter: unset(output.filter),
        buy: unset(output.buy),
        sell: unset(output.sell),
    };
}

/** Chỉ tính, không ném lỗi: thứ gì hỏng ngoài dự tính cũng là `FAILED`, không kèm lý do. */
export function runJob(body: RunBody): RunReply {
    const sealedCalls: SealedCall[] = [];
    try {
        return { ...runLinked(body, sealedCalls), sealedCalls };
    } catch {
        return { ...refuse('FAILED'), sealedCalls };
    }
}

/** Ghi vào `sealedCalls` ngay khi từng lượt bắt đầu, để lần chạy hỏng cũng còn. */
function runLinked(
    { root, programs, params, timeframe, bars }: RunBody,
    sealedCalls: SealedCall[],
): { ok: true; result: RunResult } | Refusal {
    const { get, bind, idOf } = linker(programs);
    let program: CompiledProgram;
    let imports: ReadonlyMap<string, ImportedProgram>;
    let sealed = false;
    if ('source' in root) {
        if (Buffer.byteLength(root.source) > MAX_SOURCE_BYTES)
            return refuse('SOURCE', { code: DIAGNOSTIC_CODES.nestingTooDeep, line: 1, column: 1 });
        const compiled = compile(root.source);
        if (compiled.program === null)
            return refuse(
                'SOURCE',
                problem(compiled.diagnostics.find(({ severity }) => severity === 'error')!),
            );
        program = compiled.program;
        imports = bind(root.imports);
        const unbound = compiled.imports.find(({ name }) => !imports.has(name));
        if (unbound !== undefined) {
            const start = positionAt(root.source, unbound.span.start);
            return refuse('SOURCE', problem({ code: DIAGNOSTIC_CODES.unknownIdentifier, start }));
        }
    } else {
        const own = get(root.programId);
        program = { lowered: own.lowered, inputs: own.inputs, imports: [], source: '' };
        imports = own.imports!;
        sealed = own.sealed!;
    }

    const given = argumentsOf(program.inputs, params);
    if (given === null) return refuse('PARAMS');

    if (sealed && 'programId' in root)
        sealedCalls.push({ id: root.programId, args: JSON.stringify(given) });
    // `ohlcFilled` và `first` còn ở đây; chỉ các cột giá đi tiếp vào công thức.
    const grouped = bars === null ? [] : aggregateBars(toDailyBars(bars), timeframe);
    const { output, diagnostics } = runProgram(
        program,
        imports,
        params as Params,
        bars === null ? SAMPLE : toColumns(grouped),
        (called, args) => sealedCalls.push({ id: idOf(called), args }),
    );

    const error = diagnostics.find(({ severity }) => severity === 'error');
    if (error !== undefined) {
        // Vượt trần của chỉ báo ẩn cũng là `HEAVY`: nói khác đi mới là để lộ.
        if (error.code.startsWith('FL4')) return refuse('HEAVY');
        // Lỗi trong một chương trình đã lưu mang vị trí rỗng: đó không phải mã của người gọi.
        const at = 'source' in root && error.end.offset > 0 ? problem(error) : undefined;
        if (error.code === DIAGNOSTIC_CODES.protectedArgument) return refuse('ARGUMENT', at);
        if (error.code === DIAGNOSTIC_CODES.protectedCalls) return refuse('CALLS', at);
        return refuse('FAILED');
    }

    const shown = bars === null ? outline(output) : output;
    return {
        ok: true,
        result: {
            times: grouped.map((bar) => bar.time),
            causal: isCausal({ lowered: program.lowered, imports }),
            // Chỉ runner biết gốc có ẩn không, nên tín hiệu phải bị bỏ ngay ở đây.
            output: sealed ? { ...shown, filter: null, buy: null, sell: null } : shown,
        },
    };
}

/**
 * Đúng thứ `JSON.stringify` viết, hay `null` khi dài hơn `max` byte.
 *
 * Viết từng đoạn và dừng ngay khi quá: không bao giờ có cả chuỗi khổng lồ trong bộ nhớ. Giá trị là
 * dữ liệu thuần ngắn chữ (`sanitise` cắt tiêu đề và id còn 60 ký tự), không có `toJSON`.
 */
export function encodeWithin(value: unknown, max: number): Buffer | null {
    const parts: Buffer[] = [];
    let bytes = 0;
    const put = (text: string): boolean => {
        const part = Buffer.from(text);
        parts.push(part);
        bytes += part.length;
        return bytes <= max;
    };
    const write = (inner: unknown): boolean => {
        if (Array.isArray(inner)) {
            if (!put('[')) return false;
            const nested = inner.some((each) => typeof each === 'object' && each !== null);
            const step = nested ? 1 : CHUNK;
            for (let i = 0; i < inner.length; i += step) {
                if (i > 0 && !put(',')) return false;
                const done = nested
                    ? write(inner[i] ?? null)
                    : put(JSON.stringify(inner.slice(i, i + step)).slice(1, -1));
                if (!done) return false;
            }
            return put(']');
        }
        if (typeof inner !== 'object' || inner === null) return put(JSON.stringify(inner));
        const entries = Object.entries(inner).filter(([, each]) => each !== undefined);
        return (
            put('{') &&
            entries.every(
                ([key, each], i) =>
                    put(`${i > 0 ? ',' : ''}${JSON.stringify(key)}:`) && write(each),
            ) &&
            put('}')
        );
    };
    return write(value) ? Buffer.concat(parts) : null;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** Chỉ soi lớp ngoài: sâu hơn mà sai thì `runJob` trả `FAILED`. */
function readBody(bytes: Uint8Array): RunBody | null {
    let body: unknown;
    try {
        body = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch {
        // Câu lỗi của `JSON.parse` chép một đoạn thân: không cho nó đi đâu cả.
        return null;
    }
    if (!isObject(body)) return null;
    const { root, programs, params, timeframe, bars } = body;
    const valid =
        isObject(root) &&
        (typeof root.source === 'string'
            ? Array.isArray(root.imports)
            : root.source === undefined && Number.isInteger(root.programId)) &&
        Array.isArray(programs) &&
        isObject(params) &&
        typeof timeframe === 'string' &&
        parseChartTimeframe(timeframe) === timeframe &&
        (bars === null ||
            (isObject(bars) &&
                (bars.unit === 'VND' || bars.unit === 'POINT') &&
                Array.isArray(bars.bars)));
    return valid ? (body as unknown as RunBody) : null;
}

/** Thân `/run` thành JSON của `RunReply`; `null` khi thân sai dạng. */
export function runBytes(bytes: Uint8Array): Buffer | null {
    const body = readBody(bytes);
    if (body === null) return null;
    const reply = runJob(body);
    const tooLong: RunReply = { ...refuse('HEAVY'), sealedCalls: reply.sealedCalls };
    return encodeWithin(reply, MAX_REPLY_BYTES) ?? Buffer.from(JSON.stringify(tooLong));
}
