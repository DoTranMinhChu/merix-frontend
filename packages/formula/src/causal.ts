import { OPCODES, type Instruction, type LoweredProgram } from './ir.js';
import type { ImportedProgram } from './runtime/interpreter.js';

interface Program {
    readonly lowered: LoweredProgram;
    readonly imports?: ReadonlyMap<string, ImportedProgram>;
}

/**
 * Các hàm mà giá trị ở một nến còn tuỳ vào nến sau nó. `isLastBarOfSession` coi nến mới nhất là nến
 * cuối phiên.
 */
const READS_AHEAD: ReadonlySet<string> = new Set(['lastValue', 'isLastBarOfSession']);

/** Đổi nến đầu tiên là đổi mọi giá trị. */
const RUNNING_TOTAL: ReadonlySet<string> = new Set(['cum']);

function callsAny(instructions: readonly Instruction[], names: ReadonlySet<string>): boolean {
    return instructions.some((instruction) =>
        instruction.op === OPCODES.Branch
            ? callsAny(instruction.consequent, names) || callsAny(instruction.alternate, names)
            : instruction.op === OPCODES.Call && instruction.pure && names.has(instruction.name),
    );
}

/** Tính cả các công thức mà nó gọi. */
function reaches(program: Program, names: ReadonlySet<string>): boolean {
    // `Set` duyệt cả phần tử thêm vào giữa chừng, và mỗi chương trình chỉ một lần dù import vòng.
    const pending = new Set([program]);
    for (const { lowered, imports } of pending) {
        if (callsAny(lowered.instructions, names)) return true;
        for (const imported of imports?.values() ?? []) pending.add(imported);
    }
    return false;
}

/**
 * Kết quả trên n nến đầu có bằng n phần tử đầu của kết quả trên cả dãy không. Nhánh không chạy và
 * import không ai gọi vẫn tính, nên có thể `false` thừa.
 *
 * `interval()` chỉ giữ được điều đó khi nơi chạy gửi `intervalMinutes`: thiếu thì trên đúng một nến
 * nó là khoảng trống.
 */
export function isCausal(program: Program): boolean {
    return !reaches(program, READS_AHEAD);
}

/** Có dùng tổng cộng dồn không: số của nó tuỳ nơi tính bắt đầu từ nến nào. */
export function hasRunningTotal(program: Program): boolean {
    return reaches(program, RUNNING_TOTAL);
}
