/**
 * Vài loại có tên riêng (`drawing.fib` là "Fibonacci retracement", còn công cụ là "Fibonacci");
 * loại khác lấy tên công cụ vẽ ra nó. Thiếu lối lui này thì chúng hiện khoá thô.
 */
import type { Locale } from '@core/i18n';
import { terminalT, vi, type TerminalKey } from '../i18n';
import '../i18n/vi-panels';

export function drawingName(kind: string, locale: Locale): string {
    const own = `drawing.${kind}`;
    const key = (own in vi ? own : `tool.${kind}`) as TerminalKey;
    return terminalT(locale)(key);
}
