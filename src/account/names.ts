/** Tên của dữ liệu được đồng bộ, cho người dùng đọc: không bao giờ hiện khoá `localStorage`. */
import type { Translate } from '@core/i18n';
import { LEGACY_WATCHLIST_KEY } from '../terminal/workspace/watchlists';
import { docRefOf, WATCHLISTS_STORAGE_KEY } from './units';

const MAX_NAMES = 3;

/** Khoá của phần cất dưới tên chủ (`keptKeyOf`): có mặt ở đây là khi chuỗi của nó hỏng. */
export const isKeptKey = (key: string): boolean => key.startsWith('merix.sync.kept.');

export function dataName(t: Translate, key: string): string {
    if (isKeptKey(key)) return t('account.data.kept');
    if (key === WATCHLISTS_STORAGE_KEY || key === LEGACY_WATCHLIST_KEY)
        return t('account.data.watchlists');
    const ref = docRefOf(key);
    if (!ref) return t('account.data.other');
    return ref.kind === 'drawings'
        ? t('account.data.drawings', ref.key)
        : t(`account.data.${ref.kind}`);
}

export function dataNames(t: Translate, keys: readonly string[]): string {
    const names = [...new Set(keys.map((key) => dataName(t, key)))];
    const first = names.slice(0, MAX_NAMES).join(', ');
    return names.length > MAX_NAMES
        ? t('account.data.more', first, names.length - MAX_NAMES)
        : first;
}
