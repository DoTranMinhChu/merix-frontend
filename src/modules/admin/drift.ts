/** Kết quả của `CHECK_M0_DRIFT` thành vài dòng chữ: mỗi tháng, các ô cùng kết quả nằm chung một dòng. */
import type { Locale } from '@core/i18n';
import { codeName } from './labels';

interface Cell {
    cell: string;
    variant: string;
    status: string;
    notScoredReason: string | null;
}

/** `stats` là JSON tự do và của mọi loại job: không đúng dạng thì không có dòng nào. */
export function driftLines(locale: Locale, stats: Record<string, unknown> | null): string[] {
    const checked = Array.isArray(stats?.checked) ? stats.checked : [];
    return checked.flatMap((m: { month?: unknown; cells?: unknown } | null) => {
        if (typeof m?.month !== 'string' || !Array.isArray(m.cells)) return [];
        const groups = new Map<string, string[]>();
        for (const c of m.cells as Cell[]) {
            const reason = c.notScoredReason
                ? ` (${codeName(locale, 'driftResult', c.notScoredReason)})`
                : '';
            const head = `${codeName(locale, 'driftVariant', c.variant)}: ${codeName(locale, 'driftResult', c.status)}${reason}`;
            groups.set(head, [...(groups.get(head) ?? []), codeName(locale, 'driftCell', c.cell)]);
        }
        const month = `${m.month.slice(5, 7)}/${m.month.slice(0, 4)}`;
        return [...groups].map(([head, cells]) => `${month} · ${head}: ${cells.join(', ')}`);
    });
}
