/**
 * Câu báo trong terminal cho từng sự kiện đồng bộ tài khoản (`SyncEvent`). Luôn nạp bằng `import()`:
 * chỉ người đã đăng nhập mới cần. Mọi câu đều nói về dữ liệu của người dùng, nên ở lại tới khi đóng.
 */
import { useTranslations, type Locale } from '@core/i18n';
import { reloadPage } from '../../account/boot';
import { dataNames, isKeptKey } from '../../account/names';
import type { SyncEvent } from '../../account/sync';
import { accountSyncText, type AccountSyncKey } from '../i18n/accountSync';
import { MAX_LISTS } from '../workspace/watchlists';
import type { NoticeStore } from './notices';

type Shown = Exclude<SyncEvent, { type: 'synced' | 'offline' }>;

/** Các sự kiện mà tải lại trang là việc phải làm. */
const RELOAD: ReadonlySet<SyncEvent['type']> = new Set([
    'late',
    'lateEdit',
    'dropped',
    'accountChanged',
    'newerVersion',
]);
/** Mã từ chối có câu riêng; mã khác dùng câu chung `rejected`. */
const REFUSED = new Map<string, AccountSyncKey>([
    ['TOO_MANY_LISTS', 'tooManyLists'],
    ['TOO_MANY_DOCUMENTS', 'accountFull'],
    ['STORAGE_FULL', 'accountFull'],
]);

function textKeyOf(event: Shown, keys: readonly string[]): AccountSyncKey {
    if (event.type === 'storageFull' && !keys.length) return 'storageFullAll';
    return (event.type === 'rejected' && REFUSED.get(event.code)) || event.type;
}

/** Thông báo của từng câu và các khoá nó đang nêu tên. */
const shown = new WeakMap<NoticeStore, Map<AccountSyncKey, { id: number; keys: Set<string> }>>();

export function showSyncEvent(event: SyncEvent, notices: NoticeStore, locale: Locale): void {
    if (event.type === 'synced' || event.type === 'offline') return;
    // Thẻ đang ẩn (thường là khi thẻ khác đăng nhập): đợi tới lúc có người đọc.
    if (document.hidden) {
        const later = () => showSyncEvent(event, notices, locale);
        document.addEventListener('visibilitychange', later, { once: true });
        return;
    }
    const keys = 'keys' in event ? event.keys : 'key' in event ? [event.key] : [];
    if (event.type === 'conflict') {
        const replaced = keys.filter((key) => !isKeptKey(key));
        if (replaced.length < keys.length)
            say('keptDamaged', keys.filter(isKeptKey), event, notices, locale);
        if (replaced.length) say('conflict', replaced, event, notices, locale);
    } else say(textKeyOf(event, keys), keys, event, notices, locale);
}

function say(
    textKey: AccountSyncKey,
    keys: readonly string[],
    event: Shown,
    notices: NoticeStore,
    locale: Locale,
): void {
    const open = shown.get(notices) ?? new Map();
    shown.set(notices, open);
    // Sự kiện lặp lại theo từng lần sửa: tên mới vào chung thông báo đang hiện, không chồng thêm.
    const last = open.get(textKey);
    const onScreen = last && notices.list().some((n) => n.id === last.id);
    const all = new Set([...(onScreen ? last.keys : []), ...keys]);
    if (onScreen && all.size === last.keys.size) return;
    if (onScreen) notices.dismiss(last.id);
    const what = dataNames(useTranslations(locale), [...all]);
    const id = notices.show(
        accountSyncText(locale, textKey, { what, max: MAX_LISTS }),
        RELOAD.has(event.type) ? { labelKey: 'notice.reload', run: reloadPage } : undefined,
        event.type !== 'accountChanged',
    );
    open.set(textKey, { id, keys: all });
}
