/**
 * Cảnh báo đang mở, gộp theo mã. Backend chưa có endpoint đếm theo mã, nên gộp ở đây.
 */
import type { Alert } from '@core/api/admin';

export interface AlertGroup {
    code: string;
    /** Mức nặng nhất trong nhóm. */
    severity: string;
    /** Mới nhất đứng đầu. */
    alerts: Alert[];
}

const rank = (severity: string) => (severity === 'CRITICAL' || severity === 'ERROR' ? 1 : 0);

/** Lỗi đứng trước, rồi nhóm có cảnh báo mới nhất. */
export function groupAlerts(alerts: Alert[]): AlertGroup[] {
    const groups = new Map<string, AlertGroup>();
    const newestFirst = [...alerts].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    for (const a of newestFirst) {
        const g = groups.get(a.code);
        if (!g) groups.set(a.code, { code: a.code, severity: a.severity, alerts: [a] });
        else {
            g.alerts.push(a);
            if (rank(a.severity) > rank(g.severity)) g.severity = a.severity;
        }
    }
    // `sort` ổn định: trong cùng một hạng, thứ tự mới nhất trước được giữ nguyên.
    return [...groups.values()].sort((a, b) => rank(b.severity) - rank(a.severity));
}
