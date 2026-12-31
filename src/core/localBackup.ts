/**
 * Bản sao trên máy (`merix.localBackup`): những giá trị bị bản của tài khoản thay. Mục có `owner` là
 * việc của một tài khoản, chỉ người đó được thấy; mục không có `owner` là của trình duyệt.
 */
import { isRecord, parseJson, writeAll } from './storage';

export const LOCAL_BACKUP_KEY = 'merix.localBackup';

export interface BackupEntry {
    key: string;
    value: string;
    savedAt: string;
    owner?: number;
}

/** Các mục trong chuỗi đang lưu; null khi không đọc được, khi ấy không ai được ghi đè nó. */
function parse(raw: string | null): unknown[] | null {
    if (raw === null) return [];
    const old = parseJson(raw);
    return isRecord(old) && old.version === 1 && Array.isArray(old.entries) ? old.entries : null;
}
/** Người này (null: khách chưa đăng nhập) được thấy, tải và xoá mục này. */
export const isOwnBackup = (entry: { owner?: unknown }, userId: number | null): boolean =>
    entry.owner === undefined || (userId !== null && entry.owner === userId);

/** Các mục đọc được mà người này được thấy. */
export const backupEntries = (raw: string | null, userId: number | null): BackupEntry[] =>
    (parse(raw) ?? []).filter(
        (e): e is BackupEntry & Record<string, unknown> =>
            isRecord(e) &&
            [e.key, e.value, e.savedAt].every((v) => typeof v === 'string') &&
            isOwnBackup(e, userId),
    );

/**
 * Chuỗi mới sau khi thêm các giá trị: không đè mục cũ, bỏ qua giá trị mà chủ của nó đã có bản sao.
 * null khi bản sao đang có không đọc được.
 */
export function withBackup(
    raw: string | null,
    values: [string, string][],
    now: number,
    owner?: number,
): string | null {
    const entries = parse(raw);
    if (!entries) return null;
    const savedAt = new Date(now).toISOString();
    for (const [key, value] of values) {
        const known = entries.some(
            (e) =>
                isRecord(e) && e.key === key && e.value === value && isOwnBackup(e, owner ?? null),
        );
        if (!known) entries.push({ key, value, savedAt, owner });
    }
    return JSON.stringify({ version: 1, entries });
}

/** Thêm các giá trị vào bản sao. Trả các khoá không giữ được (kho đầy, hay bản sao đang có hỏng). */
export function keepLocal(
    storage: Storage,
    values: [string, string][],
    now: number,
    owner?: number,
): Set<string> {
    if (!values.length) return new Set();
    const add = (more: [string, string][]) => {
        const next = withBackup(storage.getItem(LOCAL_BACKUP_KEY), more, now, owner);
        return next !== null && writeAll(storage, [[LOCAL_BACKUP_KEY, next]]);
    };
    if (add(values)) return new Set();
    // Không vừa cả bộ: từng giá trị một, nhỏ trước, để giữ được nhiều nhất.
    const bySize = [...values].sort(([, a], [, b]) => a.length - b.length);
    return new Set(bySize.filter((value) => !add([value])).map(([key]) => key));
}

/** Trình duyệt vừa thuộc về `userId`: bỏ các mục là việc của tài khoản khác. */
export function dropForeignBackups(storage: Storage, userId: number): void {
    const entries = parse(storage.getItem(LOCAL_BACKUP_KEY));
    const left = entries?.filter((e) => !isRecord(e) || isOwnBackup(e, userId));
    if (!entries || left!.length === entries.length) return;
    const next = left!.length ? JSON.stringify({ version: 1, entries: left }) : null;
    writeAll(storage, [[LOCAL_BACKUP_KEY, next]]);
}
