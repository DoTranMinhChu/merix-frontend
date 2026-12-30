import {
    compile,
    controlBounds,
    decodeProgram,
    DIAGNOSTIC_CODES,
    fullArguments,
    hasRunningTotal,
    isCausal,
    positionAt,
    signalsOf,
    type CompiledProgram,
    type Diagnostic,
    type ImportedProgram,
    type InputDeclaration,
    type LoweredProgram,
    type Signal,
} from '@merix/formula';
import { runProgram, type BarColumns } from '../../../src/terminal/formula/engine';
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

/** Một phiên bản đã đăng, hay mã nguồn người gọi vừa gửi. */
export type Root =
    | { readonly programId: number }
    | { readonly source: string; readonly imports: readonly RunImport[] };

export interface Refusal {
    readonly ok: false;
    readonly reason:
        | 'PARAMS'
        | 'ARGUMENT'
        | 'CALLS'
        | 'HEAVY'
        | 'FAILED'
        | 'SOURCE'
        /** Lọc mã mà không có `filter()` lẫn `column()`; kiểm thử mà không có `buy()`. */
        | 'NOTHING'
        | 'NOT_CAUSAL'
        | 'TOO_MANY_COMBINATIONS'
        /** Lọc mã bằng công thức có quá 16 cột. */
        | 'TOO_MANY_COLUMNS'
        /** Tiến trình con chết giữa một lô; chỉ `server.ts` trả. */
        | 'CRASHED';
    /** Chỉ có khi lỗi nằm trong mã nguồn người gọi vừa gửi. */
    readonly at?: Problem;
}

export interface SealedCall {
    readonly id: number;
    readonly args: string;
}

export interface Counted {
    /**
     * Mọi lượt đã chạy vào chỉ báo ẩn, kể cả khi sau đó lần chạy hỏng. Chỉ để `main-service` đếm số
     * bộ tham số; không được đi tiếp ra ngoài.
     */
    readonly sealedCalls: readonly SealedCall[];
}

/** Chữ của một chỉ báo ẩn đi lại trong `sealedCalls`: không trần thì nó đẩy cả lời từ chối quá 4 MB. */
const MAX_TEXT = 200;
const PRICE_SOURCES: readonly unknown[] = ['open', 'high', 'low', 'close', 'volume'];

export const refuse = (reason: Refusal['reason'], at?: Problem): Refusal => ({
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
export function linker(programs: readonly RunProgram[]) {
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

const acceptsAll = (
    inputs: readonly InputDeclaration[],
    params: Readonly<Record<string, unknown>>,
): boolean =>
    Object.entries(params).every(([name, value]) => {
        // Hai input ở hai nhánh có thể trùng tên: giá trị phải hợp với cả hai.
        const declared = inputs.filter((input) => input.name === name);
        return declared.length > 0 && declared.every((input) => accepts(input, value));
    });

/** Không ném lỗi: thứ gì hỏng ngoài dự tính cũng là `FAILED`, không kèm lý do. */
export function counted<T extends object>(
    work: (sealedCalls: SealedCall[]) => T | Refusal,
): (T | Refusal) & Counted {
    const sealedCalls: SealedCall[] = [];
    try {
        return { ...work(sealedCalls), sealedCalls };
    } catch {
        return { ...refuse('FAILED'), sealedCalls };
    }
}

/** Một công thức đã nối xong, chạy được nhiều lần. */
export interface Opened {
    readonly ok: true;
    readonly sealed: boolean;
    readonly signals: readonly Signal[];
    readonly causal: boolean;
    readonly runningTotal: boolean;
    accepts(params: Readonly<Record<string, unknown>>): boolean;
    /** Ghi vào `sealedCalls` ngay khi từng lượt bắt đầu, để lần chạy hỏng cũng còn. */
    run(
        params: Readonly<Record<string, unknown>>,
        bars: BarColumns,
        /** Khung của `bars`, cho `interval()`. */
        timeframe: string,
        sealedCalls: SealedCall[],
        milliseconds?: number,
        /** Đồng hồ của `milliseconds`; thiếu là `Date.now`. */
        now?: () => number,
    ): { readonly ok: true; readonly output: SafeOutput; readonly columnCount: number } | Refusal;
}

/** Ném lỗi khi chương trình đã lưu bị hỏng; lỗi trong mã nguồn vừa gửi là `SOURCE`. */
export function open(root: Root, { get, bind, idOf }: ReturnType<typeof linker>): Opened | Refusal {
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

    return {
        ok: true,
        sealed,
        signals: signalsOf(program.lowered),
        causal: isCausal({ lowered: program.lowered, imports }),
        runningTotal: hasRunningTotal({ lowered: program.lowered, imports }),
        accepts: (params) => acceptsAll(program.inputs, params),
        run(params, bars, timeframe, sealedCalls, milliseconds, now) {
            if (!acceptsAll(program.inputs, params)) return refuse('PARAMS');
            if (sealed && 'programId' in root)
                sealedCalls.push({
                    id: root.programId,
                    args: fullArguments(program.inputs, new Map(Object.entries(params))),
                });
            const { output, diagnostics, columnCount } = runProgram(
                program,
                imports,
                params as Params,
                bars,
                timeframe,
                (called, args) => sealedCalls.push({ id: idOf(called), args }),
                milliseconds,
                now,
            );

            const error = diagnostics.find(({ severity }) => severity === 'error');
            if (error === undefined) return { ok: true, output, columnCount };
            // Vượt trần của chỉ báo ẩn cũng là `HEAVY`: nói khác đi mới là để lộ.
            if (error.code.startsWith('FL4')) return refuse('HEAVY');
            // Lỗi trong một chương trình đã lưu mang vị trí của lời gọi, hoặc rỗng: không bao giờ là chỗ trong mã của nó.
            const at = 'source' in root && error.end.offset > 0 ? problem(error) : undefined;
            if (error.code === DIAGNOSTIC_CODES.protectedArgument) return refuse('ARGUMENT', at);
            if (error.code === DIAGNOSTIC_CODES.protectedCalls) return refuse('CALLS', at);
            // Có lỗi kiểu chỉ lộ ra lúc chạy: người viết phải biết nó ở dòng nào.
            return at === undefined ? refuse('FAILED') : refuse('SOURCE', at);
        },
    };
}

export const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** Đối tượng JSON trong các byte UTF-8, hay `null`. */
export function readObject(bytes: Uint8Array): Record<string, unknown> | null {
    try {
        const value: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
        return isObject(value) ? value : null;
    } catch {
        // Câu lỗi của `JSON.parse` chép một đoạn thân: không cho nó đi đâu cả.
        return null;
    }
}

/** Gốc của một lần chạy đúng dạng không; sâu hơn mà sai thì `open` ném lỗi. */
export const isRoot = (root: unknown): root is Root =>
    isObject(root) &&
    (typeof root.source === 'string'
        ? Array.isArray(root.imports)
        : root.source === undefined && Number.isInteger(root.programId));
