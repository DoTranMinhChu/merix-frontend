/**
 * Việc chưa gửi của một tài khoản khi trình duyệt không còn là của tài khoản đó: được dời khỏi các
 * khoá đang dùng vào một khoá mang tên chủ, và trở lại ở lần chủ của nó mở trang kế tiếp.
 */
import { LEGACY_WATCHLIST_KEY } from '../terminal/workspace/watchlists';
import { LOCAL_BACKUP_KEY, SYNC_META_KEY } from './announce';
import { withBackup } from './backup';
import {
    browserKeys,
    digest,
    emptyMeta,
    isRecord,
    own,
    parseJson,
    readMeta,
    writeAll,
    type SyncMeta,
} from './meta';
import {
    docRefOf,
    storageKeyOf,
    syncedKeys,
    unitId,
    WATCHLISTS_STORAGE_KEY,
    type DocKind,
    type DocRef,
} from './units';

const PREFIX = 'merix.sync.kept.';
/** Chủ của nó không quay lại trong chừng này thì phần đang cất bị xoá. */
export const KEPT_MAX_AGE_MS = 90 * 24 * 3600 * 1000;

export const keptKeyOf = (userId: number): string => PREFIX + userId;

interface Kept {
    version: 1;
    savedAt: string;
    /** Chỉ có mục của các khoá đang cất. */
    meta: SyncMeta;
    /** Theo khoá `localStorage`. Có mục trong `meta` mà vắng ở đây là một lệnh xoá. */
    values: Record<string, string>;
    /** Giá trị đã có bản mới hơn thay: sang bản sao của chủ khi người đó về. */
    older: [string, string][];
}

export function readKept(storage: Storage, userId: number): Kept | null {
    const kept = parseJson(storage.getItem(keptKeyOf(userId)));
    const isText = (v: unknown) => typeof v === 'string';
    const valid =
        isRecord(kept) &&
        kept.version === 1 &&
        readMeta(JSON.stringify(kept.meta ?? null))?.userId === userId &&
        isRecord(kept.values) &&
        Object.values(kept.values).every(isText) &&
        Array.isArray(kept.older) &&
        kept.older.every((e) => Array.isArray(e) && e.length === 2 && e.every(isText));
    return valid ? (kept as unknown as Kept) : null;
}

/** Phần đang cất, rỗng nếu chưa có. Bản hỏng thì chuỗi gốc của nó là một giá trị cũ. */
function openKept(storage: Storage, userId: number): Kept {
    const key = keptKeyOf(userId);
    const raw = storage.getItem(key);
    const older: [string, string][] = raw === null ? [] : [[key, raw]];
    return (
        readKept(storage, userId) ?? {
            version: 1,
            savedAt: '',
            meta: emptyMeta(userId),
            values: {},
            older,
        }
    );
}

/** Xoá phần đang cất đã quá hạn, trừ của người đang mở trang. */
export function dropExpiredKept(storage: Storage, now: number, userId?: number): void {
    const keys = Array.from({ length: storage.length }, (_, i) => storage.key(i) ?? '');
    for (const key of keys) {
        if (!key.startsWith(PREFIX) || (userId !== undefined && key === keptKeyOf(userId)))
            continue;
        const kept = parseJson(storage.getItem(key));
        const savedAt = isRecord(kept) ? Date.parse(String(kept.savedAt)) : NaN;
        if (now - savedAt > KEPT_MAX_AGE_MS) storage.removeItem(key);
    }
}

export function refOf(id: string): DocRef | null {
    const slash = id.indexOf('/');
    const ref = { kind: id.slice(0, slash) as DocKind, key: id.slice(slash + 1) };
    return docRefOf(storageKeyOf(ref)) && ref;
}

/** Các khoá có dấu trong `meta`, mà mục của nó qua được `dirty`. */
function markedKeys(meta: SyncMeta, dirty: (e: { dirty?: true }) => boolean): Set<string> {
    const keys = new Set<string>();
    for (const [id, entry] of Object.entries(meta.docs)) {
        const ref = refOf(id);
        if (ref && dirty(entry)) keys.add(storageKeyOf(ref));
    }
    if (Object.values(meta.lists).some(dirty)) keys.add(WATCHLISTS_STORAGE_KEY);
    return keys;
}

const keysIn = ({ meta, values }: Kept): Set<string> =>
    new Set([
        ...markedKeys(meta, () => true),
        ...Object.keys(meta.unsaved ?? {}),
        ...Object.keys(values),
    ]);

/** Các khoá có việc của tài khoản này chỉ nằm trên máy. Khoá của trình duyệt chưa ai sửa thì không. */
export function unsentKeys(storage: Storage, meta: SyncMeta): Set<string> {
    const get = (key: string) => storage.getItem(key);
    const untouched = browserKeys(get, meta);
    const keys = markedKeys(meta, (e) => e.dirty === true);
    for (const key of Object.keys(meta.unsaved ?? {}))
        if (!untouched.includes(key) && get(key) !== null) keys.add(key);
    return keys;
}

/** Dời dấu của một khoá; dấu mà `to` đang có cho khoá đó bị thay. */
function moveMark(from: SyncMeta, to: SyncMeta, key: string): void {
    const ref = docRefOf(key);
    if (key === WATCHLISTS_STORAGE_KEY) {
        to.lists = from.lists;
        from.lists = {};
    } else if (ref) {
        const id = unitId(ref);
        const entry = own(from.docs, id);
        delete from.docs[id];
        if (entry) to.docs[id] = entry;
        else delete to.docs[id];
    }
    const seen = own(from.unsaved, key);
    if (seen === undefined) delete to.unsaved?.[key];
    else {
        delete from.unsaved![key];
        // Đã sửa từ khi đăng nhập, xem `SyncMeta.unsaved`.
        to.unsaved = { ...to.unsaved, [key]: '' };
    }
}

/**
 * Dọn dữ liệu của một tài khoản khỏi máy: phần máy chủ đã có thì xoá, việc chưa gửi thì dời vào khoá
 * mang tên chủ, phần của trình duyệt ở lại. `meta` phải vừa qua `scan`.
 *
 * Trả các khoá không dời được (kho đầy): chúng ở yên dưới dấu của chủ. Không còn khoá nào thì
 * `merix.sync` cũng bị xoá.
 */
export function moveOut(storage: Storage, meta: SyncMeta, now: number): string[] {
    const { userId } = meta;
    const get = (key: string) => storage.getItem(key);
    const unsent = unsentKeys(storage, meta);
    const browser = browserKeys(get, meta);
    // Xoá phần đã có ở máy chủ trước, để có chỗ mà dời.
    for (const key of syncedKeys(storage))
        if (!unsent.has(key) && !browser.includes(key)) storage.removeItem(key);

    let left = meta;
    const stuck: string[] = [];
    for (const key of unsent) {
        const kept = openKept(storage, userId);
        const value = get(key);
        const rest = structuredClone(left);
        const older = own(kept.values, key);
        moveMark(rest, kept.meta, key);
        delete kept.values[key];
        if (value !== null) kept.values[key] = value;
        // Lần trước chưa trả lại hết: bản cũ hơn vẫn là việc của người này.
        if (older !== undefined && digest(older) !== digest(value)) kept.older.push([key, older]);
        kept.savedAt = new Date(now).toISOString();
        const moved = [keptKeyOf(userId), JSON.stringify(kept)] as [string, string];
        if (writeAll(storage, [moved, [key, null]])) left = rest;
        else stuck.push(key);
    }
    const mark = (m: SyncMeta | null): boolean =>
        writeAll(storage, [[SYNC_META_KEY, m && JSON.stringify(m)]]);
    if (!stuck.length) mark(null);
    else {
        forgetMissing(storage, left);
        const old = readMeta(get(SYNC_META_KEY));
        // Không vừa thì dấu cũ, vẫn đúng chủ, bớt đi phần vừa xoá: nó chỉ có thể ngắn lại.
        if (!mark(left) && old) {
            forgetMissing(storage, old);
            mark(old);
        }
    }
    return stuck;
}

/**
 * Giá trị đã biến mất mà không phải do người dùng xoá thì phải tải lại. Không có bước này, lần sửa kế
 * tiếp trên khoá trống sẽ đè lên bản máy chủ như thể người dùng đã xoá hết phần cũ.
 */
export function forgetMissing(storage: Storage, meta: SyncMeta): void {
    for (const [id, entry] of Object.entries(meta.docs)) {
        const ref = refOf(id);
        // Lệnh xoá thật có `digest` rỗng.
        if (!ref || !entry.digest || storage.getItem(storageKeyOf(ref)) !== null) continue;
        if (entry.v > 0) meta.docs[id] = { v: entry.v, refetch: true };
        else delete meta.docs[id];
    }
    if (storage.getItem(WATCHLISTS_STORAGE_KEY) !== null) return;
    for (const [id, entry] of Object.entries(meta.lists)) if (!entry.deleted) delete meta.lists[id];
}

/**
 * Trả việc đang cất của chủ `meta` về các khoá đang dùng, kèm dấu cũ, để lượt kéo và đẩy sau đó xử
 * như mọi thay đổi chưa gửi. `meta` (dấu đầy đủ đang lưu, vừa qua `scan`) được sửa theo.
 *
 * Giá trị của trình duyệt đang ở chỗ đó thì sang bản sao. Việc mới hơn của chính người này thì ở
 * lại, và bản đang cất sang bản sao (`conflicts`). `stuck`: chưa trả lại được vì kho đầy.
 */
export function bringBack(
    storage: Storage,
    meta: SyncMeta,
    now: number,
): { stuck: string[]; conflicts: string[] } {
    const { userId } = meta;
    const stuck: string[] = [];
    const conflicts: string[] = [];
    const get = (key: string) => storage.getItem(key);
    /** Phần còn phải cất. */
    const remaining = (left: Kept): [string, string | null] => [
        keptKeyOf(userId),
        keysIn(left).size || left.older.length ? JSON.stringify(left) : null,
    ];
    let kept = openKept(storage, userId);
    for (const older of kept.older) {
        const rest = { ...kept, older: kept.older.filter((e) => e !== older) };
        const backup = withBackup(get(LOCAL_BACKUP_KEY), [older], now, userId);
        if (backup && writeAll(storage, [[LOCAL_BACKUP_KEY, backup], remaining(rest)])) {
            conflicts.push(older[0]);
            kept = rest;
        } else stuck.push(older[0]);
    }

    for (const key of keysIn(kept)) {
        const rest = structuredClone(kept);
        const next = structuredClone(meta);
        moveMark(rest.meta, next, key);
        delete rest.values[key];
        const value = own(kept.values, key) ?? null;
        const live = get(key);
        const newer = unsentKeys(storage, meta).has(key) && digest(live) !== digest(value);

        const browser = browserKeys(get, meta);
        const theirs = [key, ...(key === WATCHLISTS_STORAGE_KEY ? [LEGACY_WATCHLIST_KEY] : [])];
        const copies: [string, string][] = newer
            ? value === null
                ? []
                : [[key, value]]
            : theirs.flatMap((k): [string, string][] =>
                  browser.includes(k) && digest(get(k)) !== digest(value) ? [[k, get(k)!]] : [],
              );
        const changes: [string, string | null][] = [];
        if (!newer) {
            const gone = theirs.slice(1).filter((k) => browser.includes(k));
            for (const k of gone) delete next.unsaved![k];
            // Dấu trước giá trị, và bản đang cất sau cùng.
            changes.push([SYNC_META_KEY, JSON.stringify(next)], [key, value]);
            changes.push(...gone.map((k): [string, null] => [k, null]));
        }
        const backup = withBackup(get(LOCAL_BACKUP_KEY), copies, now, newer ? userId : undefined);
        if (copies.length) changes.push([LOCAL_BACKUP_KEY, backup]);
        changes.push(remaining(rest));
        if ((copies.length && backup === null) || !writeAll(storage, changes)) {
            stuck.push(key);
            continue;
        }
        if (newer) conflicts.push(key);
        else Object.assign(meta, { docs: next.docs, lists: next.lists, unsaved: next.unsaved });
        kept = rest;
    }
    return { stuck, conflicts };
}
