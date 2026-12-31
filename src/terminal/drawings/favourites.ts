import { DRAWING_KINDS, type DrawingKind } from '@merix/chart';
import { saveDoc } from '../workspace/saveDoc';

export const FAVOURITES_KEY = 'merix.drawingFavourites';

/** Theo thứ tự gắn sao. Thứ không còn là công cụ thì bị bỏ. */
export function loadFavourites(storage: Storage | null): readonly DrawingKind[] {
    let parsed: unknown;
    try {
        parsed = JSON.parse(storage?.getItem(FAVOURITES_KEY) ?? 'null');
    } catch {
        // Kho bị chặn hay giá trị hỏng: coi như không có mục nào.
        return [];
    }
    const doc = parsed as { version?: unknown; kinds?: unknown } | null;
    if (doc?.version !== 1 || !Array.isArray(doc.kinds)) return [];
    const kinds = doc.kinds.filter(
        (kind): kind is DrawingKind =>
            typeof kind === 'string' && DRAWING_KINDS.includes(kind as DrawingKind),
    );
    return [...new Set(kinds)];
}

/** Trả danh sách mới, đã lưu. */
export function toggleFavourite(
    favourites: readonly DrawingKind[],
    kind: DrawingKind,
    storage: Storage | null,
): readonly DrawingKind[] {
    const next = favourites.includes(kind)
        ? favourites.filter((each) => each !== kind)
        : [...favourites, kind];
    saveDoc(
        storage,
        FAVOURITES_KEY,
        { version: 1, kinds: next },
        (old) =>
            Array.isArray(old.kinds) && old.kinds.every((each) => DRAWING_KINDS.includes(each)),
    );
    return next;
}
