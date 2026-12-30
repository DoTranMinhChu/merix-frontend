/**
 * Dựa trên broker_intelligence `frontend/src/i18n/drawing-name.ts` (`750b1eb`); đã sửa: đọc
 * catalog terminal (`terminalT`), `locale` theo kiểu `Locale` của MERIX.
 *
 * What a drawing is called in panels and menus.
 *
 * A few kinds have a name of their own (`drawing.fib` says "Fibonacci
 * retracement" where the tool says "Fibonacci"); every other kind goes by the
 * name of the tool that drew it. Without that fallback most annotations and
 * patterns showed their raw key — "drawing.note" — at the top of their own
 * properties panel.
 */
import type { Locale } from '@core/i18n';
import { terminalT, vi, type TerminalKey } from '../i18n';
import '../i18n/vi-panels';

export function drawingName(kind: string, locale: Locale): string {
    const own = `drawing.${kind}`;
    const key = (own in vi ? own : `tool.${kind}`) as TerminalKey;
    return terminalT(locale)(key);
}
