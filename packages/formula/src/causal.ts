import { OPCODES, type Instruction, type LoweredProgram } from './ir.js';
import type { ImportedProgram } from './runtime/interpreter.js';

/**
 * Các hàm dựng sẵn mà giá trị ở một nến còn tuỳ vào nến sau nó.
 *
 * `isLastBarOfSession` nhìn sang nến kế tiếp, và coi nến mới nhất là nến cuối phiên. Test
 * tiền tố chạy mọi hàm trong `REFERENCE`, nên hàm mới nhìn về sau sẽ làm nó đỏ.
 */
const READS_AHEAD: ReadonlySet<string> = new Set(['lastValue', 'isLastBarOfSession']);

function readsAhead(instructions: readonly Instruction[]): boolean {
    return instructions.some((instruction) =>
        instruction.op === OPCODES.Branch
            ? readsAhead(instruction.consequent) || readsAhead(instruction.alternate)
            : instruction.op === OPCODES.Call &&
              instruction.pure &&
              READS_AHEAD.has(instruction.name),
    );
}

/**
 * Kết quả trên n nến đầu có bằng n phần tử đầu của kết quả trên cả dãy không.
 *
 * Đúng thì phát lại chỉ cần cắt kết quả có sẵn, khỏi chạy lại ở từng nến. Nhánh không bao
 * giờ chạy và import không ai gọi vẫn tính: thà nói `false` thừa còn hơn để lộ nến sau.
 *
 * Ngoại lệ: `interval()` trên đúng một nến là khoảng trống, vì nó đo từ hai nến đầu. Chỉ phát
 * lại đứng ở nến đầu tiên mới gặp, và nơi chạy gửi `intervalMinutes` thì không còn.
 */
export function isCausal(program: {
    readonly lowered: LoweredProgram;
    readonly imports?: ReadonlyMap<string, ImportedProgram>;
}): boolean {
    // `Set` duyệt cả phần tử thêm vào giữa chừng, và mỗi chương trình chỉ một lần dù import vòng.
    const pending = new Set([program]);
    for (const { lowered, imports } of pending) {
        if (readsAhead(lowered.instructions)) return false;
        for (const imported of imports?.values() ?? []) pending.add(imported);
    }
    return true;
}
