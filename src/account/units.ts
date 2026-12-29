/** Đơn vị đồng bộ: ánh xạ giữa khoá `localStorage` và tài liệu trên máy chủ. */
import {
    LEGACY_WATCHLIST_KEY,
    SYMBOL_PATTERN,
    WATCHLISTS_KEY,
} from '../terminal/workspace/watchlists';

/** Đúng thứ tự CHECK của backend. */
export const DOC_KINDS = [
    'workspace',
    'chartTemplates',
    'drawingTemplates',
    'drawingFavourites',
    'indicatorFavourites',
    'indicatorSets',
    'shortcuts',
    'assetChart',
    'drawings',
] as const;
export type DocKind = (typeof DOC_KINDS)[number];
export interface DocRef {
    kind: DocKind;
    key: string;
}

export const WATCHLISTS_STORAGE_KEY = WATCHLISTS_KEY;
const DRAWINGS_PREFIX = 'merix.drawings.';

export const storageKeyOf = (ref: DocRef): string =>
    ref.kind === 'drawings' ? DRAWINGS_PREFIX + ref.key : `merix.${ref.kind}`;

export function docRefOf(storageKey: string): DocRef | null {
    if (storageKey.startsWith(DRAWINGS_PREFIX)) {
        const symbol = storageKey.slice(DRAWINGS_PREFIX.length);
        return SYMBOL_PATTERN.test(symbol) ? { kind: 'drawings', key: symbol } : null;
    }
    const kind = DOC_KINDS.find((k) => k !== 'drawings' && storageKey === `merix.${k}`);
    return kind ? { kind, key: 'default' } : null;
}

export const unitId = (ref: DocRef): string => `${ref.kind}/${ref.key}`;

/** Khoá có bộ nghe `storage` sẵn: bản mới áp được ngay, không cần tải lại trang. */
export const isLiveKey = (key: string): boolean =>
    key === WATCHLISTS_KEY || docRefOf(key)?.kind === 'drawings';

export function syncedKeys(storage: Storage): string[] {
    const keys = new Set([WATCHLISTS_KEY, LEGACY_WATCHLIST_KEY]);
    for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key !== null && docRefOf(key)) keys.add(key);
    }
    return [...keys];
}
