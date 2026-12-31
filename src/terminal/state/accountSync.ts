/**
 * Câu báo trong terminal cho từng sự kiện đồng bộ tài khoản (`SyncEvent`). Luôn nạp bằng `import()`:
 * chỉ người đã đăng nhập mới cần. Mọi câu đều nói về dữ liệu của người dùng, nên ở lại tới khi đóng
 * hay tới khi hết đúng (`SOLVED`); riêng `late` tự tắt vì không mất gì.
 */
import type { Locale } from '@core/i18n';
import { reloadPage } from '../../account/boot';
import { accountTranslations } from '../../account/i18n';
import { dataNames, isKeptKey } from '../../account/names';
import type { SyncEvent } from '../../account/sync';
import { docRefOf } from '../../account/units';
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
/** Hết đúng khi có `synced`: lúc đó không còn gì chờ gửi hay chờ lấy về. */
const SOLVED: readonly AccountSyncKey[] = [
    'signedOut',
    'storageFull',
    'storageFullAll',
    'backupFailed',
    'tooLarge',
    'tooManyLists',
    'accountFull',
    'rejected',
];

function textKeyOf(event: Shown, keys: readonly string[]): AccountSyncKey {
    if (event.type === 'storageFull' && !keys.length) return 'storageFullAll';
    return (event.type === 'rejected' && REFUSED.get(event.code)) || event.type;
}

/** Thông báo của từng câu và các khoá nó đang nêu tên. */
const shown = new WeakMap<NoticeStore, Map<AccountSyncKey, { id: number; keys: Set<string> }>>();

export function showSyncEvent(event: SyncEvent, notices: NoticeStore, locale: Locale): void {
    if (event.type === 'offline') return;
    // Thẻ đang ẩn (thường là khi thẻ khác đăng nhập): đợi tới lúc có người đọc. `synced` cũng đợi, để
    // đóng được câu báo tới trước nó.
    if (document.hidden) {
        const later = () => showSyncEvent(event, notices, locale);
        document.addEventListener('visibilitychange', later, { once: true });
        return;
    }
    const open = shown.get(notices);
    // Trang phải tải lại: không câu nào khác còn đáng đọc.
    if (open?.has('accountChanged')) return;
    if (event.type === 'synced') {
        for (const key of SOLVED) if (open?.has(key)) notices.dismiss(open.get(key)!.id);
        return;
    }
    if (event.type === 'accountChanged') for (const { id } of notices.list()) notices.dismiss(id);
    const keys = 'keys' in event ? event.keys : 'key' in event ? [event.key] : [];
    if (event.type === 'conflict') {
        const isDraft = (key: string) => docRefOf(key)?.kind === 'customIndicators';
        const isDrawing = (key: string) => docRefOf(key)?.kind === 'drawings';
        const parts: [AccountSyncKey, string[]][] = [
            ['keptDamaged', keys.filter(isKeptKey)],
            // Nháp thì hai bản cùng ở lại (`splitConflict`), không bản nào bị thay.
            ['draftConflict', keys.filter(isDraft)],
            // Hình thì hai bản được gộp, không có bản sao.
            ['conflict', keys.filter(isDrawing)],
            [
                'conflictCopied',
                keys.filter((key) => !isKeptKey(key) && !isDraft(key) && !isDrawing(key)),
            ],
        ];
        for (const [textKey, its] of parts)
            if (its.length) say(textKey, its, event, notices, locale);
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
    const what = dataNames(accountTranslations(locale), [...all]);
    const id = notices.show(
        accountSyncText(locale, textKey, { what, max: MAX_LISTS }),
        RELOAD.has(event.type) ? { labelKey: 'notice.reload', run: reloadPage } : undefined,
        event.type !== 'accountChanged',
        event.type !== 'late',
    );
    open.set(textKey, { id, keys: all });
}
