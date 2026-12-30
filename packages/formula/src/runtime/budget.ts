import type { Span } from '../ast.js';
import { DIAGNOSTIC_CODES, type DiagnosticCode } from '../diagnostics.js';

export interface BudgetLimits {
    /** Interpreter steps. Bounds a loop that never ends. */
    readonly instructions: number;
    /** Series allocated. Bounds memory, which instructions alone do not. */
    readonly allocations: number;
    /** Points plotted. Bounds what crosses the wire back to the chart. */
    readonly outputPoints: number;
    /** Wall clock. The backstop for everything the other three do not model. */
    readonly milliseconds: number;
    /**
     * How many instructions between clock readings.
     *
     * Reading the clock on every instruction costs more than the instruction
     * does. A thousand steps between readings keeps the overhead invisible and
     * still stops a runaway inside a millisecond or two.
     */
    readonly timeCheckInterval: number;
}

/**
 * What a formula gets.
 *
 * Sized so that a real indicator — a few dozen series over several thousand
 * bars — never notices, and an accident or an attack stops in well under a
 * second. These are per-run, and a scan running a thousand of them gets its
 * own limits a level up.
 */
export const DEFAULT_LIMITS: BudgetLimits = {
    instructions: 50_000_000,
    allocations: 512,
    outputPoints: 2_000_000,
    milliseconds: 5_000,
    timeCheckInterval: 1_024,
};

export interface BudgetStats {
    readonly instructions: number;
    readonly allocations: number;
    readonly outputPoints: number;
}

/**
 * Số lần một lần chạy được gọi chỉ báo ẩn, tính ở mọi độ sâu.
 *
 * Mỗi lời gọi là một lần dò: không có trần thì một công thức thử được cả dải tham số.
 * Vì đếm chung, người gọi dùng sẵn bảy lần thì biết được một chỉ báo ẩn có gọi chỉ báo ẩn
 * khác hay không: chấp nhận, vì mỗi lần dò tốn một bộ tham số của hạn mức ngày.
 */
export const MAX_SEALED_CALLS = 8;

/**
 * Thrown when a formula exceeds what it was given.
 *
 * Carries a diagnostic code rather than a message, since that code is all a
 * client of a protected indicator is ever told.
 */
export class BudgetExceeded extends Error {
    readonly code: DiagnosticCode;
    /** Chỉ lời gọi bị từ chối trong chính công thức người chạy viết mới có vị trí. */
    readonly span: Span;

    /** Phần ghép vào câu lỗi, như `name` của `diagnostic`. */
    readonly detail: string;

    constructor(code: DiagnosticCode, span: Span = { start: 0, end: 0 }, detail = '') {
        super(`Budget exceeded: ${code}`);
        this.name = 'BudgetExceeded';
        this.code = code;
        this.span = span;
        this.detail = detail;
    }
}

/**
 * The meter a running formula is charged against.
 *
 * Checked inside the interpreter loop rather than by the host, because a host
 * timeout can only kill a worker after the fact — and killing a worker loses
 * every other formula sharing it. Stopping here costs one comparison.
 */
export class Budget {
    readonly #limits: BudgetLimits;
    readonly #now: () => number;
    readonly #started: number;
    #instructions = 0;
    #allocations = 0;
    #outputPoints = 0;
    /** Một ô chung cho cả lần chạy, kể cả các ngân sách từ {@link forSealed}. */
    readonly #sealedCalls: { count: number };
    readonly #sealed: boolean;
    #nextTimeCheck: number;
    /** Once stopped, always stopped: unwinding must not be able to resume. */
    #stopped: DiagnosticCode | null = null;

    constructor(limits: BudgetLimits, now: () => number, caller?: Budget) {
        this.#limits = limits;
        this.#now = now;
        this.#started = caller === undefined ? now() : caller.#started;
        this.#sealedCalls = caller === undefined ? { count: 0 } : caller.#sealedCalls;
        this.#sealed = caller !== undefined;
        this.#nextTimeCheck = Math.max(1, limits.timeCheckInterval);
    }

    /**
     * Ngân sách riêng cho một lời gọi vào chỉ báo ẩn: cùng trần, cùng đồng hồ, đếm lại từ 0.
     *
     * Dùng chung thì người gọi đốt sẵn một lượng rồi xem chạy được hay không, dò nhị phân ra
     * đúng số lệnh của chỉ báo ẩn, và từ đó ra độ dài các cửa sổ của nó. Đổi lại, một lần chạy
     * tốn tới {@link MAX_SEALED_CALLS} + 1 ngân sách; đồng hồ chung vẫn chặn tổng thời gian.
     */
    forSealed(): Budget {
        return new Budget(this.#limits, this.#now, this);
    }

    step(count = 1): void {
        this.#guard();
        this.#instructions += count;
        if (this.#instructions > this.#limits.instructions) {
            this.stop(DIAGNOSTIC_CODES.instructionBudget);
        }
        if (this.#instructions >= this.#nextTimeCheck) {
            this.#nextTimeCheck = this.#instructions + Math.max(1, this.#limits.timeCheckInterval);
            if (this.#now() - this.#started > this.#limits.milliseconds) {
                this.stop(DIAGNOSTIC_CODES.timeBudget);
            }
        }
    }

    allocate(count = 1): void {
        this.#guard();
        this.#allocations += count;
        if (this.#allocations > this.#limits.allocations) {
            this.stop(DIAGNOSTIC_CODES.allocationBudget);
        }
    }

    emit(points: number): void {
        this.#guard();
        this.#outputPoints += points;
        if (this.#outputPoints > this.#limits.outputPoints) {
            this.stop(DIAGNOSTIC_CODES.outputBudget);
        }
    }

    sealedCall(span?: Span): void {
        this.#guard();
        this.#sealedCalls.count += 1;
        if (this.#sealedCalls.count > MAX_SEALED_CALLS) {
            this.stop(DIAGNOSTIC_CODES.protectedCalls, span);
        }
    }

    stats(): BudgetStats {
        return {
            instructions: this.#instructions,
            allocations: this.#allocations,
            outputPoints: this.#outputPoints,
        };
    }

    #guard(): void {
        if (this.#stopped !== null) throw new BudgetExceeded(this.#stopped);
    }

    stop(code: DiagnosticCode, span?: Span, detail?: string): never {
        // Chỉ báo ẩn hết bộ nhớ hay hết điểm vẽ thì chỉ nói "chạy quá lâu": trần nào là chuyện
        // bên trong nó. Hết giờ thì giữ nguyên, vì đồng hồ là của cả lần chạy.
        const inside =
            code === DIAGNOSTIC_CODES.allocationBudget || code === DIAGNOSTIC_CODES.outputBudget;
        this.#stopped = this.#sealed && inside ? DIAGNOSTIC_CODES.instructionBudget : code;
        throw new BudgetExceeded(this.#stopped, span, detail);
    }
}
