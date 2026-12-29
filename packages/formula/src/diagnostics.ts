/**
 * A point in the source.
 *
 * `line` and `column` are 1-based because that is what an editor's gutter
 * shows and what a broker reads off it; `offset` is 0-based because that is
 * what string indexing uses. Mixing those two conventions silently is a
 * reliable way to produce diagnostics that point one character off.
 */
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
     * Phần đã ghép vào `message`, để nơi hiển thị viết lại câu bằng ngôn ngữ khác.
     *
     * Chỉ chép nguyên được vào câu tiếng Việt khi nó là chữ của tác giả:
     *
     * - Định danh: FL2001, FL2005, FL3003, FL3007, FL3008, FL3009. FL3005 cũng vậy
     *   khi gọi qua tên; gọi một biểu thức thì là tên kiểu (`series`), hoặc không có khi
     *   không biết kiểu.
     * - Chữ trong mã nguồn: FL1001 là ký tự trong ngoặc kép (`"$"`), FL1003 là số
     *   viết sai (`1.2.3`).
     * - Lẫn lộn, FL2002: token trong ngoặc kép (`"close"`), số, từ khoá hay tên hàm
     *   vẽ để trần (`input`, `plot`), hoặc cụm tiếng Anh `a string`, `end of line`,
     *   `end of file`.
     * - Thứ đang chờ, FL2003: dấu trong ngoặc kép (`"("`) hoặc cụm tiếng Anh `a name`,
     *   `a function name`, `a parameter name`, `a version, such as @1.0.0`.
     * - Cụm tiếng Anh, đừng chép: FL3001, FL3002, FL3004 (`a negative offset`), FL3006
     *   (`this input`).
     * - Không có: FL1002, FL1004, FL2004, FL2006, mọi mã FL4xxx và FL5xxx.
     */
    readonly name?: string;
    readonly start: Position;
    readonly end: Position;
}

/**
 * Số lỗi tối đa mỗi bước (tách từ, phân tích, kiểm kiểu) ghi lại.
 *
 * Tìm dòng và cột của một lỗi phải đọc mã nguồn từ đầu, nên 64 kB toàn ký tự lạ
 * tốn hơn mười giây nếu báo từng cái. Không ai đọc tới lỗi thứ hai trăm.
 */
export const MAX_DIAGNOSTICS = 200;

/**
 * Stable diagnostic codes.
 *
 * Strings, not array positions, so they outlive their wording and stay
 * stable for documentation to link to. A protected program's errors are
 * normalised down to a code precisely so the message cannot leak anything
 * about the implementation.
 */
export const DIAGNOSTIC_CODES = {
    // 1xxx — lexing
    unexpectedCharacter: 'FL1001',
    unterminatedString: 'FL1002',
    invalidNumber: 'FL1003',
    unterminatedComment: 'FL1004',

    // 2xxx — parsing and names
    unknownIdentifier: 'FL2001',
    unexpectedToken: 'FL2002',
    expectedToken: 'FL2003',
    nestingTooDeep: 'FL2004',
    duplicateDeclaration: 'FL2005',
    missingIndicatorDeclaration: 'FL2006',

    // 3xxx — types
    typeMismatch: 'FL3001',
    wrongArgumentCount: 'FL3002',
    unknownFunction: 'FL3003',
    lookAhead: 'FL3004',
    notCallable: 'FL3005',
    inputDefaultMismatch: 'FL3006',
    unknownArgument: 'FL3007',

    unknownParameter: 'FL3008',
    recursion: 'FL3009',

    // 4xxx — runtime budgets
    instructionBudget: 'FL4001',
    allocationBudget: 'FL4002',
    outputBudget: 'FL4003',
    timeBudget: 'FL4004',

    // 5xxx — calls into hidden indicators
    protectedArgument: 'FL5001',
    protectedCalls: 'FL5002',
} as const;

export type DiagnosticCode = (typeof DIAGNOSTIC_CODES)[keyof typeof DIAGNOSTIC_CODES];

/**
 * Codes that are worth saying but not worth stopping for.
 *
 * A host passing a setting the formula no longer has is out of date, not
 * broken: the formula still runs, and the stale name is reported so whoever
 * saved it can clean it up.
 */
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

/** Resolve an offset to a human position. Clamped, so a bad offset still points somewhere. */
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

/**
 * Build a diagnostic.
 *
 * `name` is interpolated into the message, and callers pass an identifier or
 * a single character — never a span of the source, since a protected
 * program's diagnostics can reach a client and echoing source back would
 * leak it.
 */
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

/** Order diagnostics the way an editor lists them: down the file, then across. */
export function compareDiagnostics(a: Diagnostic, b: Diagnostic): number {
    return a.start.line - b.start.line || a.start.column - b.start.column;
}
