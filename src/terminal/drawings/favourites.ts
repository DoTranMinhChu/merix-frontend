/**
 * Dựa trên broker_intelligence `frontend/src/drawings/favourites.ts` (`750b1eb`); đã sửa: khoá
 * `merix.drawingFavourites`, giá trị bọc `{ version: 1, kinds }`, kho có thể là null (trình duyệt
 * chặn hẳn), kind lạ lọc theo `DRAWING_KINDS` của engine.
 *
 * The drawing tools a reader starred (K-86): a "★" group at the top of the
 * rail and the first row of the phone's palette.
 *
 * Kept in the browser beside the drawing templates, since it is a habit of
 * this reader's hands rather than part of a layout.
 */
import { announceWrite } from '../../account/announce';
import { DRAWING_KINDS, type DrawingKind } from '@merix/chart';

export const FAVOURITES_KEY = 'merix.drawingFavourites';

/** The starred tools, in the order starred. Anything not a tool today is dropped. */
export function loadFavourites(storage: Storage | null): readonly DrawingKind[] {
    let parsed: unknown;
    try {
        parsed = JSON.parse(storage?.getItem(FAVOURITES_KEY) ?? 'null');
    } catch {
        // Blocked storage or a corrupt value: no favourites, not an error dialog.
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

/** Star or unstar one tool; returns the new list, saved. */
export function toggleFavourite(
    favourites: readonly DrawingKind[],
    kind: DrawingKind,
    storage: Storage | null,
): readonly DrawingKind[] {
    const next = favourites.includes(kind)
        ? favourites.filter((each) => each !== kind)
        : [...favourites, kind];
    try {
        storage?.setItem(FAVOURITES_KEY, JSON.stringify({ version: 1, kinds: next }));
        if (storage) announceWrite(FAVOURITES_KEY);
    } catch {
        // A convenience, not the record: the star still shows for this session.
    }
    return next;
}
