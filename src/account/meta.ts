/** Siêu dữ liệu đồng bộ (`merix.sync`): đọc chịu mọi dữ liệu hỏng. */
export { LOCAL_BACKUP_KEY, SYNC_META_KEY } from './announce';

export interface DocEntry {
    v: number;
    dirty?: true;
    refetch?: true;
    error?: 'tooLarge';
}
export interface ListEntry {
    v: number;
    digest: string;
    dirty?: true;
    deleted?: true;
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

const docEntry = (e: Record<string, unknown>): boolean =>
    isFlag(e.dirty) && isFlag(e.refetch) && (e.error === undefined || e.error === 'tooLarge');
const listEntry = (e: Record<string, unknown>): boolean =>
    typeof e.digest === 'string' && isFlag(e.dirty) && isFlag(e.deleted);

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
