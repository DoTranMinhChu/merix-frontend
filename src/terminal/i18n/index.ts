import type { Locale } from '../../core/i18n';
import { en } from './en';
import { vi, type TerminalKey } from './vi';

export type { TerminalKey } from './vi';
export { en, vi };

export type TerminalT = (
    key: TerminalKey,
    params?: Readonly<Record<string, string | number>>,
) => string;

const CATALOGS: Record<Locale, Record<TerminalKey, string>> = { vi, en };

/** Hàm dịch của terminal. Tham số thiếu thì giữ nguyên `{name}` để lỗi lộ ra. */
export function terminalT(locale: Locale): TerminalT {
    const catalog = CATALOGS[locale] ?? CATALOGS.vi;
    return (key, params) =>
        catalog[key].replace(/\{(\w+)\}/g, (m, name: string) =>
            params && name in params ? String(params[name]) : m,
        );
}
