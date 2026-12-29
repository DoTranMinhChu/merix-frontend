import { createHash } from 'node:crypto';
import {
    COMPILER_VERSION,
    compile,
    DIAGNOSTIC_CODES,
    encodeProgram,
    positionAt,
    tokenize,
    TokenKind,
    type InputDeclaration,
    type Token,
} from '@merix/formula';
import { MAX_SOURCE_BYTES } from '../../../src/terminal/formula/protocol';

/** Chỉ mã và vị trí: thông báo lỗi có thể nhắc lại chữ trong mã nguồn. */
export interface Problem {
    readonly code: string;
    readonly line: number;
    readonly column: number;
}

export type CompileReply =
    | {
          readonly ok: true;
          readonly ir: unknown;
          readonly inputs: readonly InputDeclaration[];
          readonly overlay: boolean;
          readonly compilerVersion: string;
          readonly sourceDigest: string;
          readonly tokenCount: number;
          readonly imports: readonly {
              readonly alias: string;
              readonly slug: string;
              readonly version: string;
              readonly relation: 'IMPORT' | 'EXTEND';
          }[];
          readonly usesForeign: boolean;
      }
    | {
          readonly ok: false;
          readonly reason: 'INVALID' | 'TOO_COMPLEX';
          readonly diagnostics: readonly Problem[];
      };

export const TOO_COMPLEX: CompileReply = { ok: false, reason: 'TOO_COMPLEX', diagnostics: [] };

const MAX_IR_BYTES = 4_000_000;
/** Tìm dòng, cột phải đọc mã từ đầu; bằng trần `MAX_DIAGNOSTICS` của bộ biên dịch. */
const MAX_IMPORT_PROBLEMS = 200;
/** Đúng dạng một phiên bản đăng được: ba số 0–9999, không có số 0 thừa ở đầu. */
const VERSION = /^(?:0|[1-9]\d{0,3})(?:\.(?:0|[1-9]\d{0,3})){2}$/;

/** Đọc theo token, không theo chữ: chú thích chen giữa không giấu được lời gọi. */
function callsForeign(tokens: readonly Token[]): boolean {
    return tokens.some(
        (token, index) =>
            token.kind === TokenKind.Identifier &&
            token.value === 'foreign' &&
            tokens[index + 1]?.value === '(' &&
            tokens[index - 1]?.value !== '.',
    );
}

export function compileSource(source: string): CompileReply {
    if (Buffer.byteLength(source) > MAX_SOURCE_BYTES) return TOO_COMPLEX;

    const { program, diagnostics, inputs, imports, declaration } = compile(source);
    const problems: Problem[] = [
        ...diagnostics.map(({ code, start }) => ({ code, line: start.line, column: start.column })),
        ...imports
            // Thiếu tên hay thiếu phiên bản thì bộ phân tích đã báo.
            .filter(
                ({ path, version }) =>
                    path.length > 1 || (version !== null && !VERSION.test(version)),
            )
            .slice(0, MAX_IMPORT_PROBLEMS)
            .map(({ span }) => {
                const { line, column } = positionAt(source, span.start);
                return { code: DIAGNOSTIC_CODES.expectedToken, line, column };
            }),
    ].sort((a, b) => a.line - b.line || a.column - b.column);
    if (program === null || problems.length > 0) {
        const capped = problems.some(({ code }) => code === DIAGNOSTIC_CODES.nestingTooDeep);
        return { ok: false, reason: capped ? 'TOO_COMPLEX' : 'INVALID', diagnostics: problems };
    }

    const ir = encodeProgram(program.lowered);
    if (Buffer.byteLength(JSON.stringify(ir)) > MAX_IR_BYTES) return TOO_COMPLEX;

    const tokens = tokenize(source).tokens.filter(({ kind }) => kind !== TokenKind.Newline);
    return {
        ok: true,
        ir,
        inputs,
        overlay: declaration?.overlay ?? false,
        compilerVersion: COMPILER_VERSION,
        sourceDigest: createHash('sha256')
            .update(JSON.stringify(tokens.map(({ kind, value }) => [kind, value])))
            .digest('hex'),
        tokenCount: tokens.length,
        imports: imports.map(({ name, path, version, form }) => ({
            alias: name,
            slug: path[0]!,
            version: version!,
            relation: form === 'extend' ? 'EXTEND' : 'IMPORT',
        })),
        usesForeign: callsForeign(tokens),
    };
}
