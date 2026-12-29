/** Script của `/account`: trạng thái đồng bộ và các bản cũ giữ trong `merix.localBackup`. */
import { clientTranslations, type Locale, type Translate } from '@core/i18n';
import { intlTag } from '@core/i18n/format';
import { download } from '../terminal/watchlist/io';
import { browserStorage } from '../terminal/workspace/watchlists';
import { LOCAL_BACKUP_KEY, SYNC_EVENT } from './announce';
import { accountReady, signedInUserId } from './boot';
import { isRecord, parseJson } from './meta';
import { dataName } from './names';
import type { SyncStatus } from './sync';

export function syncStatusText(s: SyncStatus, t: Translate): string {
    if (s.state === 'offline') return t('account.syncOffline');
    if (s.state === 'signedOut') return t('account.syncSignedOut');
    // Không còn gì để gửi mà vẫn chờ: máy này chưa nhận được hết (kho đầy, phiên bản mới hơn).
    if (s.state === 'pending')
        return s.dirty > 0 ? t('account.syncPending', s.dirty) : t('account.syncBehind');
    if (!s.lastSyncAt) return '';
    const time = new Date(s.lastSyncAt).toLocaleTimeString(intlTag(t.locale), {
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
    });
    return t('account.syncIdle', time);
}

export function backupFileName(locale: Locale, date: Date): string {
    const two = (n: number) => String(n).padStart(2, '0');
    const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
    return `${locale === 'vi' ? 'merix-ban-sao' : 'merix-backup'}-${day}.json`;
}

/** Bản của người khác trên cùng trình duyệt thì không hiện, không tải, không xoá. */
export const isOwnBackup = (entry: { owner?: number }, userId: number | null): boolean =>
    entry.owner === undefined || entry.owner === userId;

type BackupEntry = { key: string; value: string; savedAt: string; owner?: number };

/** Mọi mục đang lưu, kể cả mục hỏng; null khi cả khoá không đọc được. */
function readEntries(raw: string | null): unknown[] | null {
    if (raw === null) return [];
    const data = parseJson(raw);
    return isRecord(data) && data.version === 1 && Array.isArray(data.entries)
        ? data.entries
        : null;
}

const isEntry = (e: unknown): e is BackupEntry =>
    isRecord(e) && typeof e.key === 'string' && typeof e.value === 'string';

const t = clientTranslations();
const find = <T extends HTMLElement = HTMLElement>(name: string) =>
    document.querySelector<T>(`[data-${name}]`);

function mountStatus(el: HTMLElement): void {
    void import('./sync')
        .then(({ status }) => {
            const show = () => {
                const text = syncStatusText(status(), t);
                // Vùng `status`: ghi lại chữ cũ thì trình đọc màn hình đọc lại.
                if (el.textContent !== text) el.textContent = text;
            };
            // Trước khi lượt kéo đầu xong, giờ đang lưu là của lần trước: chưa hiện.
            window.addEventListener(SYNC_EVENT, show);
            return accountReady().then(show);
        })
        .catch((error: unknown) => console.warn('sync state not shown', error));
}

function mountBackup(block: HTMLElement): void {
    const list = find('backup-list')!;
    const save = find<HTMLButtonElement>('backup-download')!;
    const remove = find<HTMLButtonElement>('backup-delete')!;
    const storage = browserStorage();
    const read = () => {
        try {
            return storage?.getItem(LOCAL_BACKUP_KEY) ?? null;
        } catch {
            return null;
        }
    };
    let raw: string | null | undefined;
    let mine: BackupEntry[] = [];

    const disarm = () => {
        delete remove.dataset.armed;
        remove.textContent = t('account.backupDelete');
    };
    const row = (text: string) => {
        const item = document.createElement('li');
        item.textContent = text;
        return item;
    };
    const describe = ({ key, savedAt }: BackupEntry) => {
        const at = new Date(savedAt);
        const when = Number.isNaN(at.getTime())
            ? ''
            : `: ${at.toLocaleString(intlTag(t.locale), { dateStyle: 'medium', timeStyle: 'short', hourCycle: 'h23' })}`;
        return row(dataName(t, key) + when);
    };
    const show = () => {
        const now = read();
        if (now === raw) return;
        raw = now;
        const entries = readEntries(raw);
        const user = signedInUserId();
        mine = (entries ?? []).filter(isEntry).filter((e) => isOwnBackup(e, user));
        list.replaceChildren(
            ...(entries ? mine.map(describe) : [row(t('account.backupUnreadable'))]),
        );
        save.hidden = entries === null;
        block.hidden = entries !== null && !mine.length;
        disarm();
    };

    save.addEventListener('click', () =>
        download(
            backupFileName(t.locale, new Date()),
            JSON.stringify({ version: 1, entries: mine }, null, 2),
            'application/json',
        ),
    );
    remove.addEventListener('blur', disarm);
    remove.addEventListener('click', () => {
        if (!remove.dataset.armed) {
            remove.dataset.armed = 'true';
            remove.textContent = t('account.backupDeleteConfirm');
            return;
        }
        // Chỉ xoá những gì đang hiện: đồng bộ hay thẻ khác có thể vừa thêm bản mới.
        const listed = new Set(mine.map((e) => JSON.stringify(e)));
        const rest = readEntries(read())?.filter((e) => !listed.has(JSON.stringify(e)));
        if (rest?.length)
            storage?.setItem(LOCAL_BACKUP_KEY, JSON.stringify({ version: 1, entries: rest }));
        else storage?.removeItem(LOCAL_BACKUP_KEY);
        show();
        // Nút vừa bấm biến mất cùng khối: tiêu điểm không được rơi xuống `<body>`.
        if (block.hidden) document.getElementById('main-content')?.focus();
    });

    show();
    window.addEventListener(SYNC_EVENT, show);
    window.addEventListener('storage', show);
    void accountReady().then(show);
}

const status = find('sync-status');
if (status) mountStatus(status);
const backup = find('local-backup');
if (backup) mountBackup(backup);
