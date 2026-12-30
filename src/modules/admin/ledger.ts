/** Chữ của một dòng trong sổ ghi. */
import type { AuditEntry } from '@core/api/protected';
import type { Locale } from '@core/i18n';
import { communityCatalog, communityT, type CommunityKey } from '@core/i18n/community';
import { usePageTranslations } from '@core/i18n/page';

const ACTIONS = [
    'PUBLISH',
    'LISTING_CHANGED',
    // Chỉ có trong dòng cũ: nay việc gỡ là một quyết định kiểm duyệt.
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
const ROLES = ['user', 'moderator', 'admin'] as const;
/** Nơi có chữ cho giá trị của từng trường mà phần cộng đồng ghi. */
const COMMUNITY_VALUES: Record<string, string> = {
    action: 'moderation.did',
    targetKind: 'moderation.target',
    rule: 'rule',
    state: 'ledger.state',
};

const known = <T extends string>(list: readonly T[], value: unknown): value is T =>
    (list as readonly unknown[]).includes(value);

const communityText = (locale: Locale, key: string): string | null =>
    Object.hasOwn(communityCatalog[locale], key) ? communityT(locale)(key as CommunityKey) : null;

/** Hành động lạ (backend mới hơn trang) giữ mã gốc: sổ không được giấu dòng nào. */
export function actionLabel(locale: Locale, action: string): string {
    return known(ACTIONS, action)
        ? usePageTranslations(locale)(`admin.protected.action.${action}`)
        : (communityText(locale, `ledger.${action}`) ?? action);
}

/** Dòng tổng kết lượt chạy không có tên là của khách; dòng khác không có tên là do máy chủ. */
export function actorLabel(locale: Locale, entry: AuditEntry): string {
    if (entry.actor) return `@${entry.actor}`;
    const guests = entry.action === 'RUN_SUMMARY' || entry.action === 'SWEEP_SUSPECTED';
    return usePageTranslations(locale)(
        guests ? 'admin.protected.guests' : 'admin.protected.server',
    );
}

function valueText(locale: Locale, field: string, value: unknown): string {
    if (typeof value !== 'string') return JSON.stringify(value);
    // Chữ người ta gõ: giữ nguyên, kể cả khi trùng một mã.
    if (field === 'reason' || field === 'note') return value;
    const t = usePageTranslations(locale);
    if (known(VALUES, value)) return t(`admin.protected.value.${value}`);
    if (['from', 'to', 'actorRole'].includes(field) && known(ROLES, value))
        return t(`admin.users.role.${value}`);
    return communityText(locale, `${COMMUNITY_VALUES[field]}.${value}`) ?? value;
}

/** `Tên: giá trị` mỗi trường một dòng. Phiên bản đã có cột riêng. */
export function detailLines(locale: Locale, entry: AuditEntry): string[] {
    return (
        Object.entries(entry.detail ?? {})
            // Quyết định nào cũng ghi `note`, kể cả khi trống.
            .filter(([field, value]) => field !== 'version' && value !== '')
            .map(([field, value]) => {
                const name = known(FIELDS, field)
                    ? usePageTranslations(locale)(`admin.protected.field.${field}`)
                    : (communityText(locale, `ledger.field.${field}`) ?? field);
                return `${name}: ${valueText(locale, field, value)}`;
            })
    );
}
