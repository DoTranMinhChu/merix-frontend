import type { Locale } from '../../core/i18n';
import { vi, type TerminalKey } from './vi';

export type { TerminalKey } from './vi';
export { vi };

export type TerminalT = (
    key: TerminalKey,
    params?: Readonly<Record<string, string | number>>,
) => string;

/**
 * `vi` (locale mặc định) nạp ngay. `en` là chunk riêng, `loadTerminalCatalog` nạp nó trước khi gắn
 * terminal (`main.ts`), nên trang tiếng Việt không tải catalog tiếng Anh.
 */
const CATALOGS: Partial<Record<Locale, Record<TerminalKey, string>>> = { vi };

/** Nạp catalog của `locale` nếu chưa có. Tải hỏng thì promise bị từ chối và `terminalT` dùng `vi`. */
export async function loadTerminalCatalog(locale: Locale): Promise<void> {
    if (CATALOGS[locale]) return;
    CATALOGS.en = (await import('./en')).en;
}

/**
 * Hàm dịch của terminal. Tham số thiếu thì giữ nguyên `{name}` để lỗi lộ ra; chữ thiếu (phần nạp chậm
 * quên nhập `vi-panels.ts`) thì hiện khoá, không làm hỏng cả khung.
 */
export function terminalT(locale: Locale): TerminalT {
    const catalog = CATALOGS[locale] ?? vi;
    return (key, params) =>
        (catalog[key] ?? key).replace(/\{(\w+)\}/g, (m, name: string) =>
            params && name in params ? String(params[name]) : m,
        );
}
