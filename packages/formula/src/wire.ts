import type { LoweredProgram } from './ir.js';
import { MAX_REGISTERS } from './lower.js';

/**
 * Bằng `version` trong `package.json` của gói này (có test khớp).
 *
 * Lưu kèm mỗi chương trình đã đóng băng, để biết nó do bản biên dịch nào làm ra.
 */
export const COMPILER_VERSION = '0.1.0';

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

function isObjectList(value: unknown): boolean {
    return Array.isArray(value) && value.every((item) => typeof item === 'object' && item !== null);
}

/**
 * Đọc lại một chương trình từ {@link encodeProgram}.
 *
 * Kiểm khung ngoài, không kiểm từng lệnh: dữ liệu là của chính máy chủ này, và
 * trình thông dịch coi lệnh lạ hay thanh ghi ngoài phạm vi là vắng mặt. Riêng
 * `registerCount` quyết định bộ nhớ cấp ngay từ đầu nên phải nằm trong trần.
 *
 * @throws {TypeError} khi `raw` không phải một chương trình.
 */
export function decodeProgram(raw: unknown): LoweredProgram {
    const program = decode(raw) as Partial<LoweredProgram> | null | undefined;
    if (
        typeof program !== 'object' ||
        program === null ||
        !isObjectList(program.instructions) ||
        !isObjectList(program.inputs) ||
        !isObjectList(program.debugNames) ||
        !Number.isInteger(program.registerCount) ||
        program.registerCount! < 0 ||
        program.registerCount! > MAX_REGISTERS
    ) {
        throw new TypeError('Not a formula program.');
    }
    return program as LoweredProgram;
}
