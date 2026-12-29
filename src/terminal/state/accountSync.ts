/**
 * Câu báo trong terminal cho từng sự kiện đồng bộ tài khoản (`SyncEvent`). Luôn nạp bằng `import()`:
 * chỉ người đã đăng nhập mới cần.
 */
import { useTranslations, type Locale } from '@core/i18n';
import { dataNames } from '../../account/names';
import type { SyncEvent } from '../../account/sync';
import type { TerminalKey } from '../i18n';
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

function keyOf(event: Shown, what: string): TerminalKey {
    if (event.type === 'storageFull' && !what) return 'accountSync.storageFullAll';
    if (event.type === 'rejected' && event.code === 'TOO_MANY_LISTS')
        return 'accountSync.tooManyLists';
    if (event.type === 'rejected' && event.code === 'STORAGE_FULL')
        return 'accountSync.accountFull';
    return `accountSync.${event.type}`;
}

export function showSyncEvent(event: SyncEvent, notices: NoticeStore, locale: Locale): void {
    if (event.type === 'synced' || event.type === 'offline') return;
    // Thẻ đang ẩn (thường là khi thẻ khác đăng nhập): thông báo sẽ tắt trước khi có người đọc.
    if (document.hidden) {
        const later = () => showSyncEvent(event, notices, locale);
        document.addEventListener('visibilitychange', later, { once: true });
        return;
    }
    const keys = 'keys' in event ? event.keys : 'key' in event ? [event.key] : [];
    const params = { what: dataNames(useTranslations(locale), keys), max: MAX_LISTS };
    const key = keyOf(event, params.what);
    // Store không gộp thông báo có nút, còn sự kiện thì lặp lại theo từng lần sửa.
    if (notices.list().some((n) => n.key === key && n.params?.what === params.what)) return;
    notices.push(
        key,
        params,
        RELOAD.has(event.type)
            ? {
                  labelKey: 'accountSync.reloadButton',
                  run: () => location.reload(),
                  keep: event.type === 'accountChanged',
              }
            : undefined,
    );
}
