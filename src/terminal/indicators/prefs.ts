/**
 * Dựa trên broker_intelligence `frontend/src/indicators/recents.ts` và `favouriteIndicators` của
 * workspace BI (`750b1eb`); đã sửa: khoá `merix.indicatorFavourites`, `merix.indicatorRecents`, giá
 * trị bọc `{ version: 1, ids }`, id lạ bị bỏ, kho ghi không được thì giữ danh sách trong bộ nhớ.
 *
 * Ưa thích và gần đây là thói quen của máy này, không thuộc bố cục: nằm ngoài `merix.workspace`.
 */
import { quietly } from '../../account/announce';
import { saveDoc } from '../workspace/saveDoc';
import { isBuiltinId, type BuiltinId } from './registry';

export const FAVOURITE_INDICATORS_KEY = 'merix.indicatorFavourites';
export const RECENT_INDICATORS_KEY = 'merix.indicatorRecents';
const RECENT_LIMIT = 8;

// Danh sách chưa ghi được vào kho (kho ném lỗi, hay không có kho), theo từng kho.
const NO_STORAGE = {};
const unsaved = new WeakMap<object, Map<string, BuiltinId[]>>();

function readIds(storage: Storage | null, key: string): BuiltinId[] {
    const kept = unsaved.get(storage ?? NO_STORAGE)?.get(key);
    if (kept !== undefined) return [...kept];
    let parsed: unknown;
    try {
        parsed = JSON.parse(storage?.getItem(key) ?? 'null');
    } catch {
        return [];
    }
    const doc = parsed as { version?: unknown; ids?: unknown } | null;
    if (doc?.version !== 1 || !Array.isArray(doc.ids)) return [];
    return [...new Set(doc.ids.filter(isBuiltinId))];
}

function writeIds(storage: Storage | null, key: string, ids: BuiltinId[]): BuiltinId[] {
    const owner = storage ?? NO_STORAGE;
    // Danh sách gần đây không đồng bộ, và mất thì không cần bản sao.
    const recents = key === RECENT_INDICATORS_KEY;
    const save = () =>
        saveDoc(
            storage,
            key,
            { version: 1, ids },
            (old) => recents || (Array.isArray(old.ids) && old.ids.every(isBuiltinId)),
        );
    if ((recents ? quietly(save) : save()) === 'saved') unsaved.get(owner)?.delete(key);
    else {
        if (!unsaved.has(owner)) unsaved.set(owner, new Map());
        unsaved.get(owner)!.set(key, ids);
    }
    return ids;
}

export function loadFavouriteIndicators(storage: Storage | null): BuiltinId[] {
    return readIds(storage, FAVOURITE_INDICATORS_KEY);
}

/** Gắn hay bỏ sao một chỉ báo; trả danh sách mới (theo thứ tự gắn), đã lưu. */
export function toggleFavouriteIndicator(id: BuiltinId, storage: Storage | null): BuiltinId[] {
    const current = readIds(storage, FAVOURITE_INDICATORS_KEY);
    const next = current.includes(id) ? current.filter((each) => each !== id) : [...current, id];
    return writeIds(storage, FAVOURITE_INDICATORS_KEY, next);
}

export function loadRecentIndicators(storage: Storage | null): BuiltinId[] {
    return readIds(storage, RECENT_INDICATORS_KEY).slice(0, RECENT_LIMIT);
}

/** Đưa `id` lên đầu (mới nhất trước, không trùng, tối đa 8); trả danh sách mới, đã lưu. */
export function pushRecentIndicator(id: BuiltinId, storage: Storage | null): BuiltinId[] {
    const rest = loadRecentIndicators(storage).filter((each) => each !== id);
    return writeIds(storage, RECENT_INDICATORS_KEY, [id, ...rest].slice(0, RECENT_LIMIT));
}
