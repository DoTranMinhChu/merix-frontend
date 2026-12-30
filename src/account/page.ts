/** Script của `/account`: trạng thái đồng bộ và các bản cũ giữ trong `merix.localBackup`. */
import { clientTranslations, type Locale } from '@core/i18n';
import { intlTag } from '@core/i18n/format';
import { usePageTranslations, type PageTranslate } from '@core/i18n/page';
import { download } from '../terminal/watchlist/io';
import { browserStorage } from '../terminal/workspace/watchlists';
import { LOCAL_BACKUP_KEY, SYNC_EVENT, SYNC_META_KEY } from './announce';
import { backupEntries, type BackupEntry } from './backup';
import { accountReady, signedInUserId } from './boot';
import { accountTranslations } from './i18n';
import { isRecord, parseJson, readMeta } from './meta';
import { dataName } from './names';
import type { SyncStatus } from './sync';

const storage = browserStorage();
function read(key: string): string | null {
    try {
        return storage?.getItem(key) ?? null;
    } catch {
        return null;
    }
}

/** Số thay đổi (nằm trong `dirty`) mà tài khoản không nhận. `held` thì khác: nó chờ lượt kéo sau. */
function refusedCount(): number {
    const meta = readMeta(read(SYNC_META_KEY));
    if (!meta) return 0;
    return [...Object.values(meta.docs), ...Object.values(meta.lists)].filter(
        (e) => e.dirty && e.error && e.error !== 'held',
    ).length;
}

export function syncStatusText(s: SyncStatus, t: PageTranslate, refused = 0): string {
    if (s.state === 'offline') return t('account.syncOffline');
    if (s.state === 'signedOut') return t('account.syncSignedOut');
    if (s.state === 'pending') {
        const waiting = s.dirty - refused;
        const parts = [
            waiting > 0 && t('account.syncPending', waiting),
            refused > 0 && t('account.syncRefused', refused),
        ].filter(Boolean);
        // Không còn gì để gửi mà vẫn chờ: máy này chưa nhận được hết (kho đầy, phiên bản mới hơn).
        return parts.join(' ') || t('account.syncBehind');
    }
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

/** Mọi mục đang lưu, kể cả mục hỏng; null khi cả khoá không đọc được. */
function readEntries(raw: string | null): unknown[] | null {
    if (raw === null) return [];
    const data = parseJson(raw);
    return isRecord(data) && data.version === 1 && Array.isArray(data.entries)
        ? data.entries
        : null;
}

/** Phiên bản MERIX mới hơn đã ghi: đọc không được nhưng không hỏng, nên không được xoá. */
function isNewer(raw: string | null): boolean {
    const data = parseJson(raw);
    return isRecord(data) && typeof data.version === 'number' && data.version > 1;
}

const t = usePageTranslations(clientTranslations().locale);
const find = <T extends HTMLElement = HTMLElement>(name: string) =>
    document.querySelector<T>(`[data-${name}]`);

function mountStatus(el: HTMLElement): void {
    void import('./sync')
        .then(({ status }) => {
            const show = () => {
                const text = syncStatusText(status(), t, refusedCount());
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
            : `: ${at.toLocaleString(intlTag(t.locale), { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}`;
        return row(dataName(accountTranslations(t.locale), key) + when);
    };
    const show = () => {
        const now = read(LOCAL_BACKUP_KEY);
        if (now === raw) return;
        raw = now;
        const entries = readEntries(raw);
        const newer = isNewer(raw);
        // Bản của người khác trên cùng trình duyệt thì không hiện, không tải, không xoá.
        mine = backupEntries(raw, signedInUserId());
        const problem = newer ? 'account.backupNewer' : 'account.backupUnreadable';
        list.replaceChildren(...(entries ? mine.map(describe) : [row(t(problem))]));
        save.hidden = entries === null;
        remove.hidden = newer;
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
    remove.addEventListener('click', (event) => {
        // Lần bấm thứ hai của một cú nháy đúp không phải là lời đồng ý.
        if (event.detail > 1) return;
        if (!remove.dataset.armed) {
            remove.dataset.armed = 'true';
            remove.textContent = t('account.backupDeleteConfirm');
            return;
        }
        const now = read(LOCAL_BACKUP_KEY);
        if (isNewer(now)) return show();
        // Chỉ xoá những gì đang hiện: đồng bộ hay thẻ khác có thể vừa thêm bản mới.
        const listed = new Set(mine.map((e) => JSON.stringify(e)));
        const rest = readEntries(now)?.filter((e) => !listed.has(JSON.stringify(e)));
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
