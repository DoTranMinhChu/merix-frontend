/** `line` và `column` đếm từ 1, `offset` đếm từ 0. */
export interface Position {
    readonly line: number;
    readonly column: number;
    readonly offset: number;
}

export type Severity = 'error' | 'warning';

export interface Diagnostic {
    readonly code: string;
    readonly severity: Severity;
    readonly message: string;
    /**
     * Phần đã ghép vào `message`, để nơi hiển thị viết lại câu bằng ngôn ngữ khác. Có thể là:
     *
     * - Định danh: FL2001, FL2005, FL3003, FL3007, FL3008, FL3009. FL3005 cũng vậy khi gọi qua tên;
     * gọi một biểu thức thì là tên kiểu (`series`), hoặc không có khi không biết kiểu.
     * - Chữ trong mã nguồn: FL1001 là ký tự trong ngoặc kép (`"$"`), FL1003 là số viết sai
     * (`1.2.3`).
     * - Chữ viết trong chuỗi, trong ngoặc kép: FL3010 (`"dotz"`).
     * - Lẫn lộn, FL2002: token trong ngoặc kép (`"close"`), số, từ khoá hay tên hàm vẽ để trần
     * (`input`, `plot`), hoặc cụm tiếng Anh `a string`, `end of line`, `end of file`.
     * - Thứ đang chờ, FL2003: dấu trong ngoặc kép (`"("`) hoặc cụm tiếng Anh `a name`,
     * `a function name`, `a parameter name`, `a version, such as @1.0.0`.
     * - Cụm tiếng Anh: FL3001, FL3002, FL3004 (`a negative offset`), FL3006 (`this input`).
     * - Không có: FL1002, FL1004, FL2004, FL2006, mọi mã FL4xxx và FL5xxx.
     */
    readonly name?: string;
    readonly start: Position;
    readonly end: Position;
}

/**
 * Trần của mỗi bước (tách từ, phân tích, kiểm kiểu): tìm dòng và cột của một lỗi phải đọc mã nguồn
 * từ đầu.
 */
export const MAX_DIAGNOSTICS = 200;

/** Mã phải giữ ổn định: nơi khác lưu và so theo chuỗi này. */
export const DIAGNOSTIC_CODES = {
    // 1xxx: tách từ
    unexpectedCharacter: 'FL1001',
    unterminatedString: 'FL1002',
    invalidNumber: 'FL1003',
    unterminatedComment: 'FL1004',

    // 2xxx: phân tích và tên
    unknownIdentifier: 'FL2001',
    unexpectedToken: 'FL2002',
    expectedToken: 'FL2003',
    nestingTooDeep: 'FL2004',
    duplicateDeclaration: 'FL2005',
    missingIndicatorDeclaration: 'FL2006',

    // 3xxx: kiểu
    typeMismatch: 'FL3001',
    wrongArgumentCount: 'FL3002',
    unknownFunction: 'FL3003',
    lookAhead: 'FL3004',
    notCallable: 'FL3005',
    inputDefaultMismatch: 'FL3006',
    unknownArgument: 'FL3007',

    unknownParameter: 'FL3008',
    recursion: 'FL3009',
    unknownChoice: 'FL3010',

    // 4xxx: ngân sách lúc chạy
    instructionBudget: 'FL4001',
    allocationBudget: 'FL4002',
    outputBudget: 'FL4003',
    timeBudget: 'FL4004',

    // 5xxx: gọi chỉ báo ẩn
    protectedArgument: 'FL5001',
    protectedCalls: 'FL5002',
} as const;

export type DiagnosticCode = (typeof DIAGNOSTIC_CODES)[keyof typeof DIAGNOSTIC_CODES];

const SEVERITY: Record<string, Severity> = {
    [DIAGNOSTIC_CODES.unknownParameter]: 'warning',
};

const MESSAGES: Record<string, (name: string) => string> = {
    [DIAGNOSTIC_CODES.unexpectedCharacter]: (name) => `Unexpected character ${name}.`,
    [DIAGNOSTIC_CODES.unterminatedString]: () => 'This string is never closed.',
    [DIAGNOSTIC_CODES.invalidNumber]: (name) => `${name} is not a valid number.`,
    [DIAGNOSTIC_CODES.unterminatedComment]: () => 'This block comment is never closed.',

    [DIAGNOSTIC_CODES.unknownIdentifier]: (name) => `${name} is not defined.`,
    [DIAGNOSTIC_CODES.unexpectedToken]: (name) => `Unexpected ${name}.`,
    [DIAGNOSTIC_CODES.expectedToken]: (name) => `Expected ${name}.`,
    [DIAGNOSTIC_CODES.nestingTooDeep]: () => 'This is too long or nested too deeply.',
    [DIAGNOSTIC_CODES.duplicateDeclaration]: (name) => `${name} is already defined.`,
    [DIAGNOSTIC_CODES.missingIndicatorDeclaration]: () =>
        'A formula must begin with an indicator declaration.',

    [DIAGNOSTIC_CODES.typeMismatch]: (name) => `Type mismatch: ${name}.`,
    [DIAGNOSTIC_CODES.wrongArgumentCount]: (name) => `Wrong number of arguments: ${name}.`,
    [DIAGNOSTIC_CODES.unknownFunction]: (name) => `${name} is not a known function.`,
    [DIAGNOSTIC_CODES.recursion]: (name) =>
        `${name} cannot call itself. There are no loops here, and a formula has to finish.`,
    [DIAGNOSTIC_CODES.lookAhead]: (name) =>
        `${name} would read a future bar, which is not allowed.`,
    [DIAGNOSTIC_CODES.notCallable]: (name) => `${name || 'This value'} is not a function.`,
    [DIAGNOSTIC_CODES.inputDefaultMismatch]: (name) =>
        `The default for ${name} does not match its declared type.`,
    [DIAGNOSTIC_CODES.unknownArgument]: (name) => `${name} is not an argument this function takes.`,
    [DIAGNOSTIC_CODES.unknownChoice]: (name) => `${name} is not one of the values allowed here.`,
    [DIAGNOSTIC_CODES.unknownParameter]: (name) => `${name} is not a setting this indicator has.`,

    [DIAGNOSTIC_CODES.instructionBudget]: () => 'This formula ran too long and was stopped.',
    [DIAGNOSTIC_CODES.allocationBudget]: () => 'This formula used too much memory and was stopped.',
    [DIAGNOSTIC_CODES.outputBudget]: () => 'This formula produced too much output and was stopped.',
    [DIAGNOSTIC_CODES.timeBudget]: () => 'This formula exceeded its time limit and was stopped.',

    [DIAGNOSTIC_CODES.protectedArgument]: () =>
        'A hidden indicator only accepts open, high, low, close, volume and numbers within its limits.',
    [DIAGNOSTIC_CODES.protectedCalls]: () =>
        'A formula may call hidden indicators at most 8 times.',
};

/** `offset` ngoài mã nguồn thì kéo về đầu mút gần nhất. */
export function positionAt(source: string, offset: number): Position {
    const clamped = Math.max(0, Math.min(Math.trunc(offset), source.length));

    let line = 1;
    let lineStart = 0;
    for (let i = 0; i < clamped; i += 1) {
        if (source.charCodeAt(i) === 10) {
            line += 1;
            lineStart = i + 1;
        }
    }

    return { line, column: clamped - lineStart + 1, offset: clamped };
}

export function diagnostic(
    code: DiagnosticCode,
    source: string,
    start: number,
    end: number,
    name = '',
): Diagnostic {
    const message = MESSAGES[code]?.(name) ?? `Error ${code}.`;
    return {
        code,
        severity: SEVERITY[code] ?? 'error',
        message,
        ...(name === '' ? {} : { name }),
        start: positionAt(source, start),
        end: positionAt(source, end),
    };
}

export function compareDiagnostics(a: Diagnostic, b: Diagnostic): number {
    return a.start.line - b.start.line || a.start.column - b.start.column;
}
