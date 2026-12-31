import { REFERENCE } from '@merix/formula';
import { blankLiterals } from './highlight';

export interface SignatureHelp {
    readonly name: string;
    /** Mỗi tham số một dòng, như bảng tra cứu ghi. */
    readonly parameters: readonly string[];
    /** Đếm từ 0. */
    readonly activeParameter: number;
}

function identifierBefore(source: string, bracket: number): string {
    let end = bracket;
    while (source[end - 1] === ' ' || source[end - 1] === '\t') end -= 1;
    let start = end;
    while (start > 0 && /[A-Za-z0-9_]/u.test(source[start - 1] ?? '')) start -= 1;
    return source.slice(start, end);
}

/** Quét chữ chứ không phân tích cú pháp: mã dưới con trỏ thường chưa hợp lệ. */
export function signatureAt(source: string, caret: number): SignatureHelp | null {
    const code = blankLiterals(source.slice(0, caret));
    let depth = 0;
    let commas = 0;

    for (let index = code.length - 1; index >= 0; index -= 1) {
        const char = code[index];

        if (char === ')') depth += 1;
        else if (char === ',' && depth === 0) commas += 1;
        if (char !== '(') continue;

        if (depth > 0) {
            depth -= 1;
            continue;
        }

        const name = identifierBefore(code, index);
        const signature = REFERENCE.find((candidate) => candidate.name === name);
        if (signature === undefined) return null;

        return {
            name,
            parameters: signature.parameters.map(
                (parameter) =>
                    `${parameter.name}${parameter.optional === true ? '?' : ''}: ${parameter.type.kind}`,
            ),
            activeParameter: commas,
        };
    }

    return null;
}
