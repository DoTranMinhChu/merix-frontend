/** Siêu dữ liệu đồng bộ (`merix.sync`): đọc chịu mọi dữ liệu hỏng. */
export { LOCAL_BACKUP_KEY, SYNC_META_KEY } from './announce';

export interface DocEntry {
    v: number;
    dirty?: true;
    refetch?: true;
    error?: 'tooLarge' | 'rejected';
    /** Của giá trị mà đồng bộ thấy sau cùng: khác giá trị đang có là có lần ghi chưa đánh dấu. */
    digest?: string;
    /** Của các bản đã gửi mà chưa có câu trả lời: gặp lại trên máy chủ thì đó là bản của máy này. */
    sent?: string[];
    /** Nội dung của phiên bản `v` là từ máy chủ về, không phải từ máy này đẩy lên. */
    pulled?: true;
}
export interface ListEntry {
    v: number;
    digest: string;
    dirty?: true;
    deleted?: true;
    error?: 'rejected';
    sent?: string[];
}
export interface SyncMeta {
    version: 1;
    userId: number;
    /** Khoá là `unitId`. Tra bằng `Object.hasOwn`. */
    docs: Record<string, DocEntry>;
    /** Khoá là id danh mục; `constructor` cũng là id hợp lệ nên tra bằng `Object.hasOwn`. */
    lists: Record<string, ListEntry>;
    lastSyncAt: string | null;
}

export const emptyMeta = (userId: number): SyncMeta => ({
    version: 1,
    userId,
    docs: {},
    lists: {},
    lastSyncAt: null,
});

const isRecord = (v: unknown): v is Record<string, unknown> =>
    typeof v === 'object' && v !== null && !Array.isArray(v);
const isCount = (v: unknown): boolean => Number.isSafeInteger(v) && (v as number) >= 0;
const isFlag = (v: unknown): boolean => v === undefined || v === true;

const isSent = (v: unknown): boolean =>
    v === undefined || (Array.isArray(v) && v.every((d) => typeof d === 'string'));

const docEntry = (e: Record<string, unknown>): boolean =>
    isFlag(e.dirty) &&
    isFlag(e.refetch) &&
    isFlag(e.pulled) &&
    isSent(e.sent) &&
    (e.digest === undefined || typeof e.digest === 'string') &&
    (e.error === undefined || e.error === 'tooLarge' || e.error === 'rejected');
const listEntry = (e: Record<string, unknown>): boolean =>
    typeof e.digest === 'string' &&
    isFlag(e.dirty) &&
    isFlag(e.deleted) &&
    isSent(e.sent) &&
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
    return data as unknown as SyncMeta;
}

export const dirtyCount = (meta: SyncMeta): number =>
    [...Object.values(meta.docs), ...Object.values(meta.lists)].filter((e) => e.dirty).length;

export const hasDirty = (meta: SyncMeta): boolean => dirtyCount(meta) > 0;
