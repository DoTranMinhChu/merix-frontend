/** Chữ của một dòng trong sổ ghi. */
import type { AuditEntry } from '@core/api/protected';
import type { PageTranslate } from '@core/i18n/page';

const ACTIONS = [
    'PUBLISH',
    'LISTING_CHANGED',
    'REMOVAL_CHANGED',
    'SOURCE_READ',
    'RUN_SUMMARY',
    'SWEEP_SUSPECTED',
] as const;
const VALUES = ['OPEN', 'PROTECTED', 'LISTED', 'UNLISTED', 'REMOVED', 'RESTORED'] as const;
const FIELDS = [
    'visibility',
    'state',
    'reason',
    'runs',
    'newParams',
    'refused',
    'scans',
    'tests',
    'newParamsInAMinute',
] as const;

const known = <T extends string>(list: readonly T[], value: unknown): value is T =>
    (list as readonly unknown[]).includes(value);

/** Hành động lạ (backend mới hơn trang) giữ mã gốc: sổ không được giấu dòng nào. */
export function actionLabel(t: PageTranslate, action: string): string {
    return known(ACTIONS, action) ? t(`admin.protected.action.${action}`) : action;
}

/** Dòng tổng kết lượt chạy không có tên là của khách; dòng khác không có tên là do máy chủ. */
export function actorLabel(t: PageTranslate, entry: AuditEntry): string {
    if (entry.actor) return `@${entry.actor}`;
    const guests = entry.action === 'RUN_SUMMARY' || entry.action === 'SWEEP_SUSPECTED';
    return t(guests ? 'admin.protected.guests' : 'admin.protected.server');
}

/** `Tên: giá trị` mỗi trường một dòng. Phiên bản đã có cột riêng. */
export function detailLines(t: PageTranslate, entry: AuditEntry): string[] {
    return Object.entries(entry.detail ?? {})
        .filter(([field]) => field !== 'version')
        .map(([field, value]) => {
            const name = known(FIELDS, field) ? t(`admin.protected.field.${field}`) : field;
            const text = known(VALUES, value)
                ? t(`admin.protected.value.${value}`)
                : typeof value === 'string'
                  ? value
                  : JSON.stringify(value);
            return `${name}: ${text}`;
        });
}
