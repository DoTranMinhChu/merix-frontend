/**
 * Tự làm mới sau lần nạp dữ liệu ngày: hỏi `refreshedAt` của trạng thái dữ liệu mỗi `intervalMs`
 * khi trang đang hiện. Lần trả lời đầu chỉ được ghi nhớ; mốc mới (khác `null`) thì gọi `onNewData`
 * một lần. So `refreshedAt` chứ không so ngày nến cuối của từng ô: mã bị tạm ngừng giao dịch có ngày
 * nến cuối cũ mãi, so ngày sẽ nạp lại mỗi lượt hỏi.
 */

/** Quay lại trang hay có mạng lại mà lần hỏi trước đã cũ hơn chừng này thì hỏi ngay. */
const STALE_MS = 60_000;

export function createFreshnessWatch(opts: {
    fetchStatus(): Promise<{ refreshedAt: string | null }>;
    onNewData(): void;
    intervalMs?: number;
    doc?: Document;
    win?: Window;
}): { dispose(): void } {
    const doc = opts.doc ?? document;
    const win = opts.win ?? window;
    let seen: string | null = null;
    let answered = false;
    let askedAt = -Infinity;
    let asking = false;
    let dead = false;

    const ask = async () => {
        if (dead || asking || doc.visibilityState !== 'visible') return;
        asking = true;
        askedAt = Date.now();
        try {
            const { refreshedAt } = await opts.fetchStatus();
            if (dead) return;
            if (answered && refreshedAt !== null && refreshedAt !== seen) opts.onNewData();
            if (!answered || refreshedAt !== null) seen = refreshedAt;
            answered = true;
        } catch {
            // Lỗi mạng hay backend: im, chờ lượt sau.
        } finally {
            asking = false;
        }
    };
    const soon = () => {
        if (Date.now() - askedAt > STALE_MS) void ask();
    };
    const timer = setInterval(() => void ask(), opts.intervalMs ?? 300_000);
    doc.addEventListener('visibilitychange', soon);
    win.addEventListener('online', soon);
    void ask();
    return {
        dispose() {
            dead = true;
            clearInterval(timer);
            doc.removeEventListener('visibilitychange', soon);
            win.removeEventListener('online', soon);
        },
    };
}
