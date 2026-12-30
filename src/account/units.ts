/** Đơn vị đồng bộ: ánh xạ giữa khoá `localStorage` và tài liệu trên máy chủ. */
import { DRAFT_ID, DRAFT_PREFIX } from '../terminal/indicators/drafts';
import {
    LEGACY_WATCHLIST_KEY,
    SYMBOL_PATTERN,
    WATCHLISTS_KEY,
} from '../terminal/workspace/watchlists';

/**
 * Đúng thứ tự CHECK của backend. `assetChart` không còn ai ghi, nhưng vẫn là dữ liệu của tài khoản: bỏ nó
 * khỏi đây thì đăng xuất để nó lại máy, và người kế tiếp mở biểu đồ với cài đặt của người trước
 * (`fromAssetChart`); máy chủ cũng còn trả các bản cũ.
 */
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
    'customIndicators',
] as const;
export type DocKind = (typeof DOC_KINDS)[number];
export interface DocRef {
    kind: DocKind;
    key: string;
}

export const WATCHLISTS_STORAGE_KEY = WATCHLISTS_KEY;
/** Loại có nhiều tài liệu, mỗi tài liệu một khoá. */
const MANY = {
    drawings: { prefix: 'merix.drawings.', pattern: SYMBOL_PATTERN },
    customIndicators: { prefix: DRAFT_PREFIX, pattern: DRAFT_ID },
} as const;
/**
 * Cũng là các loại mà thay đổi trên máy được giữ khi gặp bản khác của máy chủ: hình thì gộp, nháp chỉ
 * báo thì tách thành hai. Loại khác thì bản máy chủ thay bản trên máy.
 */
export const isMany = (kind: DocKind): kind is keyof typeof MANY => Object.hasOwn(MANY, kind);

export const storageKeyOf = (ref: DocRef): string =>
    isMany(ref.kind) ? MANY[ref.kind].prefix + ref.key : `merix.${ref.kind}`;

export function docRefOf(storageKey: string): DocRef | null {
    for (const kind of DOC_KINDS) {
        if (!isMany(kind)) {
            if (storageKey === `merix.${kind}`) return { kind, key: 'default' };
        } else if (storageKey.startsWith(MANY[kind].prefix)) {
            const key = storageKey.slice(MANY[kind].prefix.length);
            return MANY[kind].pattern.test(key) ? { kind, key } : null;
        }
    }
    return null;
}

export const unitId = (ref: DocRef): string => `${ref.kind}/${ref.key}`;

/** Khoá có bộ nghe `storage` sẵn: bản mới áp được ngay, không cần tải lại trang. */
export function isLiveKey(key: string): boolean {
    const ref = docRefOf(key);
    return key === WATCHLISTS_KEY || (ref !== null && isMany(ref.kind));
}

export function syncedKeys(storage: Storage): string[] {
    const keys = new Set([WATCHLISTS_KEY, LEGACY_WATCHLIST_KEY]);
    for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key !== null && docRefOf(key)) keys.add(key);
    }
    return [...keys];
}
