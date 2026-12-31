import type { Span } from '../ast.js';
import { DIAGNOSTIC_CODES, type DiagnosticCode } from '../diagnostics.js';

export interface BudgetLimits {
    /** Số bước của bộ thông dịch. */
    readonly instructions: number;
    /** Số dãy được cấp phát. */
    readonly allocations: number;
    /** Số điểm vẽ gửi về biểu đồ. */
    readonly outputPoints: number;
    readonly milliseconds: number;
    /** Số bước giữa hai lần đọc đồng hồ: đọc ở mỗi bước tốn hơn chính bước đó. */
    readonly timeCheckInterval: number;
}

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
 * Số lần một lần chạy được gọi chỉ báo ẩn, tính ở mọi độ sâu. Vì đếm chung, người gọi dùng sẵn bảy
 * lần thì biết được một chỉ báo ẩn có gọi chỉ báo ẩn khác hay không.
 */
export const MAX_SEALED_CALLS = 8;

export class BudgetExceeded extends Error {
    readonly code: DiagnosticCode;
    /** Chỉ có vị trí khi lời gọi bị từ chối nằm trong chính công thức người chạy viết. */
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
    /** Đã dừng thì mọi lời gọi sau đều ném lỗi. */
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
     * Dùng chung thì người gọi đốt sẵn một lượng rồi dò nhị phân ra đúng số lệnh của chỉ báo ẩn.
     * Đổi lại, một lần chạy tốn tới {@link MAX_SEALED_CALLS} + 1 ngân sách; đồng hồ chung vẫn chặn
     * tổng thời gian.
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
        // Chỉ báo ẩn hết bộ nhớ hay hết điểm vẽ thì cũng báo là quá số lệnh, để không lộ trần nào
        // bị chạm. Hết giờ thì giữ nguyên, vì đồng hồ là của cả lần chạy.
        const inside =
            code === DIAGNOSTIC_CODES.allocationBudget || code === DIAGNOSTIC_CODES.outputBudget;
        this.#stopped = this.#sealed && inside ? DIAGNOSTIC_CODES.instructionBudget : code;
        throw new BudgetExceeded(this.#stopped, span, detail);
    }
}
