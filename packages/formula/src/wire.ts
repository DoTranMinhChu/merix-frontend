import { BINARY_OPERATORS, UNARY_OPERATORS } from './ast.js';
import { FUNCTIONS } from './builtins/registry.js';
import { BAR_FIELDS, EMIT_FORMS, OPCODES, type LoweredProgram } from './ir.js';
import { MAX_NEST, MAX_REGISTERS } from './lower.js';

/**
 * Bằng `version` trong `package.json` của gói này (có test khớp).
 *
 * Lưu kèm mỗi chương trình đã đóng băng, để biết nó do bản biên dịch nào làm ra. Đổi số này mỗi khi
 * cùng một mã nguồn cho kết quả khác; `fixed-outputs.test.ts` đỏ là dấu hiệu.
 *
 * - 0.2.0: `not` lấy cả phép so sánh sau nó; so được hai chữ; `rsi` và `atr` bắt đầu được sau khoảng
 *   trống; một dãy đứng ở chỗ cần một giá trị thì dừng. Bản ẩn đăng bằng 0.1.0 giữ nghĩa cũ của `not`
 *   cho tới khi đăng lại.
 */
export const COMPILER_VERSION = '0.2.0';

/**
 * Chương trình ra JSON và ngược lại.
 *
 * JSON không có chữ cho `NaN` và vô cực: `JSON.stringify` đổi chúng thành `null`,
 * nên một hằng vắng mặt đọc lại sẽ là thứ khác hẳn. Ở đây chúng thành
 * `{ $n: 'NaN' }`; không định danh nào của ngôn ngữ chứa `$` nên không thể lẫn.
 */
const NON_FINITE: ReadonlyMap<unknown, number> = new Map([
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['-Infinity', Number.NEGATIVE_INFINITY],
]);

/** Dựng lại một giá trị JSON, thay từng phần tử bằng `replace` của nó. */
function mapValues(value: object, replace: (inner: unknown) => unknown): unknown {
    if (Array.isArray(value)) return value.map(replace);
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, replace(inner)]));
}

function encode(value: unknown): unknown {
    if (typeof value === 'number' && !Number.isFinite(value)) return { $n: String(value) };
    return typeof value === 'object' && value !== null ? mapValues(value, encode) : value;
}

function decode(value: unknown): unknown {
    if (typeof value !== 'object' || value === null) return value;
    if (!Object.hasOwn(value, '$n')) return mapValues(value, decode);
    const number = NON_FINITE.get((value as { $n: unknown }).$n);
    if (number === undefined) throw new TypeError('Not a formula program: unknown number.');
    return number;
}

export function encodeProgram(program: LoweredProgram): unknown {
    return encode(program);
}

type Test = (value: unknown) => boolean;

function isObject(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isList(value: unknown, test: Test): value is readonly unknown[] {
    return Array.isArray(value) && value.every((item) => test(item));
}

function isOneOf(options: readonly string[]): Test {
    return (value) => (options as readonly unknown[]).includes(value);
}

const isText: Test = (value) => typeof value === 'string';
const isNumber: Test = (value) => typeof value === 'number';
const isOptional = (value: unknown, test: Test): boolean => value === undefined || test(value);

const isBarField = isOneOf(BAR_FIELDS);
const isEmitForm = isOneOf(EMIT_FORMS);
const isUnary = isOneOf(UNARY_OPERATORS);
const isBinary = isOneOf(BINARY_OPERATORS);
/** Mọi kiểu một `input` mang được, trừ `record` có trường bên trong. */
const isPlainKind = isOneOf([
    'series',
    'number',
    'int',
    'bool',
    'string',
    'void',
    'unknown',
    'module',
    'colorSeries',
]);

const isSpan: Test = (value) =>
    isObject(value) && Number.isInteger(value.start) && Number.isInteger(value.end);

const isType: Test = (value) =>
    isObject(value) &&
    (value.kind === 'record'
        ? isObject(value.fields) && Object.values(value.fields).every(isType)
        : isPlainKind(value.kind));

const isInput: Test = (value) =>
    isObject(value) &&
    isText(value.name) &&
    isType(value.type) &&
    (value.defaultValue === null ||
        ['string', 'number', 'boolean'].includes(typeof value.defaultValue)) &&
    isOptional(value.title, isText) &&
    [value.min, value.max, value.step].every((bound) => isOptional(bound, isNumber)) &&
    isSpan(value.span);

/**
 * Một lệnh mà trình thông dịch chạy được không ném lỗi.
 *
 * Hàm dựng sẵn không có trong bản này thì từ chối, đừng để nó lặng lẽ thành khoảng
 * trống. Ít tham số hơn chữ ký thì nhận: bản sau có thể thêm tham số tuỳ chọn, và
 * chương trình đã đóng băng trước đó vẫn phải chạy.
 */
function isInstruction(value: unknown, isRegister: Test, nest: number): boolean {
    if (!isObject(value) || !isOptional(value.span, isSpan)) return false;

    const isSlots = (slots: unknown, most: number): boolean =>
        isList(slots, (slot) => slot === null || isRegister(slot)) && slots.length <= most;
    const slotsOf = (name: unknown): number =>
        FUNCTIONS.get(name as string)?.parameters.length ?? -1;

    if (value.op === OPCODES.Emit) {
        return isEmitForm(value.form) && isSlots(value.args, slotsOf(value.form));
    }
    if (value.op === OPCODES.Branch) {
        const isBody: Test = (inner) => isInstruction(inner, isRegister, nest + 1);
        return (
            nest < MAX_NEST &&
            isRegister(value.test) &&
            isList(value.consequent, isBody) &&
            isList(value.alternate, isBody)
        );
    }

    if (!isRegister(value.dest)) return false;
    switch (value.op) {
        case OPCODES.Constant:
            return isNumber(value.value);
        case OPCODES.Text:
            return isText(value.value);
        case OPCODES.Bar:
            return isBarField(value.field);
        case OPCODES.Input:
            return isText(value.name) && isRegister(value.fallback);
        case OPCODES.Unary:
            return isUnary(value.operator) && isRegister(value.operand);
        case OPCODES.Binary:
            return isBinary(value.operator) && isRegister(value.left) && isRegister(value.right);
        case OPCODES.Ref:
            return isRegister(value.source) && isRegister(value.offset);
        case OPCODES.Field:
            return isRegister(value.source) && isText(value.field);
        case OPCODES.Call:
            if (value.pure === true) return isSlots(value.args, slotsOf(value.name));
            return (
                value.pure === false &&
                isText(value.name) &&
                isSlots(value.args, Infinity) &&
                isOptional(value.argNames, (names) =>
                    isList(names, (name) => name === null || isText(name)),
                )
            );
        default:
            return false;
    }
}

function isProgram(value: unknown): boolean {
    if (!isObject(value) || value.tooDeep !== undefined) return false;

    // Quyết định bộ nhớ cấp ngay từ đầu, nên phải nằm trong trần.
    const count = value.registerCount as number;
    if (!Number.isInteger(count) || count < 0 || count > MAX_REGISTERS) return false;
    const isRegister: Test = (register) =>
        Number.isInteger(register) && (register as number) >= 0 && (register as number) < count;

    return (
        isList(value.instructions, (item) => isInstruction(item, isRegister, 0)) &&
        isList(value.inputs, isInput) &&
        isList(
            value.debugNames,
            (item) => isObject(item) && isRegister(item.register) && isText(item.name),
        )
    );
}

/**
 * Đọc lại một chương trình từ {@link encodeProgram}.
 *
 * Kiểm tới từng lệnh: chương trình qua được đây thì `run` không ném lỗi, dù dữ liệu
 * từ đâu tới. Nó có tính đúng thứ ai đó mong đợi không thì từ đây không biết được.
 *
 * @throws {TypeError} khi `raw` không phải một chương trình.
 */
export function decodeProgram(raw: unknown): LoweredProgram {
    try {
        const program = decode(raw);
        if (isProgram(program)) return program as LoweredProgram;
    } catch (error) {
        // JSON lồng sâu hàng trăm nghìn tầng làm tràn ngăn xếp: cũng là đầu vào hỏng.
        if (!(error instanceof RangeError)) throw error;
    }
    throw new TypeError('Not a formula program.');
}
