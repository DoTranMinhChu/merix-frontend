/** Siêu dữ liệu đồng bộ (`merix.sync`): đọc chịu mọi dữ liệu hỏng. */
export { LOCAL_BACKUP_KEY, SYNC_META_KEY } from './announce';

export interface DocEntry {
    v: number;
    dirty?: true;
    refetch?: true;
    /** `held`: bản máy chủ chưa thay được bản trên máy; để yên cả hai tới lượt kéo sau. */
    /** `full`: tài khoản hết chỗ; mỗi lần mở trang thử lại một bản. */
    error?: 'tooLarge' | 'rejected' | 'held' | 'full';
    /** `digest` của id các hình trong phiên bản `v`: hình vắng trên máy là đã xoá hay là hình mới. */
    ids?: string[];
    /** Của giá trị mà đồng bộ thấy sau cùng: khác giá trị đang có là có lần ghi chưa đánh dấu. */
    digest?: string;
    /** Của các bản đã gửi mà chưa có câu trả lời: gặp lại trên máy chủ thì đó là bản của máy này. */
    sent?: string[];
    /** Nội dung của phiên bản `v` là từ máy chủ về, không phải từ máy này đẩy lên. */
    pulled?: true;
    /** Bản `v` của máy chủ không vừa kho: chỉ tải lại khi có chừng `size` ký tự cho nó, hay khi nó đổi. */
    unfit?: { v: number; size: number };
}
export interface ListEntry {
    v: number;
    digest: string;
    dirty?: true;
    deleted?: true;
    error?: 'rejected';
    sent?: string[];
    /** `listDigest` của phiên bản `v`, khi `digest` đã là của bản đang sửa. */
    base?: string;
}
export interface SyncMeta {
    version: 1;
    userId: number;
    /** Khoá là `unitId`. Tra bằng `Object.hasOwn`. */
    docs: Record<string, DocEntry>;
    /** Khoá là id danh mục; `constructor` cũng là id hợp lệ nên tra bằng `Object.hasOwn`. */
    lists: Record<string, ListEntry>;
    /**
     * Khoá có sẵn trên máy trước khi đăng nhập mà chưa sao lưu cũng chưa đồng bộ, kèm `digest` của
     * giá trị lúc đó (rỗng: không rõ, hay đã sửa từ khi đăng nhập). Không khoá nào ở đây được đẩy
     * hay bị thay trước khi người dùng có bản sao.
     */
    unsaved?: Record<string, string>;
    lastSyncAt: string | null;
}

export const emptyMeta = (userId: number): SyncMeta => ({
    version: 1,
    userId,
    docs: {},
    lists: {},
    lastSyncAt: null,
});

export const own = <T>(map: Record<string, T> | undefined, key: string): T | undefined =>
    map && Object.hasOwn(map, key) ? map[key] : undefined;

export const isRecord = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);

export function parseJson(raw: string | null): unknown {
    try {
        return JSON.parse(raw ?? 'null');
    } catch {
        return undefined;
    }
}

/**
 * Ghi mọi khoá (null: xoá), hoặc không đổi gì và trả `false` khi kho không đủ chỗ. Khoá đầu được ghi
 * trước. Thiếu chỗ thì bỏ các khoá còn lại ra rồi ghi lại, vì chính chúng có thể đang chiếm chỗ.
 *
 * shortcut: trình duyệt sập đúng giữa lần ghi lại đó thì mất các khoá đang bỏ ra; `localStorage`
 * không có giao dịch, cần IndexedDB nếu phải chặn cả ca này.
 */
export function writeAll(storage: Storage, changes: [string, string | null][]): boolean {
    const olds = changes.map(([key]): [string, string | null] => [key, storage.getItem(key)]);
    const write = (values: [string, string | null][]) => {
        for (const [key, value] of values) {
            if (storage.getItem(key) === value) continue;
            if (value === null) storage.removeItem(key);
            else storage.setItem(key, value);
        }
    };
    const attempt = () => {
        try {
            write(changes);
            return true;
        } catch {
            for (const [key] of changes.slice(1)) storage.removeItem(key);
            return false;
        }
    };
    if (attempt() || attempt()) return true;
    write(olds);
    return false;
}

/** Còn chỗ cho chừng `chars` ký tự nữa, và cho dấu đồng bộ của chúng. Trình duyệt không cho hỏi, chỉ thử được. */
export function hasRoom(storage: Storage, chars: number): boolean {
    const key = 'merix.sync.probe';
    try {
        storage.setItem(key, 'x'.repeat(Math.max(0, chars) + 300));
        return true;
    } catch {
        return false;
    } finally {
        storage.removeItem(key);
    }
}

/**
 * Dấu của nội dung, không phụ thuộc thứ tự khoá: `jsonb` của máy chủ không giữ thứ tự. Khoá không
 * có thì là chuỗi rỗng.
 */
export function digest(value: string | null): string {
    if (value === null) return '';
    const parsed = parseJson(value);
    const text =
        parsed === undefined
            ? value
            : JSON.stringify(parsed, (_key, v: unknown) =>
                  isRecord(v)
                      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)))
                      : v,
              );
    // FNV-1a 32 bit.
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i += 1)
        hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
    return `${text.length}-${(hash >>> 0).toString(36)}`;
}

/** Khoá còn y nguyên từ trước khi đăng nhập: của trình duyệt, không phải của tài khoản. */
export const browserKeys = (get: (key: string) => string | null, meta: SyncMeta): string[] =>
    Object.entries(meta.unsaved ?? {})
        .filter(([key, seen]) => seen !== '' && digest(get(key)) === seen)
        .map(([key]) => key);

const isCount = (v: unknown): boolean => Number.isSafeInteger(v) && (v as number) >= 0;
const isFlag = (v: unknown): boolean => v === undefined || v === true;

const isSent = (v: unknown): boolean =>
    v === undefined || (Array.isArray(v) && v.every((d) => typeof d === 'string'));

const docEntry = (e: Record<string, unknown>): boolean =>
    isFlag(e.dirty) &&
    isFlag(e.refetch) &&
    isFlag(e.pulled) &&
    isSent(e.sent) &&
    isSent(e.ids) &&
    (e.unfit === undefined || (isRecord(e.unfit) && isCount(e.unfit.v) && isCount(e.unfit.size))) &&
    (e.digest === undefined || typeof e.digest === 'string') &&
    (e.error === undefined || ['tooLarge', 'rejected', 'held', 'full'].includes(e.error as string));
const listEntry = (e: Record<string, unknown>): boolean =>
    typeof e.digest === 'string' &&
    isFlag(e.dirty) &&
    isFlag(e.deleted) &&
    isSent(e.sent) &&
    (e.base === undefined || typeof e.base === 'string') &&
    (e.error === undefined || e.error === 'rejected');

const entries = (map: unknown, ok: (e: Record<string, unknown>) => boolean): boolean =>
    isRecord(map) &&
    Object.entries(map).every(
        ([k, e]) => k !== '__proto__' && isRecord(e) && isCount(e.v) && ok(e),
    );

export function readMeta(raw: string | null): SyncMeta | null {
    if (raw === null) return null;
    let data: unknown;
    try {
        data = JSON.parse(raw);
    } catch {
        return null;
    }
    if (!isRecord(data) || data.version !== 1 || !isCount(data.userId)) return null;
    if (data.lastSyncAt !== null && typeof data.lastSyncAt !== 'string') return null;
    if (!entries(data.docs, docEntry) || !entries(data.lists, listEntry)) return null;
    const { unsaved } = data;
    if (unsaved !== undefined)
        if (!isRecord(unsaved) || !Object.values(unsaved).every((d) => typeof d === 'string'))
            return null;
    return data as unknown as SyncMeta;
}

export const dirtyCount = (meta: SyncMeta): number =>
    [...Object.values(meta.docs), ...Object.values(meta.lists)].filter((e) => e.dirty).length +
    Object.keys(meta.unsaved ?? {}).length;

export const hasDirty = (meta: SyncMeta): boolean => dirtyCount(meta) > 0;
