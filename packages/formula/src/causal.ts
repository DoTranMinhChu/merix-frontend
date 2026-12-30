import { OPCODES, type Instruction, type LoweredProgram } from './ir.js';
import type { ImportedProgram } from './runtime/interpreter.js';

interface Program {
    readonly lowered: LoweredProgram;
    readonly imports?: ReadonlyMap<string, ImportedProgram>;
}

/**
 * Các hàm dựng sẵn mà giá trị ở một nến còn tuỳ vào nến sau nó.
 *
 * `isLastBarOfSession` nhìn sang nến kế tiếp, và coi nến mới nhất là nến cuối phiên. Test
 * tiền tố chạy mọi hàm trong `REFERENCE`, nên hàm mới nhìn về sau sẽ làm nó đỏ.
 */
const READS_AHEAD: ReadonlySet<string> = new Set(['lastValue', 'isLastBarOfSession']);

/** Hàm cộng dồn từ nến đầu tiên được gửi: đổi nến đầu là đổi mọi giá trị. */
const RUNNING_TOTAL: ReadonlySet<string> = new Set(['cum']);

function callsAny(instructions: readonly Instruction[], names: ReadonlySet<string>): boolean {
    return instructions.some((instruction) =>
        instruction.op === OPCODES.Branch
            ? callsAny(instruction.consequent, names) || callsAny(instruction.alternate, names)
            : instruction.op === OPCODES.Call && instruction.pure && names.has(instruction.name),
    );
}

/** Công thức, hay một công thức nó gọi, có gọi hàm nào trong `names` không. */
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
 * Kết quả trên n nến đầu có bằng n phần tử đầu của kết quả trên cả dãy không.
 *
 * Đúng thì phát lại chỉ cần cắt kết quả có sẵn, khỏi chạy lại ở từng nến. Nhánh không bao
 * giờ chạy và import không ai gọi vẫn tính: thà nói `false` thừa còn hơn để lộ nến sau.
 *
 * `interval()` chỉ giữ được điều đó khi nơi chạy gửi `intervalMinutes`: thiếu thì nó đo từ hai nến
 * đầu, nên trên đúng một nến là khoảng trống.
 */
export function isCausal(program: Program): boolean {
    return !reaches(program, READS_AHEAD);
}

/**
 * Có dùng tổng cộng dồn không. Số của nó tuỳ nơi tính bắt đầu từ nến nào, nên so nó với một mức cố
 * định thì mỗi nơi, và mỗi ngày, cho một câu trả lời khác.
 */
export function hasRunningTotal(program: Program): boolean {
    return reaches(program, RUNNING_TOTAL);
}
